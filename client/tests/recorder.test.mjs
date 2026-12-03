import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SECONDS, VoiceRecorder, describeMicError, extensionFor, pickMimeType } from '../recorder.mjs';

class FakeRecorder {
  static supported = ['audio/webm;codecs=opus'];
  static isTypeSupported(type) { return FakeRecorder.supported.includes(type); }
  static last = null;
  constructor(stream, options) { this.stream = stream; this.options = options; this.state = 'inactive'; this.mimeType = options?.mimeType || ''; FakeRecorder.last = this; }
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; this.ondataavailable?.({ data: { size: this.bytes ?? 5 } }); this.onstop?.(); }
}
function env({ error, onTrack } = {}) {
  const stopped = [];
  const stream = { getTracks: () => [{ stop: () => stopped.push(1) }] };
  const timers = [];
  const rec = new VoiceRecorder({
    mediaDevices: { getUserMedia: async () => { if (error) throw error; return stream; } },
    MediaRecorderClass: FakeRecorder,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimer: () => {},
    makeBlob: (parts, type) => ({ size: parts.reduce((sum, p) => sum + p.size, 0), type }),
    makeFile: (blob, name, type) => ({ size: blob.size, name, type }),
  });
  return { rec, stopped, timers };
}

test('выбор формата и расширение для файла', () => {
  assert.equal(pickMimeType(FakeRecorder), 'audio/webm;codecs=opus');
  FakeRecorder.supported = [];
  assert.equal(pickMimeType(FakeRecorder), '');
  FakeRecorder.supported = ['audio/webm;codecs=opus'];
  assert.equal(pickMimeType(null), null);
  assert.equal(extensionFor('audio/mp4;codecs=mp4a'), 'm4a');
  assert.equal(extensionFor('audio/ogg'), 'ogg');
});

test('старт, стоп, готовый файл, микрофон освобождён', async () => {
  const { rec, stopped, timers } = env();
  await rec.start();
  assert.equal(rec.state, 'recording');
  assert.equal(timers[0].ms, MAX_SECONDS * 1000);
  rec.stop();
  assert.equal(rec.state, 'ready');
  assert.equal(rec.file.name, 'recording.webm');
  assert.equal(rec.file.type, 'audio/webm');
  assert.equal(stopped.length, 1);
});

test('автоостановка по таймеру', async () => {
  const { rec, timers } = env();
  await rec.start();
  timers[0].fn();
  assert.equal(rec.state, 'ready');
});

test('отказ в доступе даёт понятную ошибку и не оставляет данных', async () => {
  const { rec } = env({ error: Object.assign(new Error('x'), { name: 'NotAllowedError' }) });
  await rec.start();
  assert.equal(rec.state, 'error');
  assert.match(rec.message, /Доступ к микрофону запрещён/);
  assert.equal(rec.file, null);
  assert.match(describeMicError({ name: 'NotFoundError' }), /не найден/);
  const none = new VoiceRecorder({});
  await none.start();
  assert.equal(none.state, 'error');
});

test('пустая запись отклоняется', async () => {
  const { rec } = env();
  await rec.start();
  FakeRecorder.last.bytes = 0;
  rec.stop();
  assert.equal(rec.state, 'error');
  assert.equal(rec.file, null);
});

test('удаление, take и новый старт очищают запись; take отдаёт файл один раз', async () => {
  const { rec } = env();
  await rec.start();
  rec.stop();
  const file = rec.take();
  assert.equal(file.name, 'recording.webm');
  assert.equal(rec.state, 'idle');
  assert.equal(rec.file, null);
  assert.equal(rec.take(), null);
  await rec.start();
  rec.stop();
  rec.discard();
  assert.equal(rec.file, null);
  assert.equal(rec.state, 'idle');
});

test('очистка во время записи останавливает микрофон и не создаёт файл', async () => {
  const { rec, stopped } = env();
  await rec.start();
  rec.discard();
  assert.equal(stopped.length, 1);
  assert.equal(rec.file, null);
  assert.equal(rec.state, 'idle');
});

test('очистка во время запроса доступа закрывает полученный поток', async () => {
  const { rec, stopped } = env();
  const starting = rec.start();
  rec.discard();
  await starting;
  assert.equal(stopped.length, 1);
  assert.equal(rec.state, 'idle');
});
