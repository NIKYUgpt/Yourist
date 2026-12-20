// Optional UI smoke test. Uses an externally installed Playwright; no runtime dependency.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const moduleName = process.env.YOURIST_PLAYWRIGHT_MODULE;
const { chromium } = await import(moduleName ? pathToFileURL(moduleName).href : 'playwright');
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 960 } });
const base = process.env.YOURIST_CLIENT_URL || 'http://127.0.0.1:18025/';
const output = resolve('dev/tasks/2026-11-24-client-identity/checks');
await mkdir(output, { recursive: true });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const calls = [];
let mode = 'text';
let attempt = 0;
let registered = 0;
let external = false;
let removed = false;
const dialog = { id: 'existing', preview: 'Сохранённый вопрос', on_date: '2025-02-14',
  updated_at: new Date().toISOString(), expires_at: new Date(Date.now() + 3600000).toISOString() };
const challenge = hash => ({ code: 'person_identity_required', text_sha256: hash.repeat(64),
  masked_text: '😀 [ФИО_1] встретил [ФИО_2]', groups: [{
    mentions: [{ start: 2, end: 6, placeholder: '[ФИО_1]' }, { start: 16, end: 20, placeholder: '[ФИО_2]' }],
    candidates: ['[ФИО_7]'],
  }],
});

await page.route('**/api/v1/**', async route => {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  let data, status = 200;
  if (path.endsWith('/register')) {
    registered++;
    assert.equal(request.postDataJSON().pd_consent, true);
    status = 201;
    data = {is_verified:false};
  } else if (path.endsWith('/login')) data = { access_token: 'synthetic-memory-only', refresh_token: 'synthetic-memory-only' };
  else if (path.endsWith('/logout')) { await route.fulfill({ status: 204 }); return; }
  else if (path.endsWith('/processing')) data = { text: external, deid: false, photo: true, voice: true };
  else if (path.endsWith('/dialogs/existing') && request.method() === 'DELETE') {
    removed = true;
    await route.fulfill({ status: 204 });
    return;
  } else if (path.endsWith('/dialogs') && request.method() === 'GET') {
    data = removed ? { items: [], total: 0 } : { items: [dialog], total: 1 };
  } else if (path.endsWith('/dialogs/existing/messages')) {
    data = {items:[{text:'Сохранённый вопрос',answer:{text:'Сохранённый ответ'}}],total:1};
  } else if (request.method() === 'GET') data = { items: [], total: 0 };
  else if (path.endsWith('/dialogs')) data = { id: 'dialog-test', on_date: '2026-11-24', expires_at: new Date(Date.now() + 3600000).toISOString() };
  else if (path.includes('/questions')) {
    attempt += 1;
    calls.push({ path, body: request.postData() });
    if (mode === 'expired') { status = 409; data = { detail: 'Сеанс завершён; начните новый диалог' }; }
    else if (attempt === 1) { status = 409; data = { detail: challenge('a') }; }
    else if (mode === 'media' && attempt === 2) { status = 422; data = { detail: { code: 'invalid_person_resolution', reason: 'text_changed', fresh_identity: challenge('b') } }; }
    else data = { status: 'answered', answer: { text: '<script>window.untrusted=true</script> Проверенный текст', verdict: 'warnings', sources: [{ title: 'ТК РФ, статья 80' }] } };
  } else data = {};
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
});

async function confirmSame() {
  const selects = page.locator('#mention-fields select');
  const actor = await selects.first().locator('option').nth(2).getAttribute('value');
  await selects.nth(0).selectOption(actor);
  await selects.nth(1).selectOption(actor);
  await page.locator('#identity-form > button').click();
  return actor;
}

