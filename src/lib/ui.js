import {TYPES, parseChatGPTUrl} from './url-parser.js';
import {INBOX, folderPaths, descendants, ordered} from './model.js';
import {request, writeCommand} from './client.js';

export const $ = selector => document.querySelector(selector);
export function el(tag, className = '', text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('icon'); svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', chrome.runtime.getURL(`assets/icons/symbols.svg#${name}`)); svg.append(use);
  return svg;
}
export function button(label, onClick, {className = 'secondary', iconName, title} = {}) {
  const node = el('button', className); node.type = 'button';
  if (iconName) node.append(icon(iconName));
  if (label) node.append(el('span', '', label));
  if (title) { node.title = title; node.setAttribute('aria-label', title); }
  node.addEventListener('click', onClick); return node;
}
export const iconButton = (name, title, onClick, className = '') => button('', onClick, {iconName: name, title, className: `icon-button ${className}`});
let statusTimer;
export function status(message, error = false) {
  clearTimeout(statusTimer);
  const node = $('#status'); node.textContent = message;
  node.className = `status visible ${error ? 'error' : 'success'}`;
  if (!error) statusTimer = setTimeout(() => { node.className = 'status'; }, 5000);
}
export async function run(work, control) {
  if (control?.disabled) return false;
  if (control) control.disabled = true;
  try { await work(); return true; }
  catch (error) { status(error.message || '操作未完成，请重新打开扩展后重试。', true); return false; }
  finally { if (control) control.disabled = false; }
}
export function applyTheme(theme) {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
export function field(label, input, hint) {
  const wrap = el('label', 'field'); wrap.append(el('span', '', label), input);
  if (hint) wrap.append(el('span', 'field-hint', hint)); return wrap;
}
export function input(value = '', type = 'text') {
  const node = el('input'); node.type = type; node.value = value; return node;
}
export function select(options, value) {
  const node = el('select');
  for (const [id, label] of options) { const option = el('option', '', label); option.value = id; node.append(option); }
  node.value = value; return node;
}
export function folderOptions(data, {root = false, exclude = null} = {}) {
  const paths = folderPaths(data); const excluded = exclude ? descendants(data, exclude) : new Set();
  return [...(root ? [['', '顶层文件夹']] : []), ...data.folders.filter(f => !excluded.has(f.id)).map(f => [f.id, paths.get(f.id)])];
}
export function dialog(title, content, onSave, {saveLabel = '保存', danger = false, cancelLabel = '取消'} = {}) {
  const node = el('dialog', 'dialog'); const form = el('form');
  const heading = el('div', 'dialog-heading'); const h2 = el('h2', '', title);
  h2.id = `dialog-${crypto.randomUUID()}`; node.setAttribute('aria-labelledby', h2.id);
  let busy = false;
  const close = () => { if (!busy) { node.close(); node.remove(); } };
  heading.append(h2, iconButton('close', '关闭窗口', close));
  const error = el('div', 'dialog-error'); error.setAttribute('role', 'alert');
  const actions = el('div', 'dialog-actions');
  const cancel = button(cancelLabel, close);
  const save = el('button', `primary${danger ? ' danger' : ''}`, saveLabel); save.type = 'submit';
  actions.append(cancel, save); form.append(heading, content, error, actions); node.append(form); document.body.append(node);
  node.addEventListener('cancel', event => { event.preventDefault(); close(); });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (busy) return; busy = true; save.disabled = true; cancel.disabled = true; error.textContent = '';
    try { await onSave(); busy = false; close(); }
    catch (failure) { error.textContent = failure.message || '未能保存，请重试。'; }
    finally { busy = false; save.disabled = false; cancel.disabled = false; }
  });
  node.showModal(); const first = content.querySelector('input,select,textarea,button'); first?.focus();
  return node;
}
export function confirmAction(title, message, work, {label = '确认删除', danger = true} = {}) {
  const content = el('div'); content.append(el('p', '', message));
  return dialog(title, content, work, {saveLabel: label, danger});
}

