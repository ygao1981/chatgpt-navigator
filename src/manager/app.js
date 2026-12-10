import {readData, request, subscribe, writeCommand} from '../lib/client.js';
import {descendants, exportBackup, folderPaths, INBOX, ordered, parseBackup, recent, searchBookmarks, starred} from '../lib/model.js';
import {TYPES} from '../lib/url-parser.js';
import {$, applyTheme, backupName, bookmarkEditor, bookmarkRow, button, confirmAction, dialog, downloadText, el, emptyState, field, folderEditor, folderOptions, folderTree, icon, iconButton, input, run, select, settingsDialog, status} from '../lib/ui.js';

let data; let folderId = null; let tag = null; let filter = 'all'; let sequence = 0; let recoveryMode = false;
let dragInProgress = false; let renderAfterDrag = false;
let tableSignature = ''; let renderedRows = new Map();
const selection = new Set();
const filterOptions = [['all', '全部'], ['project', '项目'], ['conversation', '对话'], ['starred', '星标']];
$('#search-icon').append(icon('search')); $('#settings').append(icon('settings')); $('#add-folder').append(icon('plus'));
$('#manage-tags').append(icon('tag')); $('#privacy-icon').append(icon('shield'));
$('#export').prepend(icon('download')); $('#import').prepend(icon('upload')); $('#add-bookmark').prepend(icon('plus'));

async function openBookmark(b, newTab = false) {
  const response = await request('open', {id: b.id, newTab});
  if (response.warning) status(response.warning, true);
}
function visibleBookmarks() {
  let items = searchBookmarks(data, $('#search').value, filter, folderId);
  if (tag) items = items.filter(b => b.tags.includes(tag));
  if (filter === 'starred') items.sort((a, b) => a.starOrder - b.starOrder || a.id.localeCompare(b.id));
  return items;
}
function chooseFolder(next) { folderId = next; selection.clear(); render(); }
function selectTag(next) { tag = tag === next ? null : next; selection.clear(); render(); }

function deleteBookmarks(ids) {
  const snapshot = data;
  confirmAction(ids.length === 1 ? '删除这条收藏？' : `删除 ${ids.length} 条收藏？`, '只删除本扩展中的导航记录，不会删除 ChatGPT 原始对话或项目。可先导出备份。', async () => {
    await writeCommand({kind: 'bookmark.delete', ids, expectedRevision: snapshot.revision});
    ids.forEach(id => selection.delete(id)); status('收藏已删除');
  });
}
function moveBookmarks(ids) {
  const content = el('div'); const target = select(folderOptions(data), folderId ?? INBOX);
  content.append(el('p', '', `将 ${ids.length} 条收藏移入指定文件夹。`), field('目标文件夹', target));
  dialog('移动收藏', content, async () => { await writeCommand({kind: 'bookmark.move', ids, folderId: target.value}); selection.clear(); status('收藏已移动'); });
}
async function reorderBookmark(b, direction) {
  const items = filter === 'starred' ? starred(data) : ordered(data.bookmarks.filter(x => x.folderId === b.folderId));
  const index = items.findIndex(x => x.id === b.id);
  if ((index === 0 && direction === -1) || (index === items.length - 1 && direction === 1)) return status('已经在这一组的边缘');
  const beforeId = direction === -1 ? items[index - 1].id : items[index + 2]?.id;
  await writeCommand(filter === 'starred' ? {kind: 'star.move', id: b.id, beforeId} : {kind: 'bookmark.move', ids: [b.id], folderId: b.folderId, beforeId});
  status('顺序已保存');
}
function bookmarkMenu(b) {
  const content = el('div', 'action-menu'); let menu;
  const close = () => { menu.close(); menu.remove(); };
  const action = (label, name, work, danger = false) => content.append(button(label, () => { close(); work(); }, {className: danger ? 'danger' : '', iconName: name}));
  action('编辑收藏', 'edit', () => bookmarkEditor(data, b));
  action('在新标签页打开', 'external', () => run(() => openBookmark(b, true)));
  action('复制链接', 'copy', () => run(async () => { await navigator.clipboard.writeText(b.url); status('链接已复制'); }));
  action('移动到文件夹', 'folder', () => moveBookmarks([b.id]));
  action(filter === 'starred' ? '星标顺序上移' : '同文件夹内上移', 'up', () => run(() => reorderBookmark(b, -1)));
  action(filter === 'starred' ? '星标顺序下移' : '同文件夹内下移', 'down', () => run(() => reorderBookmark(b, 1)));
  content.append(el('hr')); action('删除收藏', 'trash', () => deleteBookmarks([b.id]), true);
  menu = dialog(b.title, content, async () => {}, {saveLabel: '完成'});
}

