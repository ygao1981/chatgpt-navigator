import {NavigatorError, parseChatGPTUrl, TYPES} from './url-parser.js';

export const SCHEMA_VERSION = 1;
export const INBOX = 'inbox';
export const STATE_KEY = 'navigatorState';
const filters = ['all', 'project', 'conversation', 'starred'];
const own = (o, k) => Object.hasOwn(o, k);
const fail = message => { throw new NavigatorError(message); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = (value, label) => {
  if (typeof value !== 'string' || !value.trim() || /[\u0000-\u001f\u007f]/u.test(value)) fail(`${label}不能为空或包含控制字符。`);
  return value.trim();
};
const number = value => {
  if (!Number.isSafeInteger(value) || value < 0) fail('排序或版本序号不正确。');
  return value;
};
const boolean = value => { if (typeof value !== 'boolean') fail('星标状态不正确。'); return value; };
const timestamp = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) fail('记录时间格式不正确。');
  return value;
};
export const ordered = items => [...items].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
export const starred = data => data.bookmarks.filter(b => b.starred).sort((a, b) => a.starOrder - b.starOrder || a.id.localeCompare(b.id));
export const recent = data => data.bookmarks.filter(b => b.lastOpenedAt).sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt)).slice(0, 10);

export function createDefaultData() {
  return {
    schemaVersion: 1, revision: 0,
    folders: [{id: INBOX, name: '未分类', parentId: null, color: '#6b7280', order: 0}],
    bookmarks: [],
    settings: {theme: 'system', openMode: 'current-tab', expandedFolders: [INBOX], lastFilter: 'all', collapsedSections: []}
  };
}

// Reconstruct validated fields instead of trusting imported objects or prototypes.
export function validateData(input) {
  if (!object(input)) fail('备份必须是完整的数据对象。');
  if (input.schemaVersion !== SCHEMA_VERSION) fail('数据版本不受支持。请保留文件，使用对应版本的扩展导出备份。');
  if (!Array.isArray(input.folders) || !Array.isArray(input.bookmarks) || !object(input.settings)) fail('数据缺少文件夹、收藏或设置。');
  const folderIds = new Set();
  const folders = input.folders.map(f => {
    if (!object(f)) fail('文件夹记录格式不正确。');
    const id = string(f.id, '文件夹编号');
    if (folderIds.has(id)) fail('文件夹编号重复。');
    folderIds.add(id);
    if (f.parentId !== null && typeof f.parentId !== 'string') fail('文件夹父级格式不正确。');
    if (typeof f.color !== 'string' || !/^#[\da-f]{6}$/iu.test(f.color)) fail('文件夹颜色格式不正确。');
    return {id, name: string(f.name, '文件夹名称'), parentId: f.parentId, color: f.color, order: number(f.order)};
  });
  const inbox = folders.find(f => f.id === INBOX);
  if (!inbox || inbox.parentId !== null || inbox.name !== '未分类') fail('数据必须包含顶层“未分类”文件夹。');
  const byId = new Map(folders.map(f => [f.id, f]));
  const finished = new Set();
  for (const f of folders) {
    const visiting = new Set();
    let next = f;
    while (next && !finished.has(next.id)) {
      if (visiting.has(next.id)) fail('文件夹不能包含自己或形成循环。');
      visiting.add(next.id);
      if (next.parentId !== null && !byId.has(next.parentId)) fail('文件夹引用了不存在的父级。');
      next = byId.get(next.parentId);
    }
    for (const id of visiting) finished.add(id);
  }
  const bookmarkIds = new Set();
  const urls = new Set();
  const bookmarks = input.bookmarks.map(b => {
    if (!object(b)) fail('收藏记录格式不正确。');
    const id = string(b.id, '收藏编号');
    const {url} = parseChatGPTUrl(b.url);
    if (bookmarkIds.has(id) || urls.has(url)) fail('数据中有重复的收藏编号或链接。');
    bookmarkIds.add(id); urls.add(url);
    if (!own(TYPES, b.type)) fail('请选择有效的收藏类型。');
    if (!folderIds.has(b.folderId)) fail('收藏引用了不存在的文件夹。');
    if (!Array.isArray(b.tags)) fail('标签格式不正确。');
    return {
      id, title: string(b.title, '收藏名称'), url, type: b.type, folderId: b.folderId,
      tags: [...new Set(b.tags.map(t => string(t, '标签')))],
      starred: boolean(b.starred), starOrder: number(b.starOrder), order: number(b.order),
      createdAt: timestamp(b.createdAt), updatedAt: timestamp(b.updatedAt),
      lastOpenedAt: b.lastOpenedAt === null ? null : timestamp(b.lastOpenedAt)
    };
  });
  const s = input.settings;
  if (!['system', 'light', 'dark'].includes(s.theme) || !['current-tab', 'new-tab'].includes(s.openMode) || !filters.includes(s.lastFilter)) fail('界面设置不正确。');
  if (!Array.isArray(s.expandedFolders) || s.expandedFolders.some(id => !folderIds.has(id))) fail('展开的文件夹引用不正确。');
  const collapsed = s.collapsedSections ?? [];
  if (!Array.isArray(collapsed) || collapsed.some(x => !['stars', 'folders', 'recent'].includes(x))) fail('折叠区域设置不正确。');
  return {
    schemaVersion: 1, revision: number(input.revision ?? 0), folders, bookmarks,
    settings: {theme: s.theme, openMode: s.openMode, lastFilter: s.lastFilter, expandedFolders: [...new Set(s.expandedFolders)], collapsedSections: [...new Set(collapsed)]}
  };
}

export function migrateData(raw) { return validateData(raw); }

export function folderPaths(data) {
  const map = new Map(data.folders.map(f => [f.id, f]));
  const paths = new Map();
  for (const f of data.folders) {
    const names = []; let current = f;
    while (current) { names.unshift(current.name); current = map.get(current.parentId); }
    paths.set(f.id, names.join(' / '));
  }
  return paths;
}

export function descendants(data, rootId) {
  const children = new Map();
  for (const f of data.folders) {
    if (!children.has(f.parentId)) children.set(f.parentId, []);
    children.get(f.parentId).push(f.id);
  }
  const found = new Set(); const queue = [rootId];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]; found.add(id); queue.push(...(children.get(id) ?? []));
  }
  return found;
}

