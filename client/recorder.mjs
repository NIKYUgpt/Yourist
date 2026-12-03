// Запись голоса в RAM. Зависимости подставляются, чтобы логику можно было проверить без браузера.
// Допустимые на сервере форматы декодирует FFmpeg (OGG/Opus, WebM/Opus, MP4/M4A, MP3, WAV).
export const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
export const MAX_SECONDS = 280; // сервер принимает до 300 с
export const MAX_BYTES = 20 * 1024 * 1024;

export function pickMimeType(MediaRecorderClass) {
  if (!MediaRecorderClass) return null;
  if (typeof MediaRecorderClass.isTypeSupported !== 'function') return '';
  return MIME_CANDIDATES.find(type => MediaRecorderClass.isTypeSupported(type)) ?? '';
}

export function extensionFor(mime) {
  const base = (mime || '').split(';')[0].toLowerCase();
  return { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' }[base] || 'webm';
}

export function describeMicError(error) {
  switch (error?.name) {
    case 'NotAllowedError': case 'SecurityError':
      return 'Доступ к микрофону запрещён. Разрешите его в настройках сайта в браузере или загрузите файл.';
    case 'NotFoundError': case 'OverconstrainedError':
      return 'Микрофон не найден. Подключите его или загрузите файл.';
    case 'NotReadableError': case 'AbortError':
      return 'Микрофон занят другим приложением или недоступен.';
    default:
      return 'Не удалось начать запись. Загрузите аудиофайл.';
  }
}

export class VoiceRecorder {
  constructor({ mediaDevices, MediaRecorderClass, setTimer = setTimeout, clearTimer = clearTimeout, makeBlob = (parts, type) => new Blob(parts, { type }), makeFile = (blob, name, type) => new File([blob], name, { type }), changed = () => {} } = {}) {
    Object.assign(this, { mediaDevices, MediaRecorderClass, setTimer, clearTimer, makeBlob, makeFile, changed });
    this.state = 'idle'; // idle | starting | recording | ready | error
    this.file = null;
    this.message = '';
    this.chunks = [];
    this.stream = null;
    this.recorder = null;
    this.timer = null;
    this.generation = 0;
  }

  get supported() { return !!(this.mediaDevices?.getUserMedia && this.MediaRecorderClass); }

  #set(state, message = '') { this.state = state; this.message = message; this.changed(this); }

  #release() {
    this.clearTimer(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    this.recorder = null;
  }

  async start() {
    if (this.state === 'starting' || this.state === 'recording') return;
    if (!this.supported) {
      this.#set('error', 'Запись с микрофона недоступна в этом браузере или на незащищённом соединении. Загрузите файл.');
      return;
    }
    this.discard(true);
    const generation = ++this.generation;
    this.#set('starting', 'Ожидаем разрешение на доступ к микрофону…');
    let stream;
    try { stream = await this.mediaDevices.getUserMedia({ audio: true }); }
    catch (error) { if (generation === this.generation) this.#set('error', describeMicError(error)); return; }
    if (generation !== this.generation) { stream.getTracks().forEach(track => track.stop()); return; }
    try {
      const mime = pickMimeType(this.MediaRecorderClass);
      const recorder = new this.MediaRecorderClass(stream, mime ? { mimeType: mime } : undefined);
      this.stream = stream;
      this.recorder = recorder;
      this.chunks = [];
      recorder.ondataavailable = event => { if (event.data?.size) this.chunks.push(event.data); };
      recorder.onerror = () => { this.#release(); this.chunks = []; this.#set('error', 'Ошибка записи. Попробуйте ещё раз или загрузите файл.'); };
      recorder.onstop = () => this.#finish(recorder.mimeType || mime || '', generation);
      recorder.start();
      this.timer = this.setTimer(() => this.stop(), MAX_SECONDS * 1000);
      this.#set('recording', 'Идёт запись. Нажмите «Остановить», когда закончите.');
    } catch {
      stream.getTracks().forEach(track => track.stop());
      this.#set('error', 'Не удалось начать запись в этом браузере. Загрузите аудиофайл.');
    }
  }

  stop() {
    if (this.state !== 'recording' || !this.recorder) return;
    this.clearTimer(this.timer);
    this.timer = null;
    try { this.recorder.stop(); } catch { this.#release(); this.#set('error', 'Не удалось завершить запись.'); }
  }

  #finish(mime, generation) {
    if (generation !== this.generation) return;
    this.#release();
    const type = (mime || '').split(';')[0] || 'audio/webm';
    const blob = this.makeBlob(this.chunks, type);
    this.chunks = [];
    if (!blob.size) { this.#set('error', 'Запись пустая. Проверьте микрофон и повторите.'); return; }
    if (blob.size > MAX_BYTES) { this.#set('error', 'Запись длиннее допустимого размера 20 МБ. Запишите короче.'); return; }
    this.file = this.makeFile(blob, `recording.${extensionFor(type)}`, type);
    this.#set('ready', 'Запись готова. Прослушайте или отправьте её, либо удалите и запишите заново.');
  }

  // Полная очистка: останавливает микрофон, отбрасывает данные. silent — без уведомления.
  discard(silent = false) {
    this.generation += 1;
    const recorder = this.recorder;
    if (recorder) { recorder.onstop = null; recorder.ondataavailable = null; try { if (recorder.state !== 'inactive') recorder.stop(); } catch { /* уже остановлен */ } }
    this.#release();
    this.chunks = [];
    this.file = null;
    this.state = 'idle';
    this.message = '';
    if (!silent) this.changed(this);
  }

  // Передаёт файл на отправку; сам рекордер при этом освобождается (данные остаются у запроса).
  take() {
    const file = this.state === 'ready' ? this.file : null;
    this.discard();
    return file;
  }
}
