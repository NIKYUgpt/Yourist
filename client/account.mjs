import { ApiError } from './api.mjs';

// Логика регистрации и подтверждения email без DOM. Пароль и токен не сохраняются.
export function validateRegistration({ email, password, password2, consent }) {
  const problems = [];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((email || '').trim())) problems.push('Укажите корректный email.');
  const length = Array.from(password || '').length;
  if (length < 8 || length > 128) problems.push('Пароль должен содержать от 8 до 128 символов.');
  if (password !== password2) problems.push('Пароли не совпадают.');
  if (!consent) problems.push('Нужно согласие на обработку персональных данных.');
  return problems;
}

// В письме ссылка вида .../verify-email?token=...; принимаем ссылку целиком или сам токен.
export function extractVerifyToken(input) {
  const value = (input || '').trim();
  if (!value) return '';
  const match = value.match(/[?&#]token=([^&#\s]+)/);
  if (match) {
    try { return decodeURIComponent(match[1]); } catch { return ''; }
  }
  return /\s/.test(value) ? '' : value;
}

export class AccountFlow {
  constructor(api) {
    this.api = api;
    this.busy = false;
    this.registeredEmail = '';
  }

  async #run(action, errors) {
    if (this.busy) return { ok: false, message: 'Дождитесь завершения запроса.' };
    this.busy = true;
    try { return { ok: true, ...(await action()) }; }
    catch (error) { return { ok: false, message: errors(error) }; }
    finally { this.busy = false; }
  }

  register(form) {
    const problems = validateRegistration(form);
    if (problems.length) return Promise.resolve({ ok: false, message: problems.join(' ') });
    return this.#run(async () => {
      await this.api.register(form.email.trim(), form.password, true);
      this.registeredEmail = form.email.trim();
      return { message: 'Аккаунт создан. Мы отправили письмо со ссылкой подтверждения; вставьте ссылку или код ниже.' };
    }, error => {
      if (error instanceof ApiError && error.status === 409) return 'Этот email уже зарегистрирован. Войдите или запросите письмо подтверждения повторно.';
      if (error instanceof ApiError && error.status === 422) return 'Проверьте email, пароль (8–128 символов) и согласие на обработку данных.';
      return 'Не удалось зарегистрироваться. Проверьте соединение. Если письмо не придёт, запросите его повторно: повторная отправка регистрации может дать конфликт.';
    });
  }

  verify(input) {
    const token = extractVerifyToken(input);
    if (!token) return Promise.resolve({ ok: false, message: 'Вставьте ссылку из письма или код подтверждения.' });
    return this.#run(async () => {
      await this.api.verifyEmail(token);
      return { message: 'Email подтверждён. Теперь можно войти.' };
    }, error => error instanceof ApiError && error.status === 400
      ? 'Ссылка недействительна или устарела. Запросите новое письмо.'
      : 'Не удалось подтвердить email. Проверьте соединение и повторите.');
  }

  resend(email) {
    const value = (email || this.registeredEmail || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return Promise.resolve({ ok: false, message: 'Укажите email для повторной отправки.' });
    return this.#run(async () => {
      await this.api.resendVerification(value);
      return { message: 'Если адрес зарегистрирован и не подтверждён, письмо отправлено.' };
    }, () => 'Не удалось отправить письмо. Повторите позже.');
  }
}
