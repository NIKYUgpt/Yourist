import { ApiError } from './api.mjs';

export const PLACEHOLDER_NOTE = 'Для защиты персональных данных история хранится обезличенной: имена и иные данные заменены метками вида [ФИО_1]. Исходные значения в истории не восстанавливаются.';

// Логика списка диалогов без DOM. Все запросы только по явному действию пользователя.
export class HistoryModel {
  constructor(api, changed = () => {}) {
    this.api = api;
    this.changed = changed;
    this.clear();
  }

  clear() {
    this.dialogs = [];
    this.total = 0;
    this.openId = null;
    this.messages = [];
    this.messagesTotal = 0;
    this.loading = false;
    this.message = '';
    this.token = (this.token || 0) + 1; // отбрасывает ответы, пришедшие после очистки
  }

  #fail(error, what) {
    if (error instanceof ApiError && error.status === 401) this.message = 'Вход истёк. Войдите снова.';
    else if (error instanceof ApiError && error.status === 404) this.message = 'Диалог не найден: возможно, он уже удалён.';
    else this.message = `${what} Проверьте соединение и повторите.`;
  }

  async #guard(action, what) {
    if (this.loading) return false;
    const token = this.token;
    this.loading = true;
    this.message = '';
    this.changed(this);
    try { await action(token); return true; }
    catch (error) { if (token === this.token) this.#fail(error, what); return false; }
    finally { if (token === this.token) this.loading = false; this.changed(this); }
  }

  load(more = false) {
    return this.#guard(async token => {
      const offset = more ? this.dialogs.length : 0;
      const page = await this.api.listDialogs(offset);
      if (token !== this.token) return;
      this.dialogs = more ? [...this.dialogs, ...page.items] : page.items;
      this.total = page.total;
      if (!this.dialogs.length) this.message = 'Прошлых диалогов нет.';
    }, 'Не удалось загрузить список диалогов.');
  }

  open(id, more = false) {
    return this.#guard(async token => {
      const same = more && this.openId === id;
      const page = await this.api.dialogMessages(id, same ? this.messages.length : 0);
      if (token !== this.token) return;
      this.openId = id;
      this.messages = same ? [...this.messages, ...page.items] : page.items;
      this.messagesTotal = page.total;
      if (!this.messages.length) this.message = 'В этом диалоге пока нет сообщений.';
    }, 'Не удалось загрузить сообщения.');
  }

  remove(id) {
    return this.#guard(async token => {
      await this.api.deleteDialog(id);
      if (token !== this.token) return;
      this.dialogs = this.dialogs.filter(dialog => dialog.id !== id);
      this.total = Math.max(0, this.total - 1);
      if (this.openId === id) { this.openId = null; this.messages = []; this.messagesTotal = 0; }
      this.message = 'Диалог удалён вместе с сообщениями.';
    }, 'Не удалось удалить диалог: он мог быть занят обработкой или сервис недоступен.');
  }
}