export function searchBookmarks(data, query = '', filter = 'all', folderId = null) {
  const terms = query.normalize('NFKC').toLocaleLowerCase().trim().split(/\s+/u).filter(Boolean);
  const paths = terms.length ? folderPaths(data) : null;
  const folderIds = folderId ? descendants(data, folderId) : null;
  return ordered(data.bookmarks).filter(b => {
    if (folderIds && !folderIds.has(b.folderId)) return false;
    if (filter === 'project' && b.type !== 'project') return false;
    if (filter === 'conversation' && !['conversation', 'project-conversation'].includes(b.type)) return false;
    if (filter === 'starred' && !b.starred) return false;
    if (!terms.length) return true;
    const haystack = `${b.title} ${paths.get(b.folderId)} ${b.tags.join(' ')}`.normalize('NFKC').toLocaleLowerCase();
    return terms.every(term => haystack.includes(term));
  });
}

const nextOrder = (items, field = 'order') => items.reduce((max, item) => Math.max(max, item[field]), -1) + 1;
function getBookmark(data, id) { return data.bookmarks.find(b => b.id === id) ?? fail('这条收藏已被其他窗口删除，请刷新后重试。'); }
function getFolder(data, id) { return data.folders.find(f => f.id === id) ?? fail('文件夹已不存在，请重新选择。'); }
function checkRevision(data, command) {
  if (command.expectedRevision !== data.revision) fail('数据已在其他窗口更新，请重新检查并确认操作。');
}
function reposition(items, movingIds, beforeId, field) {
  const ids = new Set(movingIds);
  const moving = items.filter(x => ids.has(x.id));
  const rest = items.filter(x => !ids.has(x.id));
  if (beforeId && ids.has(beforeId)) return;
  const index = beforeId ? rest.findIndex(x => x.id === beforeId) : rest.length;
  if (index < 0) fail('排序目标已改变，请重新操作。');
  rest.splice(index, 0, ...moving);
  rest.forEach((x, i) => { x[field] = i; });
}

