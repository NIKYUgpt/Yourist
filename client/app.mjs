import { Api, userMessage } from './api.mjs';
import { QuestionFlow, codePointSlice } from './identity.mjs';

const $ = id => document.getElementById(id);
const api = new Api();
const flow = new QuestionFlow(api, render);
let accountBusy = false;
let shownDetail = null;
let shownResult = null;
let extraBindings = [];

function setStatus(text) { $('status').textContent = text; }

function clearSensitive() {
  $('delete-form').reset();
  $('delete-panel').open = false;
  flow.dialog = null;
  flow.reset();
  flow.notify();
  $('question').value = '';
  $('file').value = '';
  $('password').value = '';
  $('email').value = '';
  $('answer-text').textContent = '';
  $('sources').replaceChildren();
}

function render() {
  const loggedIn = !!api.tokens;
  $('login-section').hidden = loggedIn;
  $('workspace').hidden = !loggedIn;
  const sending = flow.state === 'sending';
  const waiting = ['identity', 'stale', 'busy'].includes(flow.state);
  $('question-fields').disabled = !flow.dialog || sending || waiting || accountBusy;
  $('date').disabled = sending || accountBusy;
  $('dialog-form').querySelectorAll('button').forEach(button => { button.disabled = sending || accountBusy; });
  $('dialog-info').textContent = flow.dialog
    ? `Дата норм: ${flow.dialog.on_date}. Сеанс до ${new Date(flow.dialog.expires_at).toLocaleString('ru-RU')}.`
    : 'Создайте новый диалог.';
  $('identity-section').hidden = flow.state !== 'identity';
  $('refresh').hidden = !['stale', 'busy'].includes(flow.state);
  $('refresh').textContent = flow.state === 'busy' ? 'Повторить исходный вопрос' : 'Получить новое уточнение';
  $('cancel').hidden = !waiting;
  if (flow.state === 'identity' && flow.detail !== shownDetail) {
    shownDetail = flow.detail;
    extraBindings = [];
    $('masked-preview').textContent = flow.detail.masked_text;
    const container = $('mention-fields');
    container.replaceChildren();
    let number = 0;
    for (const [groupIndex, group] of flow.detail.groups.entries()) {
      for (const mention of group.mentions) {
        number += 1;
        const row = document.createElement('div');
        row.className = 'mention';
        const context = document.createElement('p');
        if (flow.pending.kind === 'text') {
          const source = flow.pending.text;
          context.textContent = `Группа ${groupIndex + 1}: …${codePointSlice(source, Math.max(0, mention.start - 45), mention.start)}【${codePointSlice(source, mention.start, mention.end)}】${codePointSlice(source, mention.end, mention.end + 45)}…`;
        } else {
          context.textContent = `Группа ${groupIndex + 1}, метка ${mention.placeholder}, диапазон ${mention.start}–${mention.end} в распознанном тексте. Сопоставьте метку с текстом выше и исходным файлом.`;
        }
        const label = document.createElement('label');
        label.textContent = `Упоминание ${number}`;
        label.append(participantSelect());
        row.append(context, label);
        container.append(row);
      }
    }
    $('manual-section').hidden = flow.pending.kind !== 'text';
    $('original-preview').value = flow.pending.kind === 'text' ? flow.pending.text : '';
    $('extra-fields').replaceChildren();
    for (const binding of flow.retained) {
      if (flow.detail.groups.some(group => group.mentions.some(mention => binding.start < mention.end && binding.end > mention.start))) continue;
      extraBindings.push({ start: binding.start, end: binding.end });
      const label = document.createElement('label');
      label.textContent = flow.pending.kind === 'text'
        ? `Сохранённое ручное упоминание: «${codePointSlice(flow.pending.text, binding.start, binding.end)}»`
        : `Ранее выбранный диапазон ${binding.start}–${binding.end}`;
      const select = participantSelect();
      select.value = binding.participant;
      label.append(select);
      $('extra-fields').append(label);
    }
    $('identity-title').focus();
  }
  if (!waiting && !sending) {
    shownDetail = null;
    extraBindings = [];
    $('mention-fields').replaceChildren();
    $('extra-fields').replaceChildren();
    $('masked-preview').textContent = '';
    $('original-preview').value = '';
  }
  $('answer-section').hidden = !flow.result;
  if (flow.result) {
    $('answer-text').textContent = flow.result.answer?.text || 'Ответ отсутствует.';
    const citationStatus = {
      passed: 'Ссылки проверены. Правовой вывод требует отдельной проверки.',
      warnings: 'Есть замечания к ссылкам — проверьте источники.',
      failed: 'В ссылках обнаружены ошибки — ответ требует проверки.',
      no_sources: 'Подходящие источники не найдены.',
    };
    $('answer-verdict').textContent = citationStatus[flow.result.answer?.verdict]
      || 'Проверка ссылок не завершена.';
    $('sources').replaceChildren(...(flow.result.answer?.sources || []).map(source => {
      const item = document.createElement('li');
      item.textContent = source.title;
      return item;
    }));
    if (shownResult !== flow.result) { shownResult = flow.result; $('answer-title').focus(); }
  } else {
    shownResult = null;
  }
  setStatus(flow.message);
}