export function bookmarkEditor(data, initial = {}, {onSaved = () => {}} = {}) {
  const existing = initial.id ? data.bookmarks.find(b => b.id === initial.id) : null;
  if (initial.id && !existing) { status('这条收藏已被删除，请重新选择。', true); return; }
  if (existing) initial = existing;
  const content = el('div'); const title = input(initial.title ?? ''); title.required = true;
  const url = input(initial.url ?? '', 'url'); url.required = true;
  const type = select([['', '请选择类型'], ...Object.entries(TYPES)], initial.type ?? ''); type.required = true;
  const folder = select(folderOptions(data), initial.folderId ?? INBOX);
  const tags = el('textarea'); tags.rows = 2; tags.value = (initial.tags ?? []).join('\n');
  const star = input('', 'checkbox'); star.checked = initial.starred ?? false;
  const starLabel = el('label', 'check-field'); starLabel.append(star, document.createTextNode('设为星标，方便快速访问'));
  content.append(field('收藏名称', title), field('ChatGPT 链接', url), field('页面类型', type, '类型识别仅供参考；项目内对话也可能使用普通对话地址，可手动修改。'), field('所属文件夹', folder), field('标签', tags, '每行一个标签，可在管理页统一整理。'), starLabel);
  url.addEventListener('change', () => {
    try {
      const parsed = parseChatGPTUrl(url.value);
      const duplicate = data.bookmarks.find(b => b.url === parsed.url && b.id !== existing?.id);
      url.setCustomValidity(duplicate ? '这个链接已经收藏，请取消后直接编辑已有记录。' : '');
      if (!existing) type.value = parsed.type ?? '';
    } catch (error) { url.setCustomValidity(error.message); }
  });
  url.addEventListener('input', () => url.setCustomValidity(''));
  return dialog(existing ? '编辑收藏' : '添加收藏', content, async () => {
    await writeCommand({kind: 'bookmark.save', expectedUpdatedAt: existing?.updatedAt, bookmark: {id: existing?.id, title: title.value, url: url.value, type: type.value, folderId: folder.value, tags: tags.value.split(/\r?\n/u).map(t => t.trim()).filter(Boolean), starred: star.checked}});
    status(existing ? '收藏已更新' : '已保存到本地收藏'); onSaved();
  });
}

export function folderEditor(data, initial = {}) {
  if (initial.id) {
    const existing = data.folders.find(f => f.id === initial.id);
    if (!existing) { status('文件夹已被删除，请重新选择。', true); return; }
    initial = existing;
  }
  const content = el('div'); const name = input(initial.name ?? ''); name.required = true;
  const color = input(initial.color ?? '#6b86bd', 'color');
  const parent = select(folderOptions(data, {root: true, exclude: initial.id}), initial.parentId ?? '');
  content.append(field('文件夹名称', name), field('上级文件夹', parent), field('文件夹颜色', color));
  return dialog(initial.id ? '编辑文件夹' : '新建文件夹', content, async () => {
    await writeCommand({kind: 'folder.save', expectedRevision: data.revision, folder: {id: initial.id, name: name.value, parentId: parent.value || null, color: color.value}});
    status('文件夹已保存');
  });
}

export function settingsDialog(data) {
  const content = el('div');
  const theme = select([['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']], data.settings.theme);
  const mode = select([['current-tab', '当前 ChatGPT 标签页'], ['new-tab', '始终新建标签页']], data.settings.openMode);
  content.append(field('外观', theme), field('默认打开方式', mode, '当前页不是 ChatGPT，或无法读取其地址时，会新建标签页。'), button('设置键盘快捷键', () => run(() => request('shortcuts')), {className: 'secondary inline-icon', iconName: 'settings'}), el('p', 'muted', '数据仅保存在本机。卸载扩展或删除 Chrome 用户配置会丢失收藏，请定期导出备份。'));
  dialog('设置', content, async () => {
    await writeCommand({kind: 'settings.patch', patch: {theme: theme.value, openMode: mode.value}}); applyTheme(theme.value); status('设置已保存');
  });
}

export function emptyState(title, message, iconName = 'bookmark') {
  const box = el('div', 'empty'); box.append(icon(iconName), el('strong', '', title), el('p', '', message)); return box;
}