export function applyCommand(current, c, env = {}) {
  const data = validateData(current);
  if (!object(c)) fail('操作格式不正确。');
  const revision = number(data.revision + 1);
  const id = env.id ?? (() => crypto.randomUUID());
  const now = env.now ?? (() => new Date().toISOString());
  let result = null;
  switch (c.kind) {
    case 'bookmark.save': {
      const input = c.bookmark;
      if (!object(input)) fail('收藏内容不正确。');
      const url = parseChatGPTUrl(input.url).url;
      const existing = input.id ? getBookmark(data, input.id) : null;
      if (existing && c.expectedUpdatedAt !== existing.updatedAt) fail('这条收藏已在其他窗口修改，请关闭编辑后重新打开。');
      const duplicate = data.bookmarks.find(b => b.url === url && b.id !== existing?.id);
      if (duplicate) fail('这个链接已经收藏，请搜索它并直接编辑。');
      const folderId = input.folderId ?? INBOX; getFolder(data, folderId);
      const updatedAt = existing ? new Date(Math.max(Date.parse(now()), Date.parse(existing.updatedAt) + 1)).toISOString() : now();
      const saved = {
        id: existing?.id ?? id(), title: input.title, url, type: input.type, folderId,
        tags: input.tags, starred: input.starred,
        starOrder: existing?.starOrder ?? nextOrder(data.bookmarks, 'starOrder'),
        order: existing && existing.folderId === folderId ? existing.order : nextOrder(data.bookmarks.filter(b => b.folderId === folderId)),
        createdAt: existing?.createdAt ?? updatedAt, updatedAt, lastOpenedAt: existing?.lastOpenedAt ?? null
      };
      if (existing) Object.assign(existing, saved); else data.bookmarks.push(saved);
      result = saved.id; break;
    }
    case 'bookmark.star': {
      const b = getBookmark(data, c.id);
      b.starred = boolean(c.starred);
      if (b.starred) b.starOrder = nextOrder(data.bookmarks, 'starOrder');
      b.updatedAt = new Date(Math.max(Date.parse(now()), Date.parse(b.updatedAt) + 1)).toISOString(); break;
    }
    case 'bookmark.opened': getBookmark(data, c.id).lastOpenedAt = now(); break;
    case 'bookmark.delete': {
      checkRevision(data, c);
      if (!Array.isArray(c.ids) || !c.ids.length) fail('请先选择收藏。');
      c.ids.forEach(x => getBookmark(data, x));
      data.bookmarks = data.bookmarks.filter(b => !c.ids.includes(b.id)); break;
    }
    case 'bookmark.move': {
      getFolder(data, c.folderId);
      if (!Array.isArray(c.ids) || !c.ids.length) fail('请先选择收藏。');
      const moving = c.ids.map(x => getBookmark(data, x));
      for (const b of moving) { b.folderId = c.folderId; b.updatedAt = new Date(Math.max(Date.parse(now()), Date.parse(b.updatedAt) + 1)).toISOString(); }
      const rest = ordered(data.bookmarks.filter(b => b.folderId === c.folderId && !c.ids.includes(b.id)));
      reposition([...rest, ...moving], c.ids, c.beforeId, 'order'); break;
    }
    case 'star.move': {
      const b = getBookmark(data, c.id);
      if (!b.starred) fail('这条收藏已取消星标。');
      reposition(starred(data), [c.id], c.beforeId, 'starOrder'); break;
    }
    case 'folder.save': {
      const input = c.folder;
      if (!object(input)) fail('文件夹内容不正确。');
      if (input.id === INBOX) fail('“未分类”是默认文件夹，不能修改。');
      const existing = input.id ? getFolder(data, input.id) : null;
      if (existing) checkRevision(data, c);
      const parentId = input.parentId ?? null;
      if (parentId !== null) getFolder(data, parentId);
      const saved = {id: existing?.id ?? id(), name: input.name, color: input.color, parentId, order: existing && existing.parentId === parentId ? existing.order : nextOrder(data.folders.filter(f => f.parentId === parentId))};
      if (existing) Object.assign(existing, saved); else data.folders.push(saved);
      result = saved.id; break;
    }
    case 'folder.move': {
      const f = getFolder(data, c.id);
      if (f.id === INBOX) fail('“未分类”不能移动。');
      if (c.parentId !== null) getFolder(data, c.parentId);
      if (descendants(data, f.id).has(c.parentId)) fail('不能将文件夹移入自己或自己的子文件夹。');
      f.parentId = c.parentId;
      const rest = ordered(data.folders.filter(x => x.parentId === c.parentId && x.id !== f.id));
      reposition([...rest, f], [f.id], c.beforeId, 'order'); break;
    }
    case 'folder.delete': {
      checkRevision(data, c); getFolder(data, c.id);
      if (c.id === INBOX) fail('“未分类”不能删除。');
      const ids = descendants(data, c.id);
      if (c.mode === 'move') {
        getFolder(data, c.targetId);
        if (ids.has(c.targetId)) fail('接收收藏的文件夹不能在待删除文件夹内。');
        let order = nextOrder(data.bookmarks.filter(b => b.folderId === c.targetId));
        for (const b of data.bookmarks) if (ids.has(b.folderId)) { b.folderId = c.targetId; b.order = order++; b.updatedAt = new Date(Math.max(Date.parse(now()), Date.parse(b.updatedAt) + 1)).toISOString(); }
      } else if (c.mode === 'delete') data.bookmarks = data.bookmarks.filter(b => !ids.has(b.folderId));
      else fail('请选择文件夹删除方式。');
      data.folders = data.folders.filter(f => !ids.has(f.id));
      data.settings.expandedFolders = data.settings.expandedFolders.filter(x => !ids.has(x)); break;
    }
    case 'settings.patch': {
      if (!object(c.patch) || Object.keys(c.patch).some(k => !own(data.settings, k))) fail('设置项目不正确。');
      Object.assign(data.settings, c.patch); break;
    }
    case 'folder.expand': {
      getFolder(data, c.id); boolean(c.expanded);
      data.settings.expandedFolders = data.settings.expandedFolders.filter(x => x !== c.id);
      if (c.expanded) data.settings.expandedFolders.push(c.id); break;
    }
    case 'section.collapse': {
      if (!['stars', 'folders', 'recent'].includes(c.section)) fail('区域不正确。');
      boolean(c.collapsed);
      data.settings.collapsedSections = data.settings.collapsedSections.filter(x => x !== c.section);
      if (c.collapsed) data.settings.collapsedSections.push(c.section); break;
    }
    case 'recent.clear': data.bookmarks.forEach(b => { b.lastOpenedAt = null; }); break;
    case 'tag.rename': {
      const from = string(c.from, '原标签'); const to = string(c.to, '新标签');
      data.bookmarks.forEach(b => { if (b.tags.includes(from)) { b.tags = [...new Set(b.tags.map(t => t === from ? to : t))]; b.updatedAt = new Date(Math.max(Date.parse(now()), Date.parse(b.updatedAt) + 1)).toISOString(); } }); break;
    }
    case 'tag.delete': {
      checkRevision(data, c);
      data.bookmarks.forEach(b => { if (b.tags.includes(c.tag)) { b.tags = b.tags.filter(t => t !== c.tag); b.updatedAt = new Date(Math.max(Date.parse(now()), Date.parse(b.updatedAt) + 1)).toISOString(); } }); break;
    }
    case 'history.apply': {
      checkRevision(data, c);
      result = applyHistoryRows(data, c.rows, id, now());
      break;
    }
    case 'import': {
      checkRevision(data, c);
      const imported = validateData(c.data);
      if (c.mode === 'replace') return {data: {...imported, revision}, result: {added: imported.bookmarks.length, skipped: 0}};
      if (c.mode !== 'merge') fail('请选择合并或覆盖导入。');
      const merged = mergeData(data, imported, id);
      merged.data.revision = revision; return merged;
    }
    default: fail('不支持的操作。');
  }
  data.revision = revision;
  return {data: validateData(data), result};
}

