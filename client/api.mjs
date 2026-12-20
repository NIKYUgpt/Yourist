// Tokens and source files stay in this page's memory. No persistent browser storage.
export class ApiError extends Error {
  constructor(status, detail, retryAfter = null) {
    super(typeof detail === 'string' ? detail : detail?.message || `Ошибка API (${status})`);
    this.status = status;
    this.detail = detail;
    this.retryAfter = retryAfter;
  }
}

export class Api {
  constructor(fetcher = globalThis.fetch.bind(globalThis)) {
    this.fetcher = fetcher;
    this.tokens = null;
  }

  async request(path, { body, method = 'POST', authorized = true } = {}) {
    const multipart = body instanceof FormData;
    const headers = {};
    if (authorized && this.tokens) headers.Authorization = `Bearer ${this.tokens.access_token}`;
    if (body !== undefined && !multipart) headers['Content-Type'] = 'application/json';
    const response = await this.fetcher(`/api/v1${path}`, {
      method, headers, body: body === undefined ? undefined : multipart ? body : JSON.stringify(body),
      cache: 'no-store', credentials: 'omit',
    });
    if (response.status === 204) return null;
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new ApiError(response.status, data?.detail, response.headers?.get('Retry-After'));
    }
    const data = await response.json();
    return data;
  }

  resend(email) {
    return this.request('/auth/resend-verification', {body: {email}, authorized: false});
  }

  async removeAccount(password) {
    await this.request('/users/me', {method: 'DELETE', body: {password}});
    this.tokens = null;
  }

  verifyEmail(token) {
    return this.request('/auth/verify-email', { body: { token }, authorized: false });
  }

  register(email, password, consent) {
    if (consent !== true) throw new ApiError(422, 'Подтвердите согласие на обработку данных.');
    return this.request('/auth/register', {
      authorized: false, body: { email: email.trim(), password, pd_consent: consent },
    });
  }

  processing() {
    return this.request('/assistant/processing', { method: 'GET' });
  }

  async login(email, password) {
    this.tokens = await this.request('/auth/login', { body: { email, password }, authorized: false });
  }

  async logout() {
    const tokens = this.tokens;
    this.tokens = null;
    if (tokens) await this.request('/auth/logout', {
      body: { refresh_token: tokens.refresh_token }, authorized: false,
    });
  }

  listDialogs(offset = 0, limit = 10) {
    return this.request(`/assistant/dialogs?offset=${offset}&limit=${limit}`, { method: 'GET' });
  }

  async history(id) {
    const items = [];
    let total = Infinity;
    while (items.length < total) {
      const path = `/assistant/dialogs/${encodeURIComponent(id)}/messages?offset=${items.length}&limit=100`;
      const page = await this.request(path, { method: 'GET' });
      total = Math.min(total, page.total);
      if (!page.items.length) break;
      items.push(...page.items);
    }
    return items;
  }

  deleteDialog(id) {
    return this.request(`/assistant/dialogs/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  createDialog(date) {
    return this.request('/assistant/dialogs', { body: date ? { date } : {} });
  }

  ask(original, resolution) {
    const { kind, text, date, dialog_id, file } = original;
    if (kind === 'text') {
      return this.request('/assistant/questions', { body: {
        text, dialog_id, ...(date ? { date } : {}),
        ...(resolution ? { person_resolution: resolution } : {}),
      } });
    }
    // Rebuild FormData on every attempt; reuse the exact File and frozen question.
    const body = new FormData();
    body.append('file', file, file.name);
    body.append('dialog_id', dialog_id);
    if (kind === 'photo') body.append('text', text);
    if (date) body.append('date', date);
    if (resolution) body.append('person_resolution', JSON.stringify(resolution));
    return this.request(`/assistant/questions/${kind}`, { body });
  }
}

export function userMessage(error, action = '') {
  if (action === 'register') {
    if (error.status === 409) return 'Такая почта уже зарегистрирована. Войдите или запросите письмо ещё раз.';
    if (error.status === 422) return 'Проверьте почту, длину пароля и отметку о согласии.';
  }
  switch (error.status) {
    case 401: return action === 'login' ? 'Проверьте почту и пароль.' : 'Сеанс истёк. Войдите снова.';
    case 403:
      if (action === 'delete') return 'Неверный пароль. Аккаунт сохранён.';
      if (action === 'login' && error.detail === 'Сначала подтвердите email')
        return 'Подтвердите почту. Можно запросить письмо ещё раз.';
      return 'Доступ запрещён. Обратитесь к администратору.';
    case 409: return action === 'delete'
      ? 'Нужен другой активный администратор. Аккаунт сохранён.'
      : 'Операцию сейчас выполнить нельзя. Обновите данные и повторите.';
    case 429: return Number(error.retryAfter) > 0
      ? `Слишком много запросов. Повторите через ${error.retryAfter} с.`
      : 'Слишком много запросов. Повторите позже.';
    case 503: return 'Сервис временно недоступен. Повторите позже.';
    default: return 'Не удалось завершить операцию. Проверьте соединение и введённые данные.';
  }
}
