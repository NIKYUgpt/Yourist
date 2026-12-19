import assert from 'node:assert/strict';
import test from 'node:test';
import { Api, userMessage } from '../api.mjs';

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

test('resend and delete use separate credentials and retain session after an error', async () => {
  const calls = [];
  const api = new Api(async (url, opts) => {
    calls.push([url, opts.method, opts.headers.Authorization, JSON.parse(opts.body)]);
    if (calls.length === 1) return Response.json({}, {status: 202});
    if (calls.length === 2) return Response.json({}, {status: 403});
    return new Response(null, {status: 204});
  });
  api.tokens = {access_token: 'mine'};
  await api.resend('demo@example.org');
  await assert.rejects(api.removeAccount('wrong'), {status: 403});
  assert.ok(api.tokens);
  await api.removeAccount('right');
  assert.equal(api.tokens, null);
  assert.deepEqual(calls, [
    ['/api/v1/auth/resend-verification', 'POST', undefined, {email: 'demo@example.org'}],
    ['/api/v1/users/me', 'DELETE', 'Bearer mine', {password: 'wrong'}],
    ['/api/v1/users/me', 'DELETE', 'Bearer mine', {password: 'right'}],
  ]);
});

test('safe errors including Retry-After and non-JSON upstream responses', async () => {
  for (const [status, pattern] of [[401,/Войдите/],[403,/пароль/],[409,/администратор/],
      [429,/17 с/],[503,/недоступен/]]) {
    const api = new Api(async () => new Response('private', {status, headers: {'Retry-After':'17'}}));
    await assert.rejects(api.removeAccount('private'), error => {
      const message = userMessage(error, 'delete');
      assert.match(message, pattern);
      return !message.includes('private');
    });
  }
});