function participantSelect() {
  const select = document.createElement('select');
  select.required = true;
  const blank = document.createElement('option');
  blank.value = '';
  blank.textContent = 'Выберите участника';
  select.append(blank);
  for (const choice of flow.choices) {
    const option = document.createElement('option');
    option.value = choice.value;
    option.textContent = choice.label;
    select.append(option);
  }
  return select;
}

function changeKind() {
  const kind = $('kind').value;
  $('text-label').hidden = kind === 'voice';
  $('manual-start').hidden = kind !== 'text';
  $('question').required = kind === 'text';
  $('file-label').hidden = kind === 'text';
  $('file-help').hidden = kind === 'text';
  $('file').required = kind !== 'text';
  $('file').accept = kind === 'photo' ? 'image/jpeg,image/png' : 'audio/*,.ogg,.m4a,.mp3,.wav,.webm';
  $('file-help').textContent = kind === 'photo'
    ? 'JPEG или PNG, до 15 МБ. Можно добавить вопрос к документу.'
    : 'Голосовой файл до 20 МБ. Распознавание повторяется при подтверждении участников.';
  $('question').minLength = kind === 'text' ? 3 : 0;
  $('file').value = '';
}

$('kind').addEventListener('change', changeKind);
$('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (accountBusy) return;
  accountBusy = true;
  const button = $('login-form').querySelector('button');
  button.disabled = true;
  setStatus('Вход…');
  try {
    await api.login($('email').value, $('password').value);
    clearSensitive();
    render();
    setStatus('Вы вошли. Создайте диалог.');
  } catch (error) {
    setStatus(userMessage(error, 'login'));
  } finally {
    $('password').value = '';
    accountBusy = false;
    button.disabled = false;
    renderWorkspaceControls();
  }
});

function renderWorkspaceControls() {
  $('dialog-form').querySelectorAll('button').forEach(button => { button.disabled = flow.state === 'sending' || accountBusy; });
  $('date').disabled = flow.state === 'sending' || accountBusy;
}

$('resend').addEventListener('click', async () => {
  if (accountBusy || !$('email').reportValidity()) return;
  accountBusy = true;
  $('resend').disabled = true;
  try {
    await api.resend($('email').value.trim());
    setStatus('Если адрес зарегистрирован и ещё не подтверждён, письмо отправлено. Проверьте папку «Спам».');
  } catch (error) {
    setStatus(userMessage(error));
  } finally {
    accountBusy = false;
    $('resend').disabled = false;
  }
});

$('delete-panel').addEventListener('toggle', () => {
  if (!$('delete-panel').open) $('delete-form').reset();
});

