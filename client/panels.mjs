import { AccountFlow } from './account.mjs';
import { HistoryModel, PLACEHOLDER_NOTE } from './history.mjs';
import { VoiceRecorder } from './recorder.mjs';

const SOURCES = { text: 'Текст', voice: 'Голос', photo: 'Фото' };

// Привязка новых панелей к DOM. Вся логика — в account/history/recorder.
export function initPanels({ $, api, flow }) {
  const account = new AccountFlow(api);
  const say = text => { $('register-status').textContent = text; };
  const run = async (button, action) => {
    button.disabled = true;
    const result = await action();
    button.disabled = false;
    say(result.message);
    return result;
  };

  $('register-form').addEventListener('submit', async event => {
    event.preventDefault();
    const result = await run(event.submitter || $('register-form').querySelector('button'), () => account.register({
      email: $('reg-email').value, password: $('reg-password').value,
      password2: $('reg-password2').value, consent: $('reg-consent').checked,
    }));
    $('reg-password').value = '';
    $('reg-password2').value = '';
    if (result.ok) { $('reg-consent').checked = false; $('verify-token').focus(); }
  });
  $('verify-form').addEventListener('submit', async event => {
    event.preventDefault();
    const result = await run(event.submitter || $('verify-form').querySelector('button'), () => account.verify($('verify-token').value));
    $('verify-token').value = '';
    if (result.ok) $('email').focus();
  });
  $('resend').addEventListener('click', () => run($('resend'), () => account.resend($('reg-email').value)));

  // История
  $('history-note').textContent = PLACEHOLDER_NOTE;
  const history = new HistoryModel(api, renderHistory);
  const pendingDelete = { id: null };
  function button(text, onClick, secondary = true) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    if (secondary) b.className = 'secondary';
    b.addEventListener('click', onClick);
    return b;
  }
  function renderHistory() {
    $('history-status').textContent = history.message;
    $('history-load').disabled = history.loading;
    $('dialog-list').replaceChildren(...history.dialogs.map(dialog => {
      const item = document.createElement('li');
      const title = document.createElement('p');
      title.textContent = `Диалог от ${new Date(dialog.created_at).toLocaleString('ru-RU')}, дата норм: ${dialog.on_date}`;
      item.append(title, button('Открыть сообщения', () => history.open(dialog.id)));
      if (pendingDelete.id === dialog.id) {
        item.append(button('Подтвердить удаление', () => { pendingDelete.id = null; void removeDialog(dialog.id); }, false),
          button('Отмена', () => { pendingDelete.id = null; renderHistory(); }));
      } else {
        item.append(button('Удалить диалог', () => { pendingDelete.id = dialog.id; renderHistory(); }));
      }
      item.querySelectorAll('button').forEach(b => { b.disabled = history.loading; });
      return item;
    }));
    $('history-more').hidden = history.dialogs.length >= history.total;
    $('history-more').disabled = history.loading;
    $('history-view').hidden = !history.openId;
    $('messages-more').hidden = history.messages.length >= history.messagesTotal;
    $('message-list').replaceChildren(...history.messages.map(q => {
      const item = document.createElement('li');
      const ask = document.createElement('p');
      ask.textContent = `Вопрос (${SOURCES[q.source] || q.source}, ${new Date(q.created_at).toLocaleString('ru-RU')}):`;
      const text = document.createElement('pre');
      text.textContent = q.text;
      const answer = document.createElement('pre');
      answer.textContent = q.answer?.text ? `Ответ: ${q.answer.text}` : 'Ответа нет.';
      item.append(ask, text, answer);
      return item;
    }));
  }
  async function removeDialog(id) {
    const removed = await history.remove(id);
    if (removed && flow.dialog?.id === id) {
      flow.dialog = null;
      flow.reset();
      flow.notify();
    }
  }
  $('history-load').addEventListener('click', async () => { await history.load(); });
  $('history-more').addEventListener('click', () => history.load(true));
  $('messages-more').addEventListener('click', () => history.open(history.openId, true));
  const origOpen = history.open.bind(history);
  history.open = async (...args) => { const ok = await origOpen(...args); if (ok) $('history-view-title').focus(); return ok; };

  // Запись голоса
  let audioUrl = null;
  const recorder = new VoiceRecorder({
    mediaDevices: navigator.mediaDevices, MediaRecorderClass: globalThis.MediaRecorder, changed: renderRecorder,
    setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: id => clearTimeout(id),
  });
  function renderRecorder() {
    const { state } = recorder;
    $('rec-start').hidden = state === 'recording' || state === 'ready';
    $('rec-start').disabled = state === 'starting';
    $('rec-stop').hidden = state !== 'recording';
    $('rec-delete').hidden = state !== 'ready';
    $('rec-status').textContent = recorder.message;
    if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; }
    const audio = $('rec-audio');
    if (state === 'ready') { audioUrl = URL.createObjectURL(recorder.file); audio.src = audioUrl; audio.hidden = false; }
    else { audio.removeAttribute('src'); audio.hidden = true; }
    $('file').required = $('kind').value !== 'text' && state !== 'ready';
  }
  $('rec-start').addEventListener('click', () => { void recorder.start(); });
  $('rec-stop').addEventListener('click', () => recorder.stop());
  $('rec-delete').addEventListener('click', () => { recorder.discard(); $('rec-start').focus(); });
  renderRecorder();

  return {
    recorder, history,
    // Очистка при выходе / новом диалоге / сбросе страницы.
    clearVoice() { recorder.discard(); },
    clearAll() {
      recorder.discard(); history.clear(); pendingDelete.id = null; renderHistory();
      $('reg-email').value = ''; $('reg-password').value = ''; $('reg-password2').value = '';
      $('verify-token').value = ''; say('');
    },
    setKind(kind) {
      $('record-box').hidden = kind !== 'voice' || !recorder.supported;
      if (kind !== 'voice') recorder.discard();
      renderRecorder();
    },
    takeVoice() { return recorder.take(); },
    hasVoice() { return recorder.state === 'ready'; },
    setLoggedIn(value) {
      $('register-section').hidden = value;
    },
  };
}