function deleteFolder(f) {
  const snapshot = data; const ids = descendants(snapshot, f.id);
  const count = snapshot.bookmarks.filter(b => ids.has(b.folderId)).length;
  const content = el('div');
  const mode = select([['move', '保留收藏，移动到其他文件夹'], ['delete', '同时删除内部导航记录']], 'move');
  const target = select(folderOptions(snapshot, {exclude: f.id}), INBOX);
  const targetField = field('收藏移至', target);
  mode.addEventListener('change', () => { targetField.hidden = mode.value !== 'move'; });
  content.append(el('p', '', `将删除“${f.name}”及其 ${ids.size - 1} 个子文件夹，共涉及 ${count} 条收藏。此操作只影响本扩展的本地记录。`), field('处理方式', mode), targetField);
  dialog('删除文件夹', content, async () => {
    await writeCommand({kind: 'folder.delete', id: f.id, mode: mode.value, targetId: target.value, expectedRevision: snapshot.revision});
    folderId = null; selection.clear(); status('文件夹已删除');
  }, {saveLabel: '确认删除文件夹', danger: true});
}
async function reorderFolder(f, direction) {
  const items = ordered(data.folders.filter(x => x.parentId === f.parentId));
  const index = items.findIndex(x => x.id === f.id);
  if ((index === 0 && direction === -1) || (index === items.length - 1 && direction === 1)) return status('已经在这一组的边缘');
  await writeCommand({kind: 'folder.move', id: f.id, parentId: f.parentId, beforeId: direction === -1 ? items[index - 1].id : items[index + 2]?.id}); status('文件夹顺序已保存');
}

function payload(event) {
  try {
    const parsed = JSON.parse(event.dataTransfer.getData('application/x-chatgpt-navigator'));
    if (!['folder', 'bookmark'].includes(parsed.kind) || typeof parsed.id !== 'string') return null;
    return parsed;
  } catch { return null; }
}
function draggable(node, kind, id) {
  node.draggable = true;
  node.addEventListener('dragstart', event => {
    event.dataTransfer.setData('application/x-chatgpt-navigator', JSON.stringify({kind, id})); event.dataTransfer.effectAllowed = 'move';
  });
}
function dropZone(node, onDrop) {
  node.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('application/x-chatgpt-navigator')) return;
    event.preventDefault(); event.stopPropagation(); node.classList.add('drop-target'); event.dataTransfer.dropEffect = 'move';
  });
  node.addEventListener('dragleave', event => { if (!node.contains(event.relatedTarget)) node.classList.remove('drop-target'); });
  node.addEventListener('drop', event => {
    event.preventDefault(); event.stopPropagation(); node.classList.remove('drop-target'); const item = payload(event);
    if (item) run(() => onDrop(item));
  });
}
function folderDrop(node, f) {
  if (f.id !== INBOX) draggable(node, 'folder', f.id);
  dropZone(node, async item => {
    if (item.kind === 'folder') await writeCommand({kind: 'folder.move', id: item.id, parentId: f.id});
    else await writeCommand({kind: 'bookmark.move', ids: selection.has(item.id) ? [...selection] : [item.id], folderId: f.id});
    status('已移入文件夹');
  });
}

