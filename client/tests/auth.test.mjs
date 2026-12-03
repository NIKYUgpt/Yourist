import test from 'node:test';
import assert from 'node:assert/strict';
import { Api, ApiError } from '../api.mjs';
import { AccountFlow, extractVerifyToken, validateRegistration } from '../account.mjs';
import { QuestionFlow } from '../identity.mjs';

const json = (status, body) => ({ status, ok: status < 400, json: async () => body });
function scripted(handler) {
  const calls = [];
  const fetcher = async (url, init) => { calls.push({ url, ...init }); return handler(url, init, calls.length); };
  return { api: new Api(fetcher), calls };
}
const tokens = (n) => ({ access_token: `a${n}`, refresh_token: `r${n}`, token_type: 'bearer', expires_in: 900 });

test('регистрация: валидация на клиенте и тело запроса с pd_consent', async () => {
  assert.equal(validateRegistration({ email: 'a@b.ru', password: '12345678', password2: '12345678', consent: true }).length, 0);
  assert.equal(validateRegistration({ email: 'x', password: '123', password2: '1', consent: false }).length, 4);
  assert.equal(validateRegistration({ email: 'a@b.ru', password: '😀'.repeat(8), password2: '😀'.repeat(8), consent: true }).length, 0);
  const { api, calls } = scripted(() => json(201, { id: '1' }));
  const flow = new AccountFlow(api);
  const bad = await flow.register({ email: 'a@b.ru', password: '1', password2: '1', consent: true });
  assert.equal(bad.ok, false);
  assert.equal(calls.length, 0);
  const ok = await flow.register({ email: ' a@b.ru ', password: 'password1', password2: 'password1', consent: true });
  assert.equal(ok.ok, true);
  assert.equal(calls[0].url, '/api/v1/auth/register');
  assert.deepEqual(JSON.parse(calls[0].body), { email: 'a@b.ru', password: 'password1', pd_consent: true });
  assert.equal(calls[0].headers.Authorization, undefined);
});

test('регистрация: 409 и 422 дают безопасные сообщения без эха данных', async () => {
  const mk = status => new AccountFlow(scripted(() => json(status, { detail: status === 422 ? [{ input: 'secret-pass' }] : 'dup' })).api);
  const form = { email: 'a@b.ru', password: 'secret-pass', password2: 'secret-pass', consent: true };
  const r409 = await mk(409).register(form);
  const r422 = await mk(422).register(form);
  assert.match(r409.message, /уже зарегистрирован/);
  assert.doesNotMatch(r422.message, /secret-pass/);
});

test('подтверждение email: токен из ссылки или голый токен; 400 понятен', async () => {
  assert.equal(extractVerifyToken('https://x.ru/verify-email?token=abc.def-1&x=2'), 'abc.def-1');
  assert.equal(extractVerifyToken('  abc.def  '), 'abc.def');
  assert.equal(extractVerifyToken('два слова'), '');
  assert.equal(extractVerifyToken(''), '');
  const { api, calls } = scripted((url) => json(200, { id: '1', is_verified: true }));
  const flow = new AccountFlow(api);
  assert.equal((await flow.verify('')).ok, false);
  assert.equal((await flow.verify('http://h/verify-email?token=T1')).ok, true);
  assert.deepEqual(JSON.parse(calls[0].body), { token: 'T1' });
  const bad = await new AccountFlow(scripted(() => json(400, { detail: 'x' })).api).verify('T');
  assert.match(bad.message, /недействительна/);
});

test('повторная отправка письма использует email регистрации', async () => {
  const { api, calls } = scripted(() => json(202, { detail: 'ok' }));
  const flow = new AccountFlow(api);
  assert.equal((await flow.resend('')).ok, false);
  flow.registeredEmail = 'a@b.ru';
  assert.equal((await flow.resend('')).ok, true);
  assert.equal(calls[0].url, '/api/v1/auth/resend-verification');
});

