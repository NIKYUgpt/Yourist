import assert from 'node:assert/strict';
import test from 'node:test';
import { Api } from '../api.mjs';

test('verification passes the token only in the POST body', async () => {
  const api = new Api(async (url, opts) => {
    assert.equal(url, '/api/v1/auth/verify-email');
    assert.equal(opts.method, 'POST');
    assert.equal(opts.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(opts.body), {token: 'example'});
    return Response.json({is_verified: true});
  });
  api.tokens = {access_token: 'other'};
  assert.equal((await api.verifyEmail('example')).is_verified, true);
});