try {
  await page.goto(base);
  await page.locator('#show-register').press('Enter');
  await page.locator('#register-email').fill('synthetic@example.com');
  await page.locator('#register-password').fill('test-password');
  const consent = page.locator('#consent');
  assert.equal(await consent.isChecked(), false);
  await page.locator('#register-form button').press('Enter');
  assert.equal(registered, 0);
  assert.equal(await consent.evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Space');
  await page.locator('#register-form button').press('Enter');
  await page.locator('#mail-title').waitFor();
  assert.equal(registered, 1);
  assert.equal(await page.locator('#register-password').inputValue(), '');
  await page.locator('#mail-section .back-login').click();
  assert.equal(await page.locator('#email').inputValue(), 'synthetic@example.com');
  await page.locator('#password').fill('test-password');
  await page.locator('#login-form button').click();
  await page.locator('#dialogs .open').click();
  await page.locator('#messages').filter({hasText:'Сохранённый ответ'}).waitFor();
  assert.match(await page.locator('#dialog-info').innerText(), /2025-02-14/);
  page.once('dialog', popup => popup.accept());
  await page.locator('#dialogs .remove').click();
  await page.locator('#dialogs .open').waitFor({state:'detached'});
  assert.equal(removed, true);
  assert.equal(await page.locator('#question').isDisabled(), true);
  await page.locator('#dialog-form button').first().click();
  await page.locator('#question').fill('😀 Иван встретил Иван');
  external = true;
  await page.locator('#question-form button').first().click();
  await page.locator('#processing').filter({hasText:'внешнюю модель'}).waitFor();
  assert.equal(calls.length, 0);
  await page.locator('#question-form button').first().click();
  await page.locator('#identity-section').waitFor({ state: 'visible' });
  assert.match(await page.locator('#mention-fields').innerText(), /【Иван】/);
  assert.equal(await page.locator('#mention-fields select').first().inputValue(), '');
  assert.equal(await page.locator('#question').isDisabled(), true);
  await page.screenshot({ path: resolve(output, 'identity-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.screenshot({ path: resolve(output, 'identity-mobile.png'), fullPage: true });
  await confirmSame();
  await page.locator('#answer-section').waitFor({ state: 'visible' });
  assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[0].body).text, JSON.parse(calls[1].body).text);
  assert.equal(await page.evaluate(() => !!window.untrusted), false);
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);

  // Actual DOM file upload, stale recognition challenge, reset choices, then explicit replay.
  mode = 'media'; attempt = 0;
  await page.locator('#kind').selectOption('photo');
  await page.locator('#question').fill('Исходный вопрос к фото');
  await page.locator('#file').setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from('synthetic bytes') });
  await page.locator('#question-form button').first().click();
  await page.locator('#identity-section').waitFor({ state: 'visible' });
  const oldActor = await confirmSame();
  await page.getByRole('status').filter({ hasText: 'Текст распознавания изменился' }).waitFor();
  assert.equal(await page.locator('#mention-fields select').first().inputValue(), '');
  const nextActor = await page.locator('#mention-fields select').first().locator('option').nth(2).getAttribute('value');
  assert.notEqual(oldActor, nextActor);
  assert.equal(attempt, 2);
  await confirmSame();
  await page.locator('#answer-section').waitFor({ state: 'visible' });
  assert.equal(attempt, 3);
  assert.ok(calls.at(-1).body.includes('Исходный вопрос к фото'));
  assert.ok(calls.at(-1).body.includes('synthetic bytes'));
  assert.ok(calls.at(-1).body.includes('b'.repeat(64)));

  // Manual name/pronoun selection: JS textarea offsets must become Python offsets.
  mode = 'manual'; attempt = 20;
  await page.locator('#kind').selectOption('text');
  await page.locator('#question').fill('😀 Иван сказал, он уйдёт');
  await page.locator('#manual-start').click();
  await page.locator('#identity-section').waitFor({ state: 'visible' });
  for (const [start, end] of [[3, 7], [16, 18]]) {
    await page.locator('#original-preview').evaluate((element, range) => { element.focus(); element.setSelectionRange(...range); }, [start, end]);
    await page.locator('#add-mention').click();
  }
  const extras = page.locator('#extra-fields select');
  const actor = await extras.first().locator('option').nth(1).getAttribute('value');
  await extras.nth(0).selectOption(actor);
  await extras.nth(1).selectOption(actor);
  await page.locator('#identity-form > button').click();
  await page.locator('#answer-section').waitFor({ state: 'visible' });
  assert.deepEqual(JSON.parse(calls.at(-1).body).person_resolution.bindings.map(binding => [binding.start, binding.end]), [[2, 6], [15, 17]]);

  mode = 'expired';
  assert.equal(await page.locator('#question').inputValue(), '');
  await page.locator('#question').fill('Можно ли продолжить диалог?');
  await page.locator('#question-form button').first().click();
  await page.getByRole('status').filter({ hasText: 'Сеанс завершён' }).waitFor();
  assert.equal(await page.locator('#identity-section').isVisible(), false);
  assert.equal(await page.locator('#question').isDisabled(), true);
  await page.locator('#logout').click();
  await page.locator('#login-section').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#question').inputValue(), '');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ status: 'passed', apiRequests: calls.length, checks: ['registration/consent', 'history/delete', 'processing change', 'login/dialog', '409 exact replay', 'mobile390 no overflow', 'textContent prevents HTML execution', 'no persistent storage', 'photo stale422 fresh_identity resets choices', 'manual pronoun Unicode offsets', 'expiry', 'logout clears source'], screenshots: output }));
} finally {
  await browser.close();
}