test('refresh: один запрос на параллельные 401, GET повторяется один раз', async () => {
  let refreshes = 0;
  const { api, calls } = scripted(async (url, init) => {
    if (url.endsWith('/auth/refresh')) { refreshes += 1; await Promise.resolve(); return json(200, tokens(2)); }
    return init.headers.Authorization === 'Bearer a2' ? json(200, { items: [], total: 0 }) : json(401, { detail: 'expired' });
  });
  api.tokens = tokens(1);
  const [x, y] = await Promise.all([api.listDialogs(), api.listDialogs()]);
  assert.deepEqual(x, { items: [], total: 0 });
  assert.equal(y.total, 0);
  assert.equal(refreshes, 1);
  assert.equal(api.tokens.access_token, 'a2');
  assert.equal(calls.filter(c => c.url.includes('/dialogs')).length, 4);
  assert.deepEqual(JSON.parse(calls.find(c => c.url.endsWith('/auth/refresh')).body), { refresh_token: 'r1' });
});

test('refresh: повторный 401 после обновления не зацикливается', async () => {
  let refreshes = 0;
  const { api } = scripted(url => {
    if (url.endsWith('/auth/refresh')) { refreshes += 1; return json(200, tokens(2)); }
    return json(401, { detail: 'no' });
  });
  api.tokens = tokens(1);
  await assert.rejects(api.listDialogs(), error => error.status === 401);
  assert.equal(refreshes, 1);
});

test('refresh: POST вопроса не повторяется, пользователь получает состояние renewed', async () => {
  const { api, calls } = scripted((url, init) => {
    if (url.endsWith('/auth/refresh')) return json(200, tokens(2));
    return init.headers.Authorization === 'Bearer a2' ? json(201, { id: 'q' }) : json(401, { detail: 'expired' });
  });
  api.tokens = tokens(1);
  const flow = new QuestionFlow(api);
  flow.setDialog({ id: 'd', on_date: '2026-12-04', expires_at: '2026-12-05T00:00:00Z' });
  await flow.submit({ kind: 'text', text: 'вопрос' });
  assert.equal(flow.state, 'renewed');
  assert.equal(calls.filter(c => c.url.endsWith('/questions')).length, 1);
  assert.equal(api.tokens.access_token, 'a2');
  assert.ok(flow.pending);
  await flow.refresh(); // ручной повтор
  assert.equal(flow.state, 'answered');
  assert.equal(calls.filter(c => c.url.endsWith('/questions')).length, 2);
});

test('refresh: отклонённый refresh-токен завершает сеанс как прежний 401', async () => {
  const { api } = scripted(url => json(401, { detail: 'invalid' }));
  api.tokens = tokens(1);
  const flow = new QuestionFlow(api);
  flow.setDialog({ id: 'd', on_date: '2026-12-04', expires_at: '2026-12-05T00:00:00Z' });
  await flow.submit({ kind: 'text', text: 'вопрос' });
  assert.equal(flow.state, 'auth');
  assert.equal(api.tokens, null);
  assert.equal(flow.pending, null);
});

test('refresh: сетевой сбой при обновлении сохраняет токены и не повторяет запрос', async () => {
  let n = 0;
  const { api } = scripted(url => {
    n += 1;
    if (url.endsWith('/auth/refresh')) throw new TypeError('network');
    return json(401, { detail: 'expired' });
  });
  api.tokens = tokens(1);
  await assert.rejects(api.listDialogs(), error => error instanceof ApiError && error.status === 401 && !error.refreshed);
  assert.equal(n, 2);
  assert.equal(api.tokens.access_token, 'a1');
});

test('refresh не вызывается без входа и для неавторизованных запросов', async () => {
  const { api, calls } = scripted(() => json(401, { detail: 'bad' }));
  await assert.rejects(api.login('a@b.ru', 'x'));
  assert.equal(calls.length, 1);
});
