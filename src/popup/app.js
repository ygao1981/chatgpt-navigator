import {readData, request, subscribe, writeCommand} from '../lib/client.js';
import {parseChatGPTUrl} from '../lib/url-parser.js';
import {recent, searchBookmarks, starred} from '../lib/model.js';
import {$, applyTheme, bookmarkEditor, bookmarkRow, button, el, emptyState, folderTree, icon, run, settingsDialog, status} from '../lib/ui.js';

let data; let page = null; let readSequence = 0;
const filters = [['all', '全部'], ['project', '项目'], ['conversation', '对话'], ['starred', '星标']];
$('#search-icon').append(icon('search')); $('#save-icon').append(icon('bookmark')); $('#manual-add').append(icon('plus'));
$('#settings').append(icon('settings')); $('#local-label').append(icon('shield'), document.createTextNode('本地存储'));
$('#manage').append(icon('settings'), document.createTextNode('管理收藏'));

async function openBookmark(b, newTab = false) {
  const response = await request('open', {id: b.id, newTab});
  if (response.warning) status(response.warning, true); else window.close();
}
const renderBookmark = b => bookmarkRow(data, b, item => run(() => openBookmark(item)), {onEdit: item => bookmarkEditor(data, item)});

function section(id, title, iconName, count, content, extra) {
  const node = el('section', 'nav-section'); const heading = el('div', 'section-heading');
  const collapsed = data.settings.collapsedSections.includes(id);
  const toggle = button('', () => run(() => writeCommand({kind: 'section.collapse', section: id, collapsed: !collapsed}), toggle), {className: 'section-toggle'});
  const glyph = icon(iconName); if (id === 'stars') glyph.classList.add('star');
  toggle.append(glyph, el('span', '', title)); toggle.setAttribute('aria-expanded', String(!collapsed));
  heading.append(toggle, extra ?? el('span', 'count', String(count))); node.append(heading);
  if (!collapsed) node.append(content); return node;
}
function changeFilter(filter) { return run(() => writeCommand({kind: 'settings.patch', patch: {lastFilter: filter}})); }
function render() {
  if (!data) return;
  applyTheme(data.settings.theme);
  $('#theme').replaceChildren(icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'));
  $('#filters').replaceChildren(...filters.map(([value, label]) => {
    const tab = button(label, () => changeFilter(value), {className: 'filter-tab'}); tab.setAttribute('aria-pressed', String(data.settings.lastFilter === value)); return tab;
  }));
  const nav = $('#navigation'); const query = $('#search').value;
  if (query.trim() || data.settings.lastFilter !== 'all') {
    const results = searchBookmarks(data, query, data.settings.lastFilter);
    nav.replaceChildren(el('div', 'section-heading', `${results.length} 条收藏`), ...results.map(renderBookmark));
    if (!results.length) nav.append(emptyState('没有找到收藏', '换个关键词，或切换到“全部”试试。', 'search'));
  } else if (!data.bookmarks.length) {
    nav.replaceChildren(emptyState('把常用项目放在手边', '打开 ChatGPT 项目或对话，点击上方收藏。也可以手动添加链接。'));
    nav.append(folderTree(data));
  } else {
    const stars = starred(data); const starContent = el('div');
    if (stars.length) starContent.append(...stars.slice(0, 5).map(renderBookmark));
    else starContent.append(el('p', 'muted small', '点击收藏右侧的星标，将常用项目放在这里。'));
    if (stars.length > 5) starContent.append(button(`查看全部 ${stars.length} 条星标`, () => changeFilter('starred'), {className: 'view-all'}));
    const recents = recent(data); const recentContent = el('div');
    if (recents.length) recentContent.append(...recents.map(renderBookmark));
    else recentContent.append(el('p', 'muted small', '通过本扩展打开的收藏会显示在这里。'));
    nav.replaceChildren(section('stars', '星标收藏', 'star', stars.length, starContent), section('folders', '我的文件夹', 'folder', `${data.bookmarks.length} 项收藏`, folderTree(data, {onBookmark: renderBookmark})), section('recent', '最近访问', 'clock', recents.length, recentContent, recents.length ? button('清空', () => run(() => writeCommand({kind: 'recent.clear'})), {className: 'text-button'}) : null));
  }
  const existing = page && data.bookmarks.find(b => b.url === page.url);
  $('#save-label').textContent = existing ? '已收藏 · 点击编辑' : page ? '收藏当前页面' : '当前页面无法收藏';
}
async function refresh() {
  const sequence = ++readSequence;
  try { const next = await readData(); if (sequence !== readSequence) return; data = next; render(); }
  catch (error) { status(error.message, true); $('#navigation').replaceChildren(emptyState('暂时无法读取收藏', '请打开“管理收藏”导出原始数据或从备份恢复。')); }
}
$('#search').addEventListener('input', render);
$('#save-current').addEventListener('click', () => {
  if (!data) return status('数据尚未载入，请稍后重试。', true);
  if (!page) return status('当前页面无法收藏。请打开 ChatGPT 页面，或点击旁边的“＋”手动添加。', true);
  bookmarkEditor(data, data.bookmarks.find(b => b.url === page.url) ?? page);
});
$('#manual-add').addEventListener('click', () => { if (data) bookmarkEditor(data); });
$('#settings').addEventListener('click', () => { if (data) settingsDialog(data); });
$('#theme').addEventListener('click', () => { if (data) run(() => writeCommand({kind: 'settings.patch', patch: {theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'}}), $('#theme')); });
$('#manage').addEventListener('click', () => run(async () => { await request('manager'); window.close(); }, $('#manage')));
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]')) return;
  if (event.key === 'Escape') { if ($('#search').value) { $('#search').value = ''; render(); $('#search').focus(); } else window.close(); return; }
  if (event.key === '/' && document.activeElement !== $('#search')) { event.preventDefault(); $('#search').focus(); return; }
  const targets = [...document.querySelectorAll('#navigation [data-open-id]')];
  if (['ArrowDown', 'ArrowUp'].includes(event.key) && (document.activeElement === $('#search') || targets.includes(document.activeElement))) {
    if (!targets.length) return; event.preventDefault(); const i = targets.indexOf(document.activeElement);
    const index = event.key === 'ArrowDown' ? (i + 1) % targets.length : (i <= 0 ? targets.length - 1 : i - 1);
    targets[index].focus();
  } else if (event.key === 'Enter' && document.activeElement === $('#search') && targets.length) { event.preventDefault(); targets[0].click(); }
});
subscribe(refresh);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (data) applyTheme(data.settings.theme); });
async function initialize() {
  try {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    if (tab?.url) { const parsed = parseChatGPTUrl(tab.url); page = {...parsed, title: tab.title?.trim() || '未命名收藏'}; }
  } catch { page = null; }
  if (!page) { $('#current-hint').hidden = false; $('#current-hint').textContent = '打开 ChatGPT 后收藏，或点击 ＋ 手动添加链接。'; }
  await refresh(); $('#search').focus();
}
initialize();
