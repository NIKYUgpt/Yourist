import type {
  ApiErrorDetail,
  ArticleOut,
  DialogHistory,
  DialogList,
  DialogOut,
  IdentityRequiredDetail,
  InvalidPersonResolutionDetail,
  PendingQuestionPayload,
  PeriodOut,
  PersonResolution,
  QuestionOut,
  TokenPair,
  UserProfile,
} from '../types/api';

export class ApiError extends Error {
  readonly status: number;
  readonly detail: ApiErrorDetail;
  refreshed?: boolean;

  constructor(status: number, detail: ApiErrorDetail) {
    const msg =
      typeof detail === 'string'
        ? detail
        : detail?.message || `Ошибка сервера (${status})`;
    super(msg);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }

  get code(): string | undefined {
    return typeof this.detail === 'object' && this.detail !== null
      ? this.detail.code
      : undefined;
  }

  isIdentityRequired(): this is ApiError & { detail: IdentityRequiredDetail } {
    return this.status === 409 && this.code === 'person_identity_required';
  }

  isInvalidResolution(): this is ApiError & { detail: InvalidPersonResolutionDetail } {
    return this.status === 422 && this.code === 'invalid_person_resolution';
  }

  isSessionExpired(): boolean {
    return this.status === 409 && this.code === 'session_expired';
  }

  isSessionBusy(): boolean {
    return this.status === 409 && this.code === 'session_busy';
  }
}

export interface ApiClientOptions {
  apiBaseUrl: string;
  corpusBaseUrl?: string;
  fetcher?: typeof fetch;
  onTokensChanged?: (tokens: TokenPair | null) => void;
}

export class YouristApiClient {
  private apiBaseUrl: string;
  private corpusBaseUrl: string;
  private fetcher: typeof fetch;
  private tokens: TokenPair | null = null;
  private generation = 0;
  private refreshing: Promise<boolean> | null = null;
  private onTokensChanged?: (tokens: TokenPair | null) => void;

  constructor(options: ApiClientOptions) {
    this.apiBaseUrl = this.origin(options.apiBaseUrl);
    this.corpusBaseUrl = this.origin(options.corpusBaseUrl || options.apiBaseUrl);
    this.fetcher = options.fetcher || globalThis.fetch.bind(globalThis);
    this.onTokensChanged = options.onTokensChanged;
  }

