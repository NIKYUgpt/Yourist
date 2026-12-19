import test from 'node:test';
import assert from 'node:assert/strict';
import { Api, ApiError } from '../api.mjs';
import { QuestionFlow, choicesFor, classify, codePointSlice, makeResolution } from '../identity.mjs';

const challenge = (hash = 'a'.repeat(64)) => ({ code: 'person_identity_required', text_sha256: hash,
  masked_text: '😀 [ФИО_1] встретил [ФИО_2]', groups: [{
    mentions: [{ start: 2, end: 6, placeholder: '[ФИО_1]' }, { start: 16, end: 20, placeholder: '[ФИО_2]' }],
    candidates: ['[ФИО_7]'],
  }],
});
const dialog = { id: 'dialog-a', on_date: '2026-11-24', expires_at: '2026-11-25T12:00:00Z' };
function fixture(outcomes) {
  const calls = [];
  const api = { tokens: {}, ask: async (...args) => {
    calls.push(args);
    const next = outcomes.shift();
    if (next instanceof Error) throw next;
    return next;
  } };
  const flow = new QuestionFlow(api);
  flow.setDialog(dialog);
  return { flow, calls, api };
}

test('Python Unicode positions preserve astral code points and exclude end', () => {
  assert.equal(codePointSlice('😀 Иван встретил Иван', 2, 6), 'Иван');
});

test('explicit same/different choices preserve all ranges and never accept preview placeholders', () => {
  const detail = challenge();
  const choices = choicesFor(detail);
  const actor = choices[1].value;
  const same = makeResolution(detail, [actor, actor], choices);
  assert.deepEqual(same.bindings.map(b => [b.start, b.end, b.participant]), [[2, 6, actor], [16, 20, actor]]);
  assert.equal(makeResolution(detail, [actor, '[ФИО_7]'], choices).bindings[1].participant, '[ФИО_7]');
  assert.throws(() => makeResolution(detail, [actor, '[ФИО_1]'], choices));
  assert.throws(() => makeResolution(detail, [actor, ''], choices));
  assert.throws(() => makeResolution(detail, [actor], choices));
});

test('409 stops, confirmation replays exact frozen question/date/dialog once', async () => {
  const detail = challenge();
  const { flow, calls } = fixture([new ApiError(409, detail), { id: 'answer' }]);
  const input = { kind: 'text', text: '😀 Иван встретил Иван' };
  await flow.submit(input);
  assert.equal(flow.state, 'identity');
  assert.equal(calls.length, 1);
  input.text = 'changed externally';
  const original = calls[0][0];
  const actor = flow.choices[1].value;
  await flow.confirm([actor, actor]);
  assert.equal(calls[1][0], original);
  assert.equal(original.text, '😀 Иван встретил Иван');
  assert.equal(original.dialog_id, dialog.id);
  assert.equal(original.date, dialog.on_date);
  assert.equal(calls[1][1].text_sha256, detail.text_sha256);
  assert.equal(flow.state, 'answered');
  assert.equal(flow.pending, null);
  assert.equal(flow.detail, null);
});

test('legacy 422 drops bindings; explicit refresh repeats same media without resolution', async () => {
  const file = new File(['synthetic audio'], 'voice.ogg', { type: 'audio/ogg' });
  const { flow, calls } = fixture([
    new ApiError(409, challenge()), new ApiError(422, { code: 'invalid_person_resolution' }),
    new ApiError(409, challenge('b'.repeat(64))),
  ]);
  await flow.submit({ kind: 'voice', file, text: '' });
  const oldActor = flow.choices[1].value;
  await flow.confirm([oldActor, oldActor]);
  assert.equal(flow.state, 'stale');
  assert.equal(flow.detail, null);
  assert.deepEqual(flow.choices, []);
  assert.equal(calls.length, 2);
  await flow.refresh();
  assert.equal(calls.length, 3);
  assert.equal(calls[2][1], undefined);
  assert.equal(calls[2][0].file, file);
  assert.equal(flow.detail.text_sha256, 'b'.repeat(64));
  assert.notEqual(flow.choices[1].value, oldActor);
});