$('delete-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (accountBusy || flow.state === 'sending' || !api.tokens) return;
  accountBusy = true;
  $('delete-account').disabled = true;
  render();
  try {
    await api.removeAccount($('delete-password').value);
    clearSensitive();
    setStatus('Аккаунт и история удалены.');
  } catch (error) {
    if (error.status === 401) { api.tokens = null; clearSensitive(); }
    setStatus(userMessage(error, 'delete'));
  } finally {
    $('delete-form').reset();
    $('delete-account').disabled = false;
    accountBusy = false;
    renderWorkspaceControls();
    if (!api.tokens) { $('workspace').hidden = true; $('login-section').hidden = false; }
    else $('question-fields').disabled = !flow.dialog || ['identity', 'stale', 'busy'].includes(flow.state);
  }
});

$('logout').addEventListener('click', async () => {
  if (accountBusy || flow.state === 'sending') return;
  accountBusy = true;
  const operation = api.logout();
  clearSensitive();
  render();
  try { await operation; setStatus('Вы вышли. Данные страницы очищены.'); }
  catch { setStatus('Данные страницы очищены. Подтвердить отзыв сеанса на сервере не удалось.'); }
  finally { accountBusy = false; renderWorkspaceControls(); }
});

$('dialog-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (accountBusy || flow.state === 'sending') return;
  accountBusy = true;
  render();
  setStatus('Создаём диалог…');
  try {
    flow.setDialog(await api.createDialog($('date').value));
    setStatus('Новый диалог готов. Предыдущие привязки очищены.');
  } catch (error) {
    if (error.status === 401) { api.tokens = null; clearSensitive(); render(); }
    setStatus(userMessage(error));
  } finally {
    accountBusy = false;
    $('question-fields').disabled = !flow.dialog || flow.state === 'sending' || ['identity', 'stale', 'busy'].includes(flow.state);
    renderWorkspaceControls();
  }
});

$('question-form').addEventListener('submit', async event => {
  event.preventDefault();
  const kind = $('kind').value;
  const file = $('file').files[0];
  if (kind !== 'text' && (!file || !file.size || file.size > (kind === 'photo' ? 15 : 20) * 1024 * 1024)) {
    setStatus('Выберите непустой файл допустимого размера.');
    return;
  }
  try { await flow.submit({ kind, text: $('question').value, file }); }
  catch (error) { setStatus(error.message); }
});

$('manual-start').addEventListener('click', async () => {
  if (!$('question').reportValidity()) return;
  try { await flow.prepareManual({ text: $('question').value }); }
  catch { flow.cancel(); setStatus('Не удалось подготовить уточнение. Используйте защищённое соединение или localhost.'); }
});

$('identity-form').addEventListener('submit', async event => {
  event.preventDefault();
  const selections = [...$('mention-fields').querySelectorAll('select')].map(select => select.value);
  const extras = extraBindings.map((binding, i) => ({ ...binding, participant: $('extra-fields').querySelectorAll('select')[i].value }));
  try { await flow.confirm(selections, extras); }
  catch (error) { setStatus(error.message); }
});

$('add-mention').addEventListener('click', () => {
  const field = $('original-preview');
  // Browser selection uses UTF-16; server bindings use Python Unicode code points.
  const start = Array.from(field.value.slice(0, field.selectionStart)).length;
  const end = Array.from(field.value.slice(0, field.selectionEnd)).length;
  const known = [...flow.detail.groups.flatMap(group => group.mentions), ...extraBindings];
  if (start >= end || known.some(mention => start < mention.end && end > mention.start)) {
    setStatus('Выделите отдельное имя или местоимение, без пересечения с уже выбранными упоминаниями.');
    return;
  }
  extraBindings.push({ start, end });
  const label = document.createElement('label');
  label.textContent = `Дополнительное упоминание: «${codePointSlice(field.value, start, end)}»`;
  label.append(participantSelect());
  $('extra-fields').append(label);
  setStatus('Упоминание добавлено. Выберите его участника или отмените уточнение, чтобы начать заново.');
});

$('refresh').addEventListener('click', () => { void flow.refresh(); });
$('cancel').addEventListener('click', () => flow.cancel());
// Never keep source text/token data through browser back-forward cache navigation.
window.addEventListener('pagehide', () => { api.tokens = null; clearSensitive(); });
changeKind();
render();
