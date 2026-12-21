import { dialogRow, expired, messageRow, processingNotice } from './dialogs.mjs';
import { Api, userMessage } from './api.mjs';
import { QuestionFlow, codePointSlice } from './identity.mjs';

const $ = id => document.getElementById(id);
const api = new Api();
const flow = new QuestionFlow(api, render);
let accountBusy = false;
let accountView = 'login';
let processing = null;
let listVersion = 0;
let listLimit = 10;
let listBusy = false;
let historyVersion = 0;
let shownDetail = null;
let shownResult = null;
let extraBindings = [];

function setStatus(text) { $('status').textContent = text; }

function clearSensitive() {
  listVersion++;
  historyVersion++;
  listLimit = 10;
  listBusy = false;
  processing = null;
  accountView = 'login';
  $('dialogs').replaceChildren();
  $('list-info').textContent = '';
  $('messages').replaceChildren();
  $('history-section').hidden = true;
  $('more').hidden = true;
  $('register-form').reset();
  $('mail-address').textContent = '';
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
  if (flow.state === 'auth') {
    const message = flow.message;
    clearSensitive();
    setStatus(message);
    return;
  }
  const loggedIn = !!api.tokens;
  for (const view of ['login', 'register', 'mail']) {
    $(view + '-section').hidden = loggedIn || view !== accountView;
  }
  $('workspace').hidden = !loggedIn;
  const sending = flow.state === 'sending';
  const waiting = ['identity', 'stale', 'busy'].includes(flow.state);
  renderWorkspaceControls();
  $('dialog-info').textContent = !flow.dialog ? 'Создайте или выберите диалог.' :
    'Дата норм — ' + flow.dialog.on_date + '. ' + (expired(flow.dialog)
      ? 'Сеанс завершён. История доступна для чтения. Для нового вопроса создайте диалог.'
      : 'Сеанс до ' + new Date(flow.dialog.expires_at).toLocaleString('ru-RU') + '.');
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
    if (shownResult !== flow.result) {
      shownResult = flow.result;
      $('question').value = '';
      $('file').value = '';
      $('sources-title').hidden = !$('sources').childElementCount;
      $('history-section').open = false;
      $('answer-title').focus();
      void updateList();
      if (flow.dialog) void showHistory(flow.dialog.id);
    }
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
  $('processing').textContent = processingNotice(processing, kind);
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

function switchAccount(view) {
  accountView = view;
  $('register-form').reset();
  $('password').value = '';
  $('mail-address').textContent = view === 'mail' ? $('email').value : '';
  render();
  $(view + '-title').focus();
}

$('show-register').onclick = () => {
  if (accountBusy) return;
  switchAccount('register');
  $('register-email').value = $('email').value;
};
document.querySelectorAll('.back-login').forEach(button => {
  button.onclick = () => { if (!accountBusy) switchAccount('login'); };
});

async function accountAction(action, run) {
  if (accountBusy) return;
  accountBusy = true;
  const buttons = document.querySelectorAll('.account button');
  buttons.forEach(button => { button.disabled = true; });
  try {
    await run();
  } catch (error) {
    setStatus(userMessage(error, action));
  } finally {
    accountBusy = false;
    buttons.forEach(button => { button.disabled = false; });
    renderWorkspaceControls();
  }
}

$('register-form').onsubmit = event => {
  event.preventDefault();
  const email = $('register-email').value.trim();
  void accountAction('register', async () => {
    setStatus('Создаём аккаунт…');
    try {
      await api.register(email, $('register-password').value, $('consent').checked);
      $('email').value = email;
      switchAccount('mail');
    } finally {
      $('register-password').value = '';
    }
  });
};

function resend() {
  if (accountView === 'login' && !$('email').reportValidity()) return;
  void accountAction('resend', async () => {
    await api.resend($('email').value.trim());
    setStatus('Если адрес зарегистрирован и ещё не подтверждён, письмо отправлено. Проверьте папку «Спам».');
  });
}
$('resend').onclick = resend;
$('mail-resend').onclick = resend;

$('kind').addEventListener('change', changeKind);
$('login-form').onsubmit = event => {
  event.preventDefault();
  void accountAction('login', async () => {
    setStatus('Вход…');
    try {
      await api.login($('email').value.trim(), $('password').value);
    } finally {
      $('password').value = '';
    }
    clearSensitive();
    $('dialog-title').focus();
    setStatus('Вы вошли. Создайте или выберите диалог.');
    await Promise.all([updateList(), updateProcessing()]);
  });
};

function renderWorkspaceControls() {
  const busy = flow.state === 'sending' || accountBusy;
  const waiting = ['identity', 'stale', 'busy'].includes(flow.state);
  $('question-fields').disabled = !flow.dialog || expired(flow.dialog) || busy || waiting;
  $('date').disabled = busy;
  $('delete-account').disabled = busy;
  $('dialog-form').querySelectorAll('button').forEach(button => { button.disabled = busy; });
  $('dialogs').querySelectorAll('button').forEach(button => {
    button.disabled = busy;
    if (button.dataset.id === flow.dialog?.id && flow.dialog) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  });
  $('more').disabled = $('reload').disabled = busy || listBusy;
  $('identity-form').querySelectorAll('button').forEach(button => { button.disabled = busy; });
  $('refresh').disabled = $('cancel').disabled = busy;
}

function endSession(error) {
  if (error.status !== 401) return false;
  api.tokens = null;
  clearSensitive();
  $('login-title').focus();
  setStatus(userMessage(error));
  return true;
}

async function updateProcessing() {
  const session = api.tokens;
  try {
    const result = await api.processing();
    if (session === api.tokens) {
      processing = ['text', 'photo', 'voice', 'deid'].every(key => typeof result?.[key] === 'boolean')
        ? result : null;
    }
  } catch (error) {
    if (session !== api.tokens || endSession(error)) return;
    processing = null;
  }
  $('processing').textContent = processingNotice(processing, $('kind').value);
}

// Проверяем только режимы. До принятия решения текст и вложения остаются на странице.
async function beforeSend(send) {
  if (!api.tokens || accountBusy || flow.state === 'sending') return;
  const previous = $('processing').textContent;
  accountBusy = true;
  renderWorkspaceControls();
  try {
    await updateProcessing();
    if (!api.tokens) return;
    if (!processing || previous !== $('processing').textContent) {
      setStatus(processing ? 'Режим обработки изменился. Прочитайте предупреждение перед повторной отправкой.'
        : 'Не удалось проверить режим обработки. Вопрос не отправлен. Попробуйте позже.');
      $('processing').focus();
      return;
    }
  } finally {
    accountBusy = false;
    renderWorkspaceControls();
  }
  await send();
}

async function updateList() {
  const version = ++listVersion;
  listBusy = true;
  renderWorkspaceControls();
  try {
    const rows = new Map();
    let offset = 0;
    let total = Infinity;
    while (offset < Math.min(total, listLimit)) {
      const page = await api.listDialogs(offset, Math.min(100, listLimit - offset));
      if (version !== listVersion) return;
      total = page.total;
      if (!page.items.length) break;
      for (const d of page.items) rows.set(d.id, d);
      offset += page.items.length;
    }
    $('dialogs').replaceChildren(...Array.from(rows.values(), d => dialogRow(d, openDialog, removeDialog)));
    $('list-info').textContent = total ? 'Показано ' + rows.size + ' из ' + total : 'У вас пока нет диалогов.';
    $('more').hidden = rows.size >= total;
  } catch (error) {
    if (version !== listVersion || endSession(error)) return;
    $('list-info').textContent = 'Не удалось получить список. Повторите обновление.';
  } finally {
    if (version === listVersion) {
      listBusy = false;
      renderWorkspaceControls();
    }
  }
}

$('reload').onclick = () => { void updateList(); };
$('more').onclick = () => { listLimit += 10; void updateList(); };

async function showHistory(id) {
  const version = ++historyVersion;
  try {
    const items = await api.history(id);
    if (version !== historyVersion || flow.dialog?.id !== id) return;
    $('messages').replaceChildren(...items.map(messageRow));
    $('history-section').hidden = !items.length;
    $('history-title').textContent = 'История диалога (' + items.length + ')';
  } catch (error) {
    if (version !== historyVersion || endSession(error)) return;
    if (error.status === 404) {
      selectDialog(null);
      void updateList();
      setStatus('Диалог больше недоступен.');
    } else {
      setStatus('Историю загрузить не удалось. Откройте диалог повторно.');
    }
  }
}

function selectDialog(dialog) {
  historyVersion++;
  $('history-section').hidden = true;
  $('messages').replaceChildren();
  $('question').value = '';
  $('file').value = '';
  $('answer-text').textContent = '';
  $('sources').replaceChildren();
  flow.setDialog(dialog);
}

async function openDialog(dialog) {
  if (accountBusy || flow.state === 'sending') return;
  accountBusy = true;
  selectDialog(dialog);
  $('history-section').open = true;
  await Promise.all([showHistory(dialog.id), updateProcessing()]);
  accountBusy = false;
  renderWorkspaceControls();
  if (flow.dialog) {
    ($('history-section').hidden ? $('question-title') : $('history-title')).focus();
  }
}

async function removeDialog(dialog) {
  if (accountBusy || flow.state === 'sending' ||
      !window.confirm('Удалить диалог и все его сообщения? Восстановить их будет нельзя.')) return;
  accountBusy = true;
  renderWorkspaceControls();
  try {
    await api.deleteDialog(dialog.id);
    forgetDialog(dialog.id);
    setStatus('Диалог удалён.');
  } catch (error) {
    if (endSession(error)) return;
    if (error.status === 404) {
      forgetDialog(dialog.id);
      setStatus('Диалог уже удалён.');
    } else {
      setStatus(error.status === 409 ? 'Дождитесь завершения ответа и повторите удаление.' : userMessage(error));
    }
  } finally {
    accountBusy = false;
    renderWorkspaceControls();
  }
}

function forgetDialog(id) {
  if (flow.dialog?.id === id) selectDialog(null);
  const row = Array.from($('dialogs').querySelectorAll('.open')).find(button => button.dataset.id === id);
  row?.closest('li').remove();
  $('dialog-title').focus();
  void updateList();
}

$('delete-panel').addEventListener('toggle', () => {
  if (!$('delete-panel').open) $('delete-form').reset();
});

$('delete-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (accountBusy || flow.state === 'sending' || !api.tokens) return;
  accountBusy = true;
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
    accountBusy = false;
    renderWorkspaceControls();
    if (!api.tokens) $('login-title').focus();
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
    selectDialog(await api.createDialog($('date').value));
    await Promise.all([updateList(), updateProcessing()]);
    if (!api.tokens) return;
    $('question-title').focus();
    setStatus('Новый диалог готов.');
  } catch (error) {
    if (!endSession(error)) setStatus(userMessage(error));
  } finally {
    accountBusy = false;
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
  try { await beforeSend(() => flow.submit({ kind, text: $('question').value, file })); }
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
  try { await beforeSend(() => flow.confirm(selections, extras)); }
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

$('refresh').addEventListener('click', () => { void beforeSend(() => flow.refresh()); });
$('cancel').addEventListener('click', () => flow.cancel());
// Never keep source text/token data through browser back-forward cache navigation.
window.addEventListener('pagehide', () => { api.tokens = null; clearSensitive(); });
changeKind();
render();
