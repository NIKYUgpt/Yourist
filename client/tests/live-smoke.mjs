// Explicitly enabled smoke against the isolated task API; no API mocks.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

if (process.env.YOURIST_LIVE_SMOKE !== '1') throw new Error('Set YOURIST_LIVE_SMOKE=1 explicitly.');
const base = process.env.YOURIST_CLIENT_URL || 'http://127.0.0.1:18024/client/';
if (new URL(base).hostname !== '127.0.0.1' || new URL(base).port !== '18024') throw new Error('Task API only.');
const { chromium } = await import(pathToFileURL(process.env.YOURIST_PLAYWRIGHT_MODULE).href);
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 960 } });
page.setDefaultTimeout(300000);
const output = resolve('dev/tasks/2026-11-24-real-flow/checks');
await mkdir(output, { recursive: true });
const errors = [], responses = [];
page.on('pageerror', e => errors.push(e.message));
page.on('response', response => {
  if (new URL(response.url()).pathname.startsWith('/api/v1/')) {
    responses.push({ path: new URL(response.url()).pathname, status: response.status() });
  }
});
try {
  await page.goto(base);
  await page.locator('#email').fill('real-flow@example.com');
  await page.locator('#password').fill(process.env.YOURIST_SMOKE_PASSWORD);
  await page.locator('#login-form button').click();
  await page.locator('#workspace').waitFor({ state: 'visible' });
  await page.locator('#date').fill('2026-09-01');
  await page.locator('#dialog-form button').first().click();
  await page.locator('#question').waitFor({ state: 'visible' });
  await page.waitForFunction(() => !document.querySelector('#question-fields').disabled);
  await page.locator('#question').fill(
    'Иванов Иван Иванович спорит с Ивановым Иваном Ивановичем. Как запросить документы о работе?');
  await page.locator('#question-form button').first().click();
  await page.locator('#identity-section').waitFor({ state: 'visible' });
  const selects = page.locator('#mention-fields select');
  assert.equal(await selects.count(), 2);
  const options = await selects.first().locator('option').evaluateAll(nodes => nodes.map(n => n.value).filter(Boolean));
  await selects.nth(0).selectOption(options[0]);
  await selects.nth(1).selectOption(options[1]);
  await page.screenshot({ path: resolve(output, 'live-identity.png'), fullPage: true });
  await page.locator('#identity-form > button').click();
  await page.locator('#answer-section').waitFor({ state: 'visible' });
  const answer = await page.locator('#answer-text').textContent();
  assert.ok(answer.length > 30);
  assert.ok(responses.some(r => r.path.endsWith('/questions') && r.status === 409));
  assert.ok(responses.some(r => r.path.endsWith('/questions') && r.status === 201));
  await page.screenshot({ path: resolve(output, 'live-answer.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: resolve(output, 'live-mobile.png'), fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  assert.deepEqual(errors, []);
  await page.locator('#logout').click();
  await page.locator('#login-section').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#question').inputValue(), '');
  await writeFile(resolve(output, 'live-browser.json'), JSON.stringify({
    status: 'passed', kind: 'real_api_real_models', responses, errors,
    source_storage_entries: 0, mobile_overflow: false, answer_chars: answer.length,
  }, null, 2));
  console.log('Real API browser smoke passed.');
} finally {
  await browser.close();
}
