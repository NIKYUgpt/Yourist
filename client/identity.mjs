import { ApiError } from './api.mjs';

export function codePointSlice(text, start, end) {
  return Array.from(text).slice(start, end).join('');
}

export function classify(error) {
  const code = error.detail?.code;
  if (error.status === 409 && code === 'person_identity_required') return 'identity';
  if (error.status === 422 && code === 'invalid_person_resolution') return 'stale';
  if (error.status === 401) return error.refreshed ? 'renewed' : 'auth';
  if (error.status === 409 && (code === 'session_expired' ||
      /сеанс.*завершён|сеанс.*ист[её]к|начните новый диалог/i.test(error.message))) return 'expired';
  if (error.status === 409 && (code === 'session_busy' || /ещё обрабатывается/i.test(error.message))) return 'busy';
  return 'error';
}

// Session-specific actor IDs avoid collisions with previously confirmed participants.
export function choicesFor(detail, makeId = () => crypto.randomUUID().replaceAll('-', '')) {
  const mentions = detail.groups.flatMap(group => group.mentions);
  const existing = [...new Set(detail.groups.flatMap(group => group.candidates || []))];
  return [
    ...existing.map(value => ({ value, label: `Участник из диалога ${value}` })),
    ...Array.from({ length: Math.max(mentions.length, 8) }, (_, i) => ({ value: `actor_${makeId()}`, label: `Новый участник ${i + 1}` })),
  ];
}

export function makeResolution(detail, selections, choices, extras = []) {
  const mentions = detail.groups.flatMap(group => group.mentions);
  const allowed = new Set(choices.map(choice => choice.value));
  if (mentions.length !== selections.length || selections.some(value => !allowed.has(value))) {
    throw new Error('Выберите участника для каждого упоминания.');
  }
  if (extras.some(binding => !allowed.has(binding.participant))) throw new Error('Выберите участника для дополнительного упоминания.');
  const bindings = [...mentions.map((mention, i) => ({
    start: mention.start, end: mention.end, participant: selections[i],
  })), ...extras];
  const ordered = [...bindings].sort((a, b) => a.start - b.start);
  if (bindings.length < 1 || bindings.length > 256 || ordered.some((binding, i) =>
    !Number.isInteger(binding.start) || !Number.isInteger(binding.end) || binding.start < 0 || binding.end <= binding.start ||
    (i > 0 && ordered[i - 1].end > binding.start))) throw new Error('Некорректные или пересекающиеся диапазоны упоминаний.');
  return { text_sha256: detail.text_sha256, bindings };
}

// Only an explicit user action sends/re-sends a request; no automatic retry loops.
export class QuestionFlow {
  constructor(api, changed = () => {}) {
    this.api = api;
    this.changed = changed;
    this.dialog = null;
    this.reset();
  }

  reset() {
    this.pending = null;
    this.detail = null;
    this.choices = [];
    this.retained = [];
    this.state = 'ready';
    this.message = '';
    this.result = null;
  }

  notify() { this.changed(this); }

  setDialog(dialog) {
    if (this.state === 'sending') throw new Error('Дождитесь завершения запроса.');
    this.reset();
    this.dialog = dialog;
    this.notify();
  }

  async submit(input) {
    if (this.state === 'sending') return;
    if (!this.dialog) throw new Error('Сначала создайте диалог.');
    this.pending = Object.freeze({ ...input, dialog_id: this.dialog.id, date: this.dialog.on_date });
    this.result = null;
    return this.send();
  }