  private origin(value: string) {
    const url = new URL(value);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
        url.username || url.password || url.search || url.hash || url.pathname !== '/') {
      throw new Error('Укажите HTTPS-адрес сервера без пути и пароля.');
    }
    return url.origin;
  }

  setBaseUrls(apiBaseUrl: string, corpusBaseUrl?: string): void {
    const api = this.origin(apiBaseUrl);
    const corpus = this.origin(corpusBaseUrl || apiBaseUrl);
    if (api !== this.apiBaseUrl || corpus !== this.corpusBaseUrl) {
      if (this.tokens) this.updateTokens(null);
      else this.setTokens(null);
      this.apiBaseUrl = api;
      this.corpusBaseUrl = corpus;
    }
  }

  setTokens(tokens: TokenPair | null): void {
    this.generation++;
    this.refreshing = null;
    this.tokens = tokens;
  }

  getTokens(): TokenPair | null {
    return this.tokens;
  }

  private updateTokens(tokens: TokenPair | null): void {
    if (!tokens) this.setTokens(null);
    else this.tokens = tokens;
    this.onTokensChanged?.(tokens);
  }

  async request<T>(
    path: string,
    opts: {
      baseUrl?: string;
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: unknown;
      authorized?: boolean;
      retried?: boolean;
      timeoutMs?: number;
    } = {},
  ): Promise<T> {
    const {
      baseUrl = this.apiBaseUrl,
      method = 'GET',
      body,
      authorized = true,
      retried = false,
      timeoutMs = 20_000,
    } = opts;

    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    const generation = this.generation;
    if (baseUrl !== this.apiBaseUrl && baseUrl !== this.corpusBaseUrl) {
      throw new ApiError(400, 'Неизвестный адрес сервера');
    }
    const usedAccess = authorized && this.tokens ? this.tokens.access_token : null;
    if (usedAccess) {
      headers.Authorization = `Bearer ${usedAccess}`;
    }
    if (body !== undefined && !isFormData) {
      headers['Content-Type'] = 'application/json';
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    let response: Response;
    let rawText: string;
    try {
      response = await this.fetcher(`${baseUrl}/api/v1${path}`, {
        method,
        headers,
        body:
          body === undefined
            ? undefined
            : isFormData
              ? (body as FormData)
              : JSON.stringify(body),
        redirect: 'error',
        signal: controller?.signal,
      });
      rawText = response.status === 204 ? '' : await response.text();
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ApiError(408, 'Время ожидания истекло. Перед повтором проверьте историю диалога.');
      }
      throw new ApiError(0, 'Не удалось подключиться к серверу Yourist. Проверьте адрес и сеть.');
    } finally {
      if (timer) clearTimeout(timer);
    }

    const checkSession = () => {
      if (generation !== this.generation) throw new ApiError(409, 'Сеанс изменился');
    };
    checkSession();
    if (response.status === 204) {
      return null as T;
    }

    let data: unknown = null;

    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        data = { detail: rawText };
      }
    }

    checkSession();
    if (!response.ok) {
      const detail =
        typeof data === 'object' && data !== null && 'detail' in data
          ? ((data as { detail: ApiErrorDetail }).detail ?? `HTTP ${response.status}`)
          : `HTTP ${response.status}`;

      const error = new ApiError(response.status, detail);
      if (response.status === 401 && usedAccess && !retried) {
        const renewed = await this.renew(usedAccess);
        // Безопасный повтор только для идемпотентного GET! POST не повторяем молча.
        if (renewed && method === 'GET') {
          return this.request<T>(path, { ...opts, retried: true });
        }
        error.refreshed = renewed;
      }
      throw error;
    }

    return data as T;
  }

  /**
   * Параллельные 401 разделяют один запрос на /auth/refresh.
   */
  renew(usedAccess: string): Promise<boolean> {
    if (!this.tokens?.refresh_token) return Promise.resolve(false);
    if (this.tokens.access_token !== usedAccess) return Promise.resolve(true);

    if (!this.refreshing) {
      const generation = this.generation;
      const refreshToken = this.tokens.refresh_token;
      this.refreshing = (async () => {
        try {
          const pair = await this.request<TokenPair>('/auth/refresh', {
            method: 'POST',
            body: { refresh_token: refreshToken },
            authorized: false,
          });
          if (generation !== this.generation || !this.tokens) return false; // пользователь успел выйти
          this.updateTokens(pair);
          return true;
        } catch (err) {
          if (generation === this.generation && err instanceof ApiError && err.status === 401) {
            this.updateTokens(null);
          }
          return false;
        } finally {
          if (generation === this.generation) this.refreshing = null;
        }
      })();
    }

    return this.refreshing;
  }

  // --- Health ---

  health(): Promise<{ status: string }> {
    return this.request('/health', { authorized: false, timeoutMs: 8_000 });
  }

  // --- Auth ---

  async login(email: string, password: string): Promise<TokenPair> {
    this.setTokens(null);
    const pair = await this.request<TokenPair>('/auth/login', {
      method: 'POST',
      body: { email, password },
      authorized: false,
    });
    this.updateTokens(pair);
    return pair;
  }

  register(email: string, password: string, pdConsent: boolean): Promise<UserProfile> {
    return this.request<UserProfile>('/auth/register', {
      method: 'POST',
      body: { email, password, pd_consent: pdConsent },
      authorized: false,
    });
  }

  verifyEmail(token: string): Promise<{ status?: string; message?: string }> {
    return this.request('/auth/verify-email', {
      method: 'POST',
      body: { token },
      authorized: false,
    });
  }

  resendVerification(email: string): Promise<{ status?: string }> {
    return this.request('/auth/resend-verification', {
      method: 'POST',
      body: { email },
      authorized: false,
    });
  }

  async logout(): Promise<void> {
    const current = this.tokens;
    this.updateTokens(null);
    if (current?.refresh_token) {
      try {
        await this.request('/auth/logout', {
          method: 'POST',
          body: { refresh_token: current.refresh_token },
          authorized: false,
        });
      } catch {
        // выход на клиенте уже завершён
      }
    }
  }

  me(): Promise<UserProfile> {
    return this.request<UserProfile>('/users/me', { method: 'GET' });
  }

  // --- Dialogs & Questions ---

  createDialog(onDate?: string): Promise<DialogOut> {
    return this.request<DialogOut>('/assistant/dialogs', {
      method: 'POST',
      body: onDate ? { date: onDate } : {},
    });
  }

  listDialogs(offset = 0, limit = 20): Promise<DialogList> {
    return this.request<DialogList>(
      `/assistant/dialogs?limit=${limit}&offset=${offset}`,
      { method: 'GET' },
    );
  }

  dialogMessages(dialogId: string, offset = 0, limit = 50): Promise<DialogHistory> {
    return this.request<DialogHistory>(
      `/assistant/dialogs/${encodeURIComponent(dialogId)}/messages?limit=${limit}&offset=${offset}`,
      { method: 'GET' },
    );
  }

  deleteDialog(dialogId: string): Promise<null> {
    return this.request<null>(
      `/assistant/dialogs/${encodeURIComponent(dialogId)}`,
      { method: 'DELETE' },
    );
  }

  /**
   * Отправка вопроса (текст / голос / фото). Таймаут 120с для локальных моделей + verify.
   */
  async ask(payload: PendingQuestionPayload, resolution?: PersonResolution): Promise<QuestionOut> {
    if (payload.kind === 'text') {
      return this.request<QuestionOut>('/assistant/questions', {
        method: 'POST',
        timeoutMs: 120_000,
        body: {
          text: payload.text,
          dialog_id: payload.dialog_id,
          ...(payload.date ? { date: payload.date } : {}),
          ...(resolution ? { person_resolution: resolution } : {}),
        },
      });
    }

    if (!payload.file) {
      return Promise.reject(new ApiError(400, 'Не выбран файл для отправки.'));
    }

    const form = new FormData();
    const file = payload.file;
    if (globalThis.navigator?.product === 'ReactNative') {
      form.append('file', {uri:file.uri, name:file.name, type:file.mimeType} as unknown as Blob);
    } else {
      if (!/^(blob:|data:)/.test(file.uri)) throw new ApiError(400, 'Выберите локальный файл');
      const response = await fetch(file.uri);
      if (!response.ok) throw new ApiError(400, 'Не удалось прочитать файл');
      form.append('file', await response.blob(), file.name);
    }
    form.append('dialog_id', payload.dialog_id);
    if (payload.kind === 'photo' && payload.text) {
      form.append('text', payload.text);
    }
    if (payload.date) {
      form.append('date', payload.date);
    }
    if (resolution) {
      form.append('person_resolution', JSON.stringify(resolution));
    }

    return this.request<QuestionOut>(`/assistant/questions/${payload.kind}`, {
      method: 'POST',
      body: form,
      timeoutMs: 120_000,
    });
  }

  // --- Сервис корпуса (:8001/api/v1) ---

  getActs(): Promise<Array<{ id: number; title: string; short_title?: string }>> {
    return this.request('/corpus/acts', {
      baseUrl: this.corpusBaseUrl,
      method: 'GET',
    });
  }

  getArticle(actId: number, articleKey: string, onDate?: string): Promise<ArticleOut> {
    const query = onDate ? `?date=${encodeURIComponent(onDate)}` : '';
    return this.request<ArticleOut>(
      `/corpus/acts/${actId}/articles/${encodeURIComponent(articleKey)}${query}`,
      {
        baseUrl: this.corpusBaseUrl,
        method: 'GET',
      },
    );
  }

  getArticleHistory(actId: number, articleKey: string): Promise<PeriodOut[]> {
    return this.request<PeriodOut[]>(
      `/corpus/acts/${actId}/articles/${encodeURIComponent(articleKey)}/history`,
      {
        baseUrl: this.corpusBaseUrl,
        method: 'GET',
      },
    );
  }
}
