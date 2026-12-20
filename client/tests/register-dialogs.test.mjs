import assert from 'node:assert/strict';
import test from 'node:test';
import { Api, userMessage } from '../api.mjs';
import { expired, processingNotice } from '../dialogs.mjs';

test('registration requires explicit consent and never sends an access token', async () => {
  let calls = 0;
  const api = new Api(async (url, opts) => {
    calls++;
    assert.equal(url, '/api/v1/auth/register');
    assert.equal(opts.method, 'POST');
    assert.equal(opts.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(opts.body), {
      email: 'demo@example.org', password: 'pass word ', pd_consent: true,
    });
    return Response.json({}, {status: 201});
  });
  api.tokens = {access_token: 'existing'};
  for (const value of [false, undefined, 'on']) {
    assert.throws(() => api.register('demo@example.org', 'pass word ', value), {status:422});
  }
  await api.register(' demo@example.org ', 'pass word ', true);
  assert.equal(calls, 1);
  assert.match(userMessage({status:409}, 'register'), /зарегистрирована/);
});

test('dialog history reads all pages and deletes only the selected ID', async () => {
  const calls = [];
  const api = new Api(async (url, opts) => {
    assert.equal(opts.headers.Authorization, 'Bearer own');
    calls.push([url.replace('/api/v1/assistant/', ''), opts.method]);
    if (opts.method === 'DELETE') return new Response(null, {status:204});
    return Response.json({items:[{id:calls.length}],total:2});
  });
  api.tokens = {access_token:'own'};
  await api.listDialogs(10);
  assert.deepEqual(await api.history('a/b'), [{id:2},{id:3}]);
  await api.deleteDialog('a/b');
  assert.deepEqual(calls, [
    ['dialogs?offset=10&limit=10','GET'],
    ['dialogs/a%2Fb/messages?offset=0&limit=100','GET'],
    ['dialogs/a%2Fb/messages?offset=1&limit=100','GET'],
    ['dialogs/a%2Fb','DELETE'],
  ]);
  assert.equal(expired({expires_at:'2025-01-01T10:00:00Z'},Date.parse('2025-01-01T10:00:00Z')),true);
});

test('differentiate original files, partial masking, external text and unknown mode',()=>{
  const flags = {text:false,deid:false,voice:true,photo:false};
  assert.match(processingNotice(flags,'voice'),/исходную запись/);
  assert.match(processingNotice(flags,'photo'),/локальные/);
  assert.match(processingNotice({...flags,photo:true},'photo'),/исходное фото/);
  assert.match(processingNotice({...flags,deid:true},'text'),/остаться имена/);
  assert.match(processingNotice({...flags,text:true},'text'),/внешнюю модель/);
  assert.match(processingNotice(null,'text'),/недоступны/);
});