test('fresh_identity from stale422 renders new challenge without automatic recognition retry', async () => {
  const fresh = challenge('c'.repeat(64));
  const { flow, calls } = fixture([new ApiError(409, challenge()), new ApiError(422, {
    code: 'invalid_person_resolution', reason: 'text_changed', fresh_identity: fresh,
  })]);
  await flow.submit({ kind: 'photo', file: new File(['photo'], 'x.png'), text: 'Вопрос' });
  const priorChoices = flow.choices;
  await flow.confirm([priorChoices[1].value, priorChoices[1].value]);
  assert.equal(calls.length, 2);
  assert.equal(flow.state, 'identity');
  assert.equal(flow.detail, fresh);
  assert.notEqual(flow.choices[1].value, priorChoices[1].value);
  assert.throws(() => makeResolution(fresh, [priorChoices[1].value, priorChoices[1].value], flow.choices));
});

test('session expiration differs from person409 and busy409, clears pending/session', async () => {
  assert.equal(classify(new ApiError(409, { code: 'session_busy' })), 'busy');
  assert.equal(classify(new ApiError(409, 'Предыдущее сообщение ещё обрабатывается')), 'busy');
  for (const detail of [{ code: 'session_expired' }, 'Сеанс завершён; начните новый диалог', 'Сеанс обезличивания завершён; начните новый диалог']) {
    const { flow, calls } = fixture([new ApiError(409, detail)]);
    await flow.submit({ kind: 'text', text: 'Вопрос' });
    assert.equal(flow.state, 'expired');
    assert.equal(flow.pending, null);
    assert.equal(flow.dialog, null);
    assert.equal(calls.length, 1);
  }
});

test('changing dialog or cancel clears prior original, hash and participant choices', async () => {
  const { flow } = fixture([new ApiError(409, challenge()), new ApiError(409, challenge())]);
  await flow.submit({ kind: 'text', text: 'Вопрос' });
  flow.cancel();
  assert.equal(flow.pending, null);
  await flow.submit({ kind: 'text', text: 'Вопрос другой' });
  flow.setDialog({ ...dialog, id: 'dialog-b' });
  assert.equal(flow.detail, null);
  assert.equal(flow.pending, null);
  assert.deepEqual(flow.choices, []);
});

test('401 clears tokens and pending; generic validation does not expose reflected input', async () => {
  const { flow, api } = fixture([new ApiError(401, 'expired')]);
  await flow.submit({ kind: 'text', text: 'Private question' });
  assert.equal(api.tokens, null);
  assert.equal(flow.pending, null);
  const other = fixture([new ApiError(422, [{ input: 'private input' }])]);
  await other.flow.submit({ kind: 'text', text: 'Private question' });
  assert.equal(other.flow.state, 'error');
  assert.ok(!other.flow.message.includes('private input'));
});

test('busy and duplicate actions never trigger concurrent sends or dialog mutation', async () => {
  let resolve;
  const api = { ask: () => new Promise(r => { resolve = r; }) };
  const flow = new QuestionFlow(api);
  flow.setDialog(dialog);
  const first = flow.submit({ kind: 'text', text: 'Первый вопрос' });
  await flow.submit({ kind: 'text', text: 'Второй вопрос' });
  assert.equal(flow.pending.text, 'Первый вопрос');
  assert.throws(() => flow.setDialog(dialog));
  resolve({ id: 'ok' });
  await first;
  assert.equal(flow.state, 'answered');
});

