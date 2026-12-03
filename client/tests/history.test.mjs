import test from 'node:test';
import assert from 'node:assert/strict';
import { Api } from '../api.mjs';
import { HistoryModel, PLACEHOLDER_NOTE } from '../history.mjs';

const json = (status, body) => ({ status, ok: status < 400, json: async () => body });
const dlg = id => ({ id, on_date: '2026-12-04', created_at: '2026-12-04T10:00:00Z', updated_at: '2026-12-04T10:00:00Z', expires_at: '2026-12-05T10:00:00Z' });
function model(handler) {
  const calls = [];
  const api = new Api(async (url, init) => { calls.push({ url, ...init }); return handler(url, init); });
  api.tokens = { access_token: 'a', refresh_token: 'r' };
  return { history: new HistoryModel(api), calls };
}

test('список диалогов с постраничной подгрузкой через GET', async () => {
  const { history, calls } = model(url => url.includes('offset=0')
    ? json(200, { items: [dlg('1'), dlg('2')], total: 3 }) : json(200, { items: [dlg('3')], total: 3 }));
  await history.load();
  await history.load(true);
  assert.deepEqual(history.dialogs.map(d => d.id), ['1', '2', '3']);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].body, undefined);
  assert.ok(calls[1].url.includes('offset=2'));
});

test('пустой список и просмотр сообщений с метками остаются текстом', async () => {
  const empty = model(() => json(200, { items: [], total: 0 }));
  await empty.history.load();
  assert.match(empty.history.message, /нет/);
  const { history, calls } = model(() => json(200, { items: [{ id: 'q', text: 'Что делать с [ФИО_1]?', source: 'text', answer: { text: 'Ответ про [ФИО_1]' } }], total: 1 }));
  await history.open('d/1');
  assert.equal(history.openId, 'd/1');
  assert.equal(history.messages[0].text, 'Что делать с [ФИО_1]?');
  assert.ok(calls[0].url.includes('/dialogs/d%2F1/messages'));
  assert.match(PLACEHOLDER_NOTE, /\[ФИО_1\]/);
});

test('удаление: DELETE, убирает диалог и закрывает его просмотр; ошибка не удаляет локально', async () => {
  let fail = true;
  const { history, calls } = model((url, init) => {
    if (init.method === 'DELETE') return fail ? json(503, { detail: 'deid' }) : { status: 204, ok: true };
    if (url.includes('/messages')) return json(200, { items: [], total: 0 });
    return json(200, { items: [dlg('1'), dlg('2')], total: 2 });
  });
  await history.load();
  await history.open('1');
  assert.equal(await history.remove('1'), false);
  assert.equal(history.dialogs.length, 2);
  fail = false;
  assert.equal(await history.remove('1'), true);
  assert.deepEqual(history.dialogs.map(d => d.id), ['2']);
  assert.equal(history.openId, null);
  assert.equal(calls.filter(c => c.method === 'DELETE').length, 2);
});

test('очистка отбрасывает ответ, пришедший после выхода', async () => {
  let release;
  const { history } = model(() => new Promise(resolve => { release = () => resolve(json(200, { items: [dlg('1')], total: 1 })); }));
  const pending = history.load();
  history.clear();
  release();
  await pending;
  assert.deepEqual(history.dialogs, []);
});

test('401 в истории после refresh повторяет GET один раз', async () => {
  let listed = 0;
  const { history } = model(async (url, init) => {
    if (url.endsWith('/auth/refresh')) return json(200, { access_token: 'b', refresh_token: 's' });
    listed += 1;
    return init.headers.Authorization === 'Bearer b' ? json(200, { items: [dlg('1')], total: 1 }) : json(401, { detail: 'x' });
  });
  await history.load();
  assert.equal(history.dialogs.length, 1);
  assert.equal(listed, 2);
});