export function bookmarkRow(data, b, onOpen, {meta = true, onEdit, draggable = false} = {}) {
  const paths = folderPaths(data);
  const row = el('div', 'bookmark-row'); row.dataset.bookmarkId = b.id;
  const open = button('', () => onOpen(b), {className: 'bookmark-open', title: `${b.title} · ${TYPES[b.type]} · ${paths.get(b.folderId)}`});
  open.dataset.openId = b.id;
  open.append(icon(b.type === 'project' ? 'project' : b.type === 'gpt' ? 'gpt' : 'chat'));
  const text = el('span', 'bookmark-text'); text.append(el('span', 'bookmark-title truncate', b.title));
  if (meta) text.append(el('span', 'bookmark-meta truncate', `${TYPES[b.type]} · ${paths.get(b.folderId)}`));
  open.append(text);
  const star = iconButton('star', b.starred ? `取消星标：${b.title}` : `添加星标：${b.title}`, () => run(() => writeCommand({kind: 'bookmark.star', id: b.id, starred: !b.starred}), star), `star-button${b.starred ? ' active' : ''}`);
  star.setAttribute('aria-pressed', String(b.starred));
  row.append(open, star);
  if (onEdit) row.append(iconButton('edit', `编辑：${b.title}`, () => onEdit(b)));
  row.draggable = draggable; return row;
}

export function folderTree(data, {onSelect, onBookmark, selectedId = null, manager = false, onDrop} = {}) {
  const tree = el('div', 'folder-tree');
  const grouped = new Map();
  for (const f of ordered(data.folders)) { if (!grouped.has(f.parentId)) grouped.set(f.parentId, []); grouped.get(f.parentId).push(f); }
  const paths = folderPaths(data); const stack = (grouped.get(null) ?? []).slice().reverse().map(f => [f, 0]);
  const counts = new Map(); const bookmarks = new Map();
  for (const b of ordered(data.bookmarks)) { counts.set(b.folderId, (counts.get(b.folderId) ?? 0) + 1); if (!bookmarks.has(b.folderId)) bookmarks.set(b.folderId, []); bookmarks.get(b.folderId).push(b); }
  while (stack.length) {
    const [f, depth] = stack.pop(); const expanded = data.settings.expandedFolders.includes(f.id);
    const row = el('div', `folder-row${selectedId === f.id ? ' selected' : ''}`);
    row.style.paddingLeft = `${Math.min(depth * 14, 98)}px`; row.style.setProperty('--folder-color', f.color); row.dataset.folderId = f.id;
    const toggle = button('', () => run(() => writeCommand({kind: 'folder.expand', id: f.id, expanded: !expanded}), toggle), {className: 'folder-toggle', iconName: 'chevron', title: `${expanded ? '折叠' : '展开'}文件夹：${f.name}`});
    toggle.setAttribute('aria-expanded', String(expanded));
    const name = button('', () => manager ? onSelect?.(f) : toggle.click(), {className: 'folder-name', title: paths.get(f.id)});
    name.append(icon('folder'), el('span', 'truncate', f.name));
    row.append(toggle, name, el('span', 'folder-count', String(counts.get(f.id) ?? 0)));
    if (manager && f.id !== INBOX) { row.draggable = true; row.dataset.dragKind = 'folder'; row.dataset.dragId = f.id; }
    if (onDrop) onDrop(row, f);
    tree.append(row);
    if (expanded) {
      if (!manager && onBookmark) for (const b of bookmarks.get(f.id) ?? []) { const item = onBookmark(b); item.style.marginLeft = `${Math.min((depth + 1) * 14 + 8, 110)}px`; tree.append(item); }
      const children = grouped.get(f.id) ?? [];
      for (let i = children.length - 1; i >= 0; i--) stack.push([children[i], depth + 1]);
    }
  }
  return tree;
}

export function downloadText(text, filename) {
  const blob = new Blob([text], {type: 'application/json'}); const url = URL.createObjectURL(blob);
  const a = el('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const backupName = prefix => `${prefix}-${new Date().toISOString().replace(/[:.]/gu, '-')}.json`;