test('manual preflight hashes exact text and sends explicit name/pronoun spans only on confirmation', async () => {
  const { flow, calls } = fixture([{ id: 'answer' }]);
  await flow.prepareManual({ text: '😀 Иван сказал, он уйдёт' });
  assert.equal(calls.length, 0);
  assert.equal(flow.state, 'identity');
  // Independently checked with Python hashlib on the exact UTF-8 source string.
  assert.equal(flow.detail.text_sha256, '725ae575fedccb11e25800f26d0674ad25aa3fbe74af5fdfaf7cf11bf3043082');
  const actor = flow.choices[0].value;
  await flow.confirm([], [{ start: 2, end: 6, participant: actor }, { start: 15, end: 17, participant: actor }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].bindings[1].participant, actor);
});

test('manual spans reject overlap, blank actors, empty and invalid ranges', () => {
  const detail = challenge();
  const choices = choicesFor(detail);
  const actor = choices[1].value;
  assert.throws(() => makeResolution(detail, [actor, actor], choices, [{ start: 3, end: 5, participant: actor }]));
  assert.throws(() => makeResolution(detail, [actor, actor], choices, [{ start: 8, end: 8, participant: actor }]));
  assert.throws(() => makeResolution({ ...detail, groups: [] }, [], choices, []));
});

test('partial manual409 preserves explicit pronoun spans until complete confirmation; stale drops them', async () => {
  const { flow, calls } = fixture([new ApiError(409, challenge()), { id: 'ok' }]);
  await flow.prepareManual({ text: '😀 Иван встретил Иван, он ушёл' });
  // Use the exact source hash in the returned synthetic challenge.
  const digest = flow.detail.text_sha256;
  const oldAsk = flow.api.ask;
  flow.api.ask = async (...args) => {
    try { return await oldAsk(...args); }
    catch (error) { error.detail.text_sha256 = digest; throw error; }
  };
  const actor = flow.choices[0].value;
  await flow.confirm([], [{ start: 2, end: 6, participant: actor }, { start: 22, end: 24, participant: actor }]);
  assert.equal(flow.state, 'identity');
  assert.equal(flow.retained.length, 2);
  assert.ok(flow.choices.some(choice => choice.value === actor));
  await flow.confirm([actor, actor]);
  assert.deepEqual(calls[1][1].bindings.map(binding => [binding.start, binding.end]), [[2, 6], [16, 20], [22, 24]]);
  assert.deepEqual(flow.retained, []);
});

test('API repeats original text JSON and multipart file/photo question with exact resolution', async () => {
  const calls = [];
  const api = new Api(async (url, options) => {
    calls.push([url, options]);
    return new Response(JSON.stringify({ id: 'ok' }), { status: 201, headers: { 'Content-Type': 'application/json' } });
  });
  api.tokens = { access_token: 'test-memory-token' };
  const resolution = { text_sha256: 'a'.repeat(64), bindings: [{ start: 0, end: 4, participant: 'actor_a' }] };
  await api.ask({ kind: 'text', text: ' exact text ', dialog_id: 'id', date: '2026-11-24' }, resolution);
  assert.deepEqual(JSON.parse(calls[0][1].body), { text: ' exact text ', dialog_id: 'id', date: '2026-11-24', person_resolution: resolution });
  for (const kind of ['voice', 'photo']) {
    const file = new File(['synthetic media'], 'sample.dat', { type: 'image/png' });
    const original = { kind, text: ' original photo question ', file, date: '2026-11-24', dialog_id: 'id' };
    await api.ask(original);
    await api.ask(original, resolution);
    const [url, options] = calls.at(-1);
    assert.equal(url, `/api/v1/assistant/questions/${kind}`);
    assert.equal(options.headers['Content-Type'], undefined);
    assert.equal(options.headers.Authorization, 'Bearer test-memory-token');
    assert.equal(options.body.get('dialog_id'), 'id');
    assert.equal(options.body.get('date'), '2026-11-24');
    assert.deepEqual(JSON.parse(options.body.get('person_resolution')), resolution);
    assert.equal(await options.body.get('file').text(), 'synthetic media');
    assert.equal(options.body.get('text'), kind === 'photo' ? ' original photo question ' : null);
    assert.equal(calls.at(-2)[1].body.get('person_resolution'), null);
  }
});
