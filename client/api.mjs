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
    this.refreshing = null;
  }

  async request(path, { body, method = 'POST', authorized = true, retried = false } = {}) {
    const multipart = body instanceof FormData;
    const headers = {};
    const used = authorized && this.tokens ? this.tokens.access_token : null;
    if (used) headers.Authorization = `Bearer ${used}`;
    if (body !== undefined && !multipart) headers['Content-Type'] = 'application/json';
    const response = await this.fetcher(`/api/v1${path}`, {
      method, headers, body: body === undefined ? undefined : multipart ? body : JSON.stringify(body),
      cache: 'no-store', credentials: 'omit',
    });
    if (response.status === 204) return null;
    const data = await response.json();
    if (!response.ok) {
      const error = new ApiError(response.status, data.detail);
      if (response.status === 401 && used && !retried) {
        const renewed = await this.renew(used);
        // Only idempotent GET is replayed, once. A POST may already be stored: the user decides.
        if (renewed && method === 'GET') return this.request(path, { body, method, authorized, retried: true });
        error.refreshed = renewed;
      }
      throw error;
    }
    return data;
  }

  // One refresh at a time; parallel 401s share it. Returns true if tokens are now fresh.
  renew(usedAccess) {
    if (!this.tokens?.refresh_token) return Promise.resolve(false);
    if (this.tokens.access_token !== usedAccess) return Promise.resolve(true);
    if (!this.refreshing) {
      const refreshToken = this.tokens.refresh_token;
      this.refreshing = (async () => {
        try {
          const pair = await this.request('/auth/refresh', { body: { refresh_token: refreshToken }, authorized: false });
          if (!this.tokens) return false; // logged out meanwhile
          this.tokens = pair;
          return true;
        } catch (error) {
          // Rejected refresh token: session is over. Network error: keep tokens, report failure.
          if (error instanceof ApiError && error.status === 401) this.tokens = null;
          return false;
        } finally { this.refreshing = null; }
      })();
    }
    return this.refreshing;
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

  register(email, password, pdConsent) {
    return this.request('/auth/register', { authorized: false, body: { email, password, pd_consent: pdConsent } });
  }

  verifyEmail(token) {
    return this.request('/auth/verify-email', { authorized: false, body: { token } });
  }

  resendVerification(email) {
    return this.request('/auth/resend-verification', { authorized: false, body: { email } });
  }

  createDialog(date) {
    return this.request('/assistant/dialogs', { body: date ? { date } : {} });
  }

  listDialogs(offset = 0, limit = 20) {
    return this.request(`/assistant/dialogs?limit=${limit}&offset=${offset}`, { method: 'GET' });
  }

  dialogMessages(id, offset = 0, limit = 20) {
    return this.request(`/assistant/dialogs/${encodeURIComponent(id)}/messages?limit=${limit}&offset=${offset}`, { method: 'GET' });
  }

  deleteDialog(id) {
    return this.request(`/assistant/dialogs/${encodeURIComponent(id)}`, { method: 'DELETE' });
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