function applyHistoryRows(data, rows, id, time) {
  if (!Array.isArray(rows) || !rows.length) fail('请先选择要归类的条目。');
  const byUrl = new Map(data.bookmarks.map(b => [b.url, b]));
  const folderIds = new Set(data.folders.map(f => f.id));
  const roots = new Map(data.folders.filter(f => f.parentId === null).map(f => [f.name, f.id]));
  const orders = new Map();
  for (const b of data.bookmarks) orders.set(b.folderId, Math.max(orders.get(b.folderId) ?? 0, b.order + 1));
  let starOrder = nextOrder(data.bookmarks, 'starOrder');
  let rootOrder = nextOrder(data.folders.filter(f => f.parentId === null));
  const counts = {added: 0, moved: 0, kept: 0};
  const seen = new Set();
  for (const row of rows) {
    if (!object(row) || typeof row.target !== 'string') fail('分类建议无效，请刷新预览。');
    const {url, type} = parseChatGPTUrl(row.url);
    if (!['project', 'project-conversation', 'conversation'].includes(row.type) ||
      !(type === row.type || (type === 'conversation' && row.type === 'project-conversation'))) fail('所选链接与项目或对话类型不符。');
    if (seen.has(url)) fail('预览中存在重复链接，请重新选择导出文件。');
    seen.add(url);
    const title = string(row.title, '标题');
    let folderId;
    if (row.target.startsWith('id:')) {
      folderId = row.target.slice(3);
      if (!folderIds.has(folderId)) fail('目标文件夹已改变，请刷新预览。');
    } else if (row.target.startsWith('new:')) {
      const name = string(row.target.slice(4), '文件夹名称');
      folderId = roots.get(name);
      if (!folderId) {
        folderId = id();
        data.folders.push({id: folderId, name, color: '#64748b', parentId: null, order: rootOrder++});
        roots.set(name, folderId);
        folderIds.add(folderId);
      }
    } else fail('请选择有效的目标文件夹。');
    const existing = byUrl.get(url);
    if (existing?.folderId === folderId) { counts.kept++; continue; }
    const order = orders.get(folderId) ?? 0;
    orders.set(folderId, order + 1);
    if (existing) {
      existing.folderId = folderId;
      existing.order = order;
      existing.updatedAt = new Date(Math.max(Date.parse(time), Date.parse(existing.updatedAt) + 1)).toISOString();
      counts.moved++;
    } else {
      data.bookmarks.push({id: id(), url, type: row.type, title, folderId, order, starOrder: starOrder++,
        tags: [], starred: false, createdAt: time, updatedAt: time, lastOpenedAt: null});
      counts.added++;
    }
  }
  return counts;
}