  async prepareManual(input) {
    if (this.state === 'sending') return;
    if (!this.dialog) throw new Error('Сначала создайте диалог.');
    this.pending = Object.freeze({ ...input, kind: 'text', dialog_id: this.dialog.id, date: this.dialog.on_date });
    this.result = null;
    this.state = 'sending';
    this.notify();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input.text));
    const text_sha256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    this.detail = { code: 'person_identity_required', text_sha256, masked_text: 'Выделите имена и местоимения в исходном вопросе ниже. Для одного человека выберите одного участника.', groups: [] };
    this.choices = choicesFor(this.detail);
    this.state = 'identity';
    this.message = 'Ручное уточнение: добавьте нужные упоминания и выберите участников.';
    this.notify();
  }

  async confirm(selections, extras = []) {
    if (this.state !== 'identity') return;
    const ranges = [...this.detail.groups.flatMap(group => group.mentions), ...extras];
    const retained = this.retained.filter(binding => !ranges.some(range => binding.start < range.end && binding.end > range.start));
    const resolution = makeResolution(this.detail, selections, this.choices, [...retained, ...extras]);
    return this.send(resolution);
  }

  refresh() {
    if (!['stale', 'busy', 'renewed'].includes(this.state)) return;
    return this.send();
  }

  cancel() {
    if (this.state === 'sending') return;
    this.reset();
    this.notify();
  }

  async send(resolution) {
    if (!this.pending || this.state === 'sending') return;
    const previousChoices = this.choices;
    this.detail = null;
    this.choices = [];
    this.state = 'sending';
    this.message = 'Вопрос обрабатывается…';
    this.notify();
    try {
      this.result = await this.api.ask(this.pending, resolution);
      this.pending = null;
      this.retained = [];
      this.state = 'answered';
      this.message = 'Ответ готов.';
    } catch (error) {
      this.state = error instanceof ApiError ? classify(error) : 'error';
      if (this.state === 'identity') {
        this.detail = error.detail;
        this.choices = choicesFor(error.detail);
        // A partial manual decision can provoke another409. Keep explicit spans from
        // that same exact source; the failed transaction has not saved them server-side.
        this.retained = resolution?.text_sha256 === error.detail.text_sha256 ? resolution.bindings : [];
        for (const binding of this.retained) {
          if (!this.choices.some(choice => choice.value === binding.participant)) {
            const prior = previousChoices.find(choice => choice.value === binding.participant);
            this.choices.push({ value: binding.participant, label: prior ? `Ранее выбран: ${prior.label}` : 'Ранее выбранный участник' });
          }
        }
        this.message = 'Уточните, какие упоминания относятся к одному человеку.';
      } else if (this.state === 'stale') {
        this.retained = [];
        const fresh = error.detail?.fresh_identity;
        if (fresh?.code === 'person_identity_required' && fresh.groups?.length) {
          this.state = 'identity';
          this.detail = fresh;
          this.choices = choicesFor(fresh);
          this.message = 'Текст распознавания изменился. Участники сброшены: проверьте новый текст и выберите заново. Если распознавание меняется повторно, отмените запрос и введите вопрос текстом.';
        } else {
          this.message = 'Текст распознавания или привязки изменились. Получите новое уточнение и выберите участников заново. При повторном изменении введите вопрос текстом.';
        }
      } else if (this.state === 'expired') {
        this.retained = [];
        this.pending = null;
        this.dialog = null;
        this.message = 'Сеанс завершён. Создайте новый диалог и отправьте вопрос заново.';
      } else if (this.state === 'auth') {
        this.retained = [];
        this.pending = null;
        this.dialog = null;
        this.api.tokens = null;
        this.message = 'Вход истёк. Войдите снова; затем создайте диалог.';
      } else if (this.state === 'renewed') {
        this.retained = [];
        this.message = 'Вход обновлён, но вопрос автоматически не повторялся: сервер мог его уже принять. Проверьте историю или повторите вручную.';
      } else if (this.state === 'busy') {
        this.retained = [];
        this.message = 'Предыдущее сообщение ещё обрабатывается. Повторите позже.';
      } else {
        this.retained = [];
        // API validation details can contain original inputs: never reflect them blindly.
        this.pending = null;
        this.message = 'Не удалось получить ответ. Проверьте соединение и настройки сервиса. Перед повтором проверьте историю диалога: сервер мог принять вопрос.';
      }
    }
    this.notify();
  }
}
