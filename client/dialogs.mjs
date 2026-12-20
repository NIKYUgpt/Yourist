export function expired(dialog, now = Date.now()) {
  return Date.parse(dialog.expires_at) <= now;
}

export function processingNotice(mode, kind) {
  if (!mode || ['text', 'deid', kind].some(key => typeof mode[key] !== 'boolean')) {
    return 'Настройки недоступны. Текст и исходные файлы могут попасть во внешние модели. Проверьте режим перед отправкой.';
  }
  const lines = [];
  if (kind === 'voice' && mode.voice) lines.push('Внешняя модель получит исходную запись голоса до обезличивания.');
  if (kind === 'photo' && mode.photo) lines.push('Внешняя модель получит исходное фото до обезличивания.');
  if (mode.deid) lines.push('Для поиска персональных данных внешняя модель получит текст после первичной замены. В нём могут остаться имена и реквизиты.');
  if (mode.text) lines.push('Для работы с вопросом сервис может отправить текст после замены данных метками во внешнюю модель.');
  return lines.join(' ') || 'Для этого способа ввода в настройках выбраны локальные модели.';
}

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

export function dialogRow(dialog, onOpen, onDelete) {
  const row = document.createElement('li');
  const label = dialog.preview || 'Новый диалог';
  const date = new Date(dialog.updated_at).toLocaleString('ru-RU');
  const open = element('button', label);
  open.className = 'open';
  open.dataset.id = dialog.id;
  open.append(element('small', date + (expired(dialog) ? ' · Только чтение' : '')));
  open.onclick = () => onOpen(dialog);
  const remove = element('button', 'Удалить');
  remove.className = 'secondary remove';
  remove.setAttribute('aria-label', 'Удалить диалог «' + label + '» от ' + date);
  remove.onclick = () => onDelete(dialog);
  row.append(open, remove);
  return row;
}

export function messageRow(item) {
  const row = document.createElement('li');
  row.append(element('strong', 'Вопрос'), element('p', item.text),
    element('strong', 'Ответ'), element('p', item.answer?.text || 'Ответ не получен.'));
  if (item.answer?.sources?.length) {
    const sources = document.createElement('ul');
    for (const source of item.answer.sources) sources.append(element('li', source.title));
    row.append(sources);
  }
  return row;
}