export function mergeData(current, imported, id = () => crypto.randomUUID()) {
  const data = validateData(current); const incoming = validateData(imported);
  const mapping = new Map([[INBOX, INBOX]]);
  const usedIds = new Set([...data.folders, ...data.bookmarks].map(x => x.id));
  function uniqueId() { let value; do { value = id(); } while (usedIds.has(value)); usedIds.add(value); return value; }
  const pending = ordered(incoming.folders).filter(f => f.id !== INBOX);
  while (pending.length) {
    let progressed = false;
    for (let i = 0; i < pending.length; i++) {
      const f = pending[i];
      if (f.parentId !== null && !mapping.has(f.parentId)) continue;
      const parentId = f.parentId === null ? null : mapping.get(f.parentId);
      const match = data.folders.find(x => x.parentId === parentId && x.name === f.name);
      const newId = match?.id ?? uniqueId();
      if (!match) data.folders.push({...f, id: newId, parentId, order: nextOrder(data.folders.filter(x => x.parentId === parentId))});
      mapping.set(f.id, newId); pending.splice(i, 1); i--; progressed = true;
    }
    if (!progressed) fail('文件夹关系无法合并。');
  }
  const urls = new Set(data.bookmarks.map(b => b.url));
  let added = 0; let skipped = 0;
  const starOrders = new Map(starred(incoming).map((b, i) => [b.id, i]));
  const starBase = nextOrder(data.bookmarks, 'starOrder');
  for (const b of ordered(incoming.bookmarks)) {
    if (urls.has(b.url)) { skipped++; continue; }
    const folderId = mapping.get(b.folderId);
    data.bookmarks.push({...b, id: uniqueId(), folderId, order: nextOrder(data.bookmarks.filter(x => x.folderId === folderId)), starOrder: starBase + (starOrders.get(b.id) ?? incoming.bookmarks.length)});
    urls.add(b.url); added++;
  }
  return {data: validateData(data), result: {added, skipped}};
}

export function parseBackup(text) {
  let raw; try { raw = JSON.parse(text); } catch { fail('文件不是有效的 JSON 备份，请重新选择导出的文件。'); }
  return validateData(raw);
}
export function exportBackup(data) { return JSON.stringify(validateData(data), null, 2); }