function renderSidebar() {
  const all = $('#all-bookmarks'); all.classList.toggle('selected', !folderId);
  all.replaceChildren(icon('bookmark'), el('span', '', '全部收藏'), el('span', 'count', String(data.bookmarks.length)));
  $('#folder-tree').replaceChildren(folderTree(data, {manager: true, selectedId: folderId, onSelect: f => chooseFolder(f.id), onDrop: folderDrop}));
  const tags = [...new Set(data.bookmarks.flatMap(b => b.tags))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  $('#tag-list').replaceChildren(...tags.map(name => {
    const control = button(name, () => selectTag(name), {className: `tag truncate${tag === name ? ' selected' : ''}`, title: `筛选标签：${name}`});
    control.setAttribute('aria-pressed', String(tag === name)); return control;
  }));
  if (!tags.length) $('#tag-list').append(el('span', 'small muted', '编辑收藏时可以添加标签'));
}

function renderTable(items) {
  const list = $('#list');
  const paths = folderPaths(data);
  const keys = new Map(items.map(b => [b.id, JSON.stringify([b.title, b.url, b.type, b.folderId, paths.get(b.folderId), b.tags, b.starred, selection.has(b.id)])]));
  const signature = JSON.stringify([data.bookmarks.length, [...keys]]);
  if (signature === tableSignature) return;
  tableSignature = signature;
  if (!items.length) { renderedRows.clear(); list.replaceChildren(emptyState(data.bookmarks.length ? '没有符合条件的收藏' : '开始整理你的 ChatGPT 工作', data.bookmarks.length ? '清除搜索或筛选，或者在这个文件夹中添加收藏。' : '点击“添加收藏”粘贴链接，或在 ChatGPT 页面使用工具栏图标收藏。', data.bookmarks.length ? 'search' : 'bookmark')); return; }
  const table = el('table', 'bookmark-table'); const head = el('thead'); const headRow = el('tr');
  const selectCell = el('th', 'checkbox-col'); const selectAll = input('', 'checkbox'); selectAll.setAttribute('aria-label', '选择全部当前结果');
  selectAll.checked = items.length > 0 && items.every(b => selection.has(b.id)); selectAll.indeterminate = items.some(b => selection.has(b.id)) && !selectAll.checked;
  selectAll.addEventListener('change', () => { for (const b of items) { if (selectAll.checked) selection.add(b.id); else selection.delete(b.id); } render(); });
  selectCell.append(selectAll); headRow.append(selectCell);
  for (const [label, cls] of [['收藏名称', 'name-col'], ['星标', 'star-col'], ['类型', 'type-col'], ['所属文件夹', 'folder-col'], ['操作', 'menu-col']]) headRow.append(el('th', cls, label));
  head.append(headRow); const body = el('tbody'); const nextRows = new Map();
  for (const b of items) {
    const previous = renderedRows.get(b.id);
    if (previous?.key === keys.get(b.id)) { body.append(previous.node); nextRows.set(b.id, previous); continue; }
    const row = el('tr', selection.has(b.id) ? 'selected' : ''); row.dataset.bookmarkId = b.id;
    const checkboxCell = el('td', 'checkbox-col'); const check = input('', 'checkbox'); check.checked = selection.has(b.id); check.setAttribute('aria-label', `选择：${b.title}`);
    check.addEventListener('change', () => { if (check.checked) selection.add(b.id); else selection.delete(b.id); render(); }); checkboxCell.append(check);
    const titleCell = el('td');
    const open = button('', () => run(() => openBookmark(b), open), {className: 'table-open', title: `${b.title}\n${b.url}`});
    open.append(icon(b.type === 'project' ? 'project' : b.type === 'gpt' ? 'gpt' : 'chat'));
    const titleWrap = el('span', 'table-title'); titleWrap.append(el('span', 'name truncate', b.title));
    if (b.tags.length) { const tags = el('span', 'row-tags'); for (const t of b.tags) { const label = el('span', 'tag truncate', t); label.title = t; tags.append(label); } titleWrap.append(tags); }
    open.append(titleWrap); titleCell.append(open);
    const starCell = el('td', 'star-col'); const star = iconButton('star', b.starred ? `取消星标：${b.title}` : `添加星标：${b.title}`, () => run(() => writeCommand({kind: 'bookmark.star', id: b.id, starred: !b.starred}), star), `star-button${b.starred ? ' active' : ''}`); star.setAttribute('aria-pressed', String(b.starred)); starCell.append(star);
    const typeCell = el('td', 'type-col'); typeCell.append(el('span', 'row-type', TYPES[b.type]));
    const folderCell = el('td', 'folder-col'); const folder = el('span', 'row-folder', paths.get(b.folderId)); folder.title = paths.get(b.folderId); folderCell.append(folder);
    const menuCell = el('td', 'menu-col'); menuCell.append(iconButton('more', `操作：${b.title}`, () => bookmarkMenu(b)));
    row.append(checkboxCell, titleCell, starCell, typeCell, folderCell, menuCell);
    draggable(row, 'bookmark', b.id);
    dropZone(row, async item => {
      if (item.kind !== 'bookmark' || item.id === b.id) return;
      if (selection.has(item.id) && selection.has(b.id)) return;
      await writeCommand(filter === 'starred' ? {kind: 'star.move', id: item.id, beforeId: b.id} : {kind: 'bookmark.move', ids: selection.has(item.id) ? [...selection] : [item.id], folderId: b.folderId, beforeId: b.id}); status('顺序已保存');
    });
    body.append(row);
    nextRows.set(b.id, {key: keys.get(b.id), node: row});
  }
  renderedRows = nextRows;
  table.append(head, body); list.replaceChildren(table);
}

function render() {
  if (!data) return;
  if (dragInProgress) { renderAfterDrag = true; return; }
  applyTheme(data.settings.theme);
  if (folderId && !data.folders.some(f => f.id === folderId)) folderId = null;
  for (const id of selection) if (!data.bookmarks.some(b => b.id === id)) selection.delete(id);
  renderSidebar();
  const f = data.folders.find(x => x.id === folderId); const paths = folderPaths(data); const items = visibleBookmarks();
  $('#breadcrumb').textContent = f ? `我的文件夹 / ${paths.get(f.id)}` : '我的收藏';
  $('#collection-title').textContent = f?.name ?? '全部收藏';
  $('#collection-count').textContent = `${items.length} 条收藏${f ? ' · 包含子文件夹' : ''}`;
  $('#total-count').textContent = `本地共 ${data.bookmarks.length} 条收藏 · ${data.folders.length} 个文件夹`;
  $('#folder-actions').replaceChildren();
  if (f) {
    $('#folder-actions').append(button('新建子文件夹', () => folderEditor(data, {parentId: f.id}), {className: 'text-button', iconName: 'plus'}));
    if (f.id !== INBOX) $('#folder-actions').append(iconButton('edit', '编辑或移动文件夹', () => folderEditor(data, f)), iconButton('up', '文件夹上移', () => run(() => reorderFolder(f, -1))), iconButton('down', '文件夹下移', () => run(() => reorderFolder(f, 1))), iconButton('trash', '删除文件夹', () => deleteFolder(f)));
  }
  $('#filters').replaceChildren(...filterOptions.map(([value, label]) => { const control = button(label, () => { filter = value; selection.clear(); render(); }, {className: 'filter-tab'}); control.setAttribute('aria-pressed', String(value === filter)); return control; }));
  $('#selection-bar').hidden = !selection.size; $('#selection-count').textContent = `已选择 ${selection.size} 条`;
  $('#active-tag').hidden = !tag;
  $('#active-tag').replaceChildren(); if (tag) $('#active-tag').append(el('span', '', `标签：${tag}`), button('清除筛选', () => { tag = null; selection.clear(); render(); }, {className: 'text-button'}));
  renderTable(items);
}
async function refresh() {
  const current = ++sequence;
  try {
    const next = await readData(); if (current !== sequence) return;
    data = next; document.documentElement.dataset.revision = String(next.revision); $('#recovery').hidden = true; render();
  } catch (error) {
    if (current !== sequence) return;
    status(error.message, true); $('#recovery').hidden = error.code !== 'corrupt';
    data = null; $('#list').replaceChildren(emptyState('暂时无法读取收藏', '请保留已有数据，导出原始数据后从有效备份恢复。'));
  }
}

function tagManager() {
  const content = el('div'); const names = [...new Set(data.bookmarks.flatMap(b => b.tags))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  if (!names.length) content.append(el('p', 'muted', '还没有标签。编辑收藏时可以添加标签。'));
  let node;
  for (const name of names) {
    const row = el('div', 'tag-manage-row'); const rename = input(name); rename.setAttribute('aria-label', `标签名称：${name}`);
    const save = iconButton('check', `重命名标签：${name}`, () => run(async () => {
      await writeCommand({kind: 'tag.rename', from: name, to: rename.value}); node.close(); node.remove(); status('标签已更新');
    }, save));
    const remove = iconButton('trash', `删除标签：${name}`, () => {
      node.close(); node.remove(); const snapshot = data;
      confirmAction('删除标签？', `将从全部收藏中移除“${name}”标签，收藏本身会保留。`, async () => { await writeCommand({kind: 'tag.delete', tag: name, expectedRevision: snapshot.revision}); if (tag === name) tag = null; status('标签已移除'); });
    });
    row.append(rename, save, remove); content.append(row);
  }
  node = dialog('管理标签', content, async () => {}, {saveLabel: '完成'});
}

async function exportData() { downloadText(exportBackup(await readData()), backupName('ChatGPT-Navigator-backup')); status('备份已交给浏览器下载，请确认下载完成。'); }
async function importFile(file) {
  const imported = parseBackup(await file.text());
  if (recoveryMode) {
    const content = el('div');
    content.append(el('p', '', `将用 ${imported.bookmarks.length} 条收藏替换损坏的数据。本机将保留损坏原件。`), el('p', 'backup-note', '请先导出原始数据。若本地空间不足，恢复会失败并保留当前数据。'));
    const backup = input('', 'checkbox'); const check = el('label', 'check-field'); check.append(backup, document.createTextNode('我已导出原始数据，确认恢复')); content.append(check);
    dialog('确认从备份恢复', content, async () => {
      if (!backup.checked) throw new Error('请先导出原始数据并勾选确认。');
      await request('recover', {data: imported}); status('收藏已恢复，损坏原件仍保留在本机'); await refresh();
    }, {saveLabel: '恢复收藏'}); return;
  }
  const snapshot = await readData(); const urls = new Set(snapshot.bookmarks.map(b => b.url));
  const duplicateCount = imported.bookmarks.filter(b => urls.has(b.url)).length;
  const content = el('div');
  content.append(el('p', '', `备份包含 ${imported.bookmarks.length} 条收藏、${imported.folders.length} 个文件夹；其中 ${duplicateCount} 条链接已存在。`));
  const mode = select([['merge', '合并导入（保留现有名称和分类）'], ['replace', '覆盖导入（替换全部本地数据）']], 'merge');
  content.append(field('导入方式', mode));
  const replaceNote = el('div'); replaceNote.hidden = true;
  const download = button('先导出现有数据', () => run(async () => {
    // Export the exact snapshot reviewed in this dialog; revision checking guards changes.
    downloadText(exportBackup(snapshot), backupName('ChatGPT-Navigator-before-import')); status('备份已交给浏览器下载，请确认下载完成。');
  }), {className: 'secondary inline-icon', iconName: 'download'});
  const confirm = input('', 'checkbox'); const confirmLabel = el('label', 'check-field'); confirmLabel.append(confirm, document.createTextNode('我确认替换全部现有收藏、文件夹和设置'));
  replaceNote.append(el('p', 'backup-note', '覆盖后，当前数据将被替换。请先备份需要保留的内容。'), download, confirmLabel); content.append(replaceNote);
  mode.addEventListener('change', () => { replaceNote.hidden = mode.value !== 'replace'; });
  dialog('导入备份', content, async () => {
    if (mode.value === 'replace' && !confirm.checked) throw new Error('覆盖导入需要勾选确认。');
    const response = await writeCommand({kind: 'import', mode: mode.value, data: imported, expectedRevision: snapshot.revision});
    selection.clear(); folderId = null; tag = null;
    status(`导入完成：${response.result.added} 条收藏，跳过 ${response.result.skipped} 条重复链接。`);
    await refresh();
  }, {saveLabel: '确认导入'});
}

$('#all-bookmarks').addEventListener('click', () => { if (data) chooseFolder(null); });
dropZone($('#all-bookmarks'), async item => {
  if (!data) return;
  if (item.kind !== 'folder') return status('请把收藏拖到具体文件夹。', true);
  await writeCommand({kind: 'folder.move', id: item.id, parentId: null}); status('文件夹已移到顶层');
});
$('#add-bookmark').addEventListener('click', () => { if (data) bookmarkEditor(data, {folderId: folderId ?? INBOX}); });
$('#add-folder').addEventListener('click', () => { if (data) folderEditor(data, {parentId: folderId}); });
$('#settings').addEventListener('click', () => { if (data) settingsDialog(data); });
$('#manage-tags').addEventListener('click', () => { if (data) tagManager(); });
$('#search').addEventListener('input', () => { selection.clear(); render(); });
$('#batch-move').addEventListener('click', () => { if (data && selection.size) moveBookmarks([...selection]); });
$('#batch-delete').addEventListener('click', () => { if (data && selection.size) deleteBookmarks([...selection]); });
$('#clear-selection').addEventListener('click', () => { selection.clear(); render(); });
$('#export').addEventListener('click', () => run(exportData, $('#export')));
$('#import').addEventListener('click', () => { if (data) { recoveryMode = false; $('#import-file').click(); } });
$('#recover').addEventListener('click', () => { recoveryMode = true; $('#import-file').click(); });
$('#export-raw').addEventListener('click', () => run(async () => { downloadText(JSON.stringify(await request('raw'), null, 2), backupName('ChatGPT-Navigator-raw')); status('原始数据已交给浏览器下载，请确认下载完成。'); }, $('#export-raw')));
$('#import-file').addEventListener('change', event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) run(() => importFile(file)); });
$('#recent').addEventListener('click', () => {
  if (!data) return;
  const content = el('div'); const items = recent(data); let node;
  if (!items.length) content.append(emptyState('还没有最近访问', '通过扩展打开的收藏会显示在这里。', 'clock'));
  else {
    content.append(...items.map(b => bookmarkRow(data, b, item => run(() => openBookmark(item)))));
    content.append(button('清空最近访问', () => run(async () => { await writeCommand({kind: 'recent.clear'}); node.close(); node.remove(); status('最近访问已清空'); }), {className: 'text-button'}));
  }
  node = dialog('最近访问', content, async () => {}, {saveLabel: '完成'});
});
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]')) return;
  if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) { event.preventDefault(); $('#search').focus(); }
  if (event.key === 'Escape' && $('#search').value) { $('#search').value = ''; selection.clear(); render(); }
});
document.addEventListener('dragstart', () => { dragInProgress = true; });
document.addEventListener('dragend', () => {
  dragInProgress = false;
  if (renderAfterDrag) { renderAfterDrag = false; render(); }
});
subscribe(refresh);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (data) applyTheme(data.settings.theme); });
refresh();
