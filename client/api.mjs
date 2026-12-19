// Tokens and source files stay in this page's memory. No persistent browser storage.
export class ApiError extends Error {
  constructor(status, detail) {
    super(typeof detail === 'string' ? detail : detail?.message || `Ошибка API (${status})`);
    this.status = status;
    this.detail = detail;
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
    const data = await response.json();
    if (!response.ok) throw new ApiError(response.status, data.detail);
    return data;
  }

  verifyEmail(token) {
    return this.request('/auth/verify-email', { body: { token }, authorized: false });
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
