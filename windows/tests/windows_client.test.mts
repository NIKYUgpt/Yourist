import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, YouristApiClient } from '../src/api/client.ts';
import { buildHighlightSegments, sliceCodePoints } from '../src/utils/unicode.ts';
import { clearTelemetryEvents, getTelemetryEvents, recordTelemetry } from '../src/utils/telemetry.ts';

test('Unicode code points slicing handles emoji + Cyrillic accurately (Python contract)', () => {
  const text = '💼 Иванов подал заявление, а Иванов отказал';
  assert.equal(sliceCodePoints(text, 2, 8), 'Иванов');
  assert.equal(sliceCodePoints(text, 28, 34), 'Иванов');

  const segments = buildHighlightSegments(text, [
    { start: 2, end: 8, mentionIndex: 0 },
    { start: 28, end: 34, mentionIndex: 1 },
  ]);
  assert.deepEqual(
    segments.map((s) => [s.text, s.mentionIndex]),
    [
      ['💼 ', null],
      ['Иванов', 0],
      [' подал заявление, а ', null],
      ['Иванов', 1],
      [' отказал', null],
    ],
  );
});

test('YouristApiClient retries GET once after shared 401 refresh, never replays POST', async () => {
  let refreshCalls = 0;
  let getCalls = 0;
  let postCalls = 0;

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;

    if (url.endsWith('/api/v1/auth/refresh')) {
      refreshCalls += 1;
      return new Response(
        JSON.stringify({ access_token: 'fresh-access', refresh_token: 'fresh-refresh' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.includes('/assistant/dialogs') && init?.method === 'GET') {
      getCalls += 1;
      if (auth === 'Bearer stale-access') {
        return new Response(JSON.stringify({ detail: 'expired' }), { status: 401 });
      }
      return new Response(JSON.stringify({ items: [], total: 0 }), { status: 200 });
    }

    if (url.includes('/assistant/questions') && init?.method === 'POST') {
      postCalls += 1;
      return new Response(JSON.stringify({ detail: 'expired' }), { status: 401 });
    }

    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  const client = new YouristApiClient({
    apiBaseUrl: 'http://localhost:8000',
    fetcher: mockFetch,
  });
  client.setTokens({ access_token: 'stale-access', refresh_token: 'stale-refresh' });

  const [r1, r2] = await Promise.all([client.listDialogs(), client.listDialogs()]);
  assert.equal(r1.total, 0);
  assert.equal(r2.total, 0);
  assert.equal(refreshCalls, 1);
  assert.equal(getCalls, 4);

  client.setTokens({ access_token: 'stale-access', refresh_token: 'stale-refresh' });
  await assert.rejects(
    () =>
      client.ask({
        kind: 'text',
        text: 'Проверка',
        dialog_id: 'd1',
      }),
    (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 401);
      assert.equal(err.refreshed, true);
      return true;
    },
  );
  assert.equal(postCalls, 1);
});

test('YouristApiClient uploads real Blob in FormData on Web (not RN uri object)', async () => {
  let capturedFile: unknown = null;
  const mockFetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    const body = init?.body;
    assert.ok(body instanceof FormData);
    capturedFile = body.get('file');
    return new Response(
      JSON.stringify({
        id: 'q1',
        dialog_id: 'd1',
        turn_no: 1,
        created_at: new Date().toISOString(),
        on_date: '2026-12-20',
        source: 'photo',
        text: 'ok',
        status: 'answered',
        pii: {},
        answer: null,
      }),
      { status: 201 },
    );
  }) as typeof fetch;

  const client = new YouristApiClient({
    apiBaseUrl: 'http://localhost:8000',
    fetcher: mockFetch,
  });
  const fakeBlob = new Blob(['fake-image-bytes'], { type: 'image/jpeg' });
  await client.ask({
    kind: 'photo',
    text: 'Проверь приказ',
    dialog_id: 'd1',
    file: { uri: 'blob:test', name: 'order.jpg', mimeType: 'image/jpeg', blob: fakeBlob },
  });

  assert.ok(capturedFile instanceof Blob);
  assert.equal((capturedFile as File).name, 'order.jpg');
});

test('ApiError classifies 409 person_identity_required, session_expired, and 422 invalid_person_resolution', () => {
  const err409 = new ApiError(409, {
    code: 'person_identity_required',
    message: 'Уточните участников',
    text_sha256: 'a'.repeat(64),
    masked_text: '[ФИО_1]',
    groups: [],
  });
  assert.equal(err409.isIdentityRequired(), true);
  assert.equal(err409.isSessionExpired(), false);

  const errExpired = new ApiError(409, {
    code: 'session_expired',
    message: 'Сеанс завершён',
  });
  assert.equal(errExpired.isSessionExpired(), true);

  const err422 = new ApiError(422, {
    code: 'invalid_person_resolution',
    message: 'Устаревшая привязка',
  });
  assert.equal(err422.isInvalidResolution(), true);
});

test('Telemetry buffer stores only sanitized metadata (152-FZ)', () => {
  clearTelemetryEvents();
  recordTelemetry({
    run_id: 'test-run',
    platform: 'web',
    client_version: '1.0.0',
    timestamp: '2026-12-20T12:00:00Z',
    source: 'text',
    payload_bytes: 120,
    http_status: 201,
    error_code: null,
    t_e2e_ms: 1450.7,
    t_server_ms: null,
    t_409_modal_ms: null,
    dropped_at_409: false,
    answer_verdict: 'passed',
    verify_verdict: 'supported',
    pii_counts: { PERSON: 2 },
    opened_trustbar: true,
    opened_citations_count: 1,
    t_corpus_ms: 112.2,
  });
  const events = getTelemetryEvents();
  assert.equal(events.length, 1);
  assert.equal(events[0].t_e2e_ms, 1451);
  assert.equal('text' in events[0], false);
  clearTelemetryEvents();
});
