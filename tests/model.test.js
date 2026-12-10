import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand, createDefaultData, descendants, exportBackup, folderPaths, mergeData, migrateData, ordered, parseBackup, recent, searchBookmarks, starred, validateData} from '../src/lib/model.js';
import {parseChatGPTUrl} from '../src/lib/url-parser.js';
import {bookmark, fixture, largeFixture, TIME} from './fixtures.js';

const env = {id: () => crypto.randomUUID(), now: () => TIME};
const apply = (data, c) => applyCommand(data, c, env).data;
const folder = (id, parentId = null, order = 1) => ({id, name: id, parentId, color: '#64748b', order});

test('only exact official HTTPS host is accepted', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'file:///tmp/x', 'http://chatgpt.com/c/a', 'https://chatgpt.com.evil.test/c/a', 'https://evil.test/chatgpt.com', 'https://sub.chatgpt.com/c/a', 'https://chatgpt.com@evil.test', 'https://x:y@chatgpt.com/c/a', 'https://chatgpt.com:444/c/a', 'https://chatgpt.com./c/a', 'https://chatgpt.com\\@evil.test', 'https://chatgpt.com/c/a\nb', '\nhttps://chatgpt.com/c/a', 'https://chatgpt.com/c/a\t']) assert.throws(() => parseChatGPTUrl(url), url);
  assert.equal(parseChatGPTUrl('https://CHATGPT.com:443/c/a').url, 'https://chatgpt.com/c/a');
});
test('URL type hints handle conversations, projects, nested conversations and GPTs', () => {
  for (const [path, type] of [['/c/id', 'conversation'], ['/g/g-p-123/project', 'project'], ['/g/g-p-123/c/id', 'project-conversation'], ['/g/g-123-title', 'gpt'], ['/g/g-p-123', null], ['/unknown', null], ['/', null]]) assert.equal(parseChatGPTUrl(`https://chatgpt.com${path}`).type, type);
});
test('conservative normalization preserves parameters, fragments and distinct routes', () => {
  const values = ['/c/a?project=one', '/c/a?project=two', '/c/a#one', '/c/a#two', '/c/a/', '/c/a', '/g/g-p-id/c/a'];
  assert.equal(new Set(values.map(x => parseChatGPTUrl(`https://chatgpt.com${x}`).url)).size, values.length);
});
test('default data and supported migration are valid, stable and non-mutating', () => {
  const data = createDefaultData(); assert.deepEqual(validateData(data), data); assert.deepEqual(migrateData(data), data);
  assert.deepEqual(migrateData(migrateData(data)), data);
  const withoutOptional = structuredClone(data); delete withoutOptional.revision; delete withoutOptional.settings.collapsedSections;
  assert.deepEqual(migrateData(withoutOptional), data);
  for (const version of [0, 2, undefined, '1']) assert.throws(() => migrateData({...data, schemaVersion: version}));
});
test('bookmark CRUD, manual types, tag deduplication and duplicate protection', () => {
  let data = createDefaultData(); const original = structuredClone(data);
  data = apply(data, {kind: 'bookmark.save', bookmark: {title: '项目入口', url: 'https://chatgpt.com/any/new/route?keep=1', type: 'project', folderId: 'inbox', tags: ['中', '中'], starred: true}});
  assert.deepEqual(original, createDefaultData()); assert.equal(data.bookmarks.length, 1); assert.deepEqual(data.bookmarks[0].tags, ['中']);
  const saved = data.bookmarks[0]; assert.equal(saved.type, 'project');
  assert.throws(() => apply(data, {kind: 'bookmark.save', bookmark: {...saved, id: undefined}}), /已经收藏/);
  data = apply(data, {kind: 'bookmark.save', expectedUpdatedAt: saved.updatedAt, bookmark: {...saved, title: '新名称', type: 'project-conversation'}});
  assert.equal(data.bookmarks[0].title, '新名称'); assert.notEqual(data.bookmarks[0].updatedAt, saved.updatedAt);
  assert.throws(() => apply(data, {kind: 'bookmark.save', expectedUpdatedAt: saved.updatedAt, bookmark: saved}), /其他窗口/);
  data = apply(data, {kind: 'bookmark.delete', ids: [saved.id], expectedRevision: data.revision}); assert.equal(data.bookmarks.length, 0);
});
test('invalid bookmark fields and URL changes cannot overwrite good data', () => {
  const data = fixture(); const original = structuredClone(data);
  for (const change of [{url: 'javascript:1'}, {title: ''}, {type: '__proto__'}, {tags: 'no'}, {folderId: 'missing'}, {starred: 'yes'}]) assert.throws(() => apply(data, {kind: 'bookmark.save', expectedUpdatedAt: TIME, bookmark: {...data.bookmarks[0], ...change}}));
  assert.deepEqual(data, original);
});
test('folder create, rename, color, nesting and moving', () => {
  let data = createDefaultData();
  data = apply(data, {kind: 'folder.save', folder: {name: '工作', parentId: null, color: '#112233'}});
  const id = data.folders[1].id;
  data = apply(data, {kind: 'folder.save', folder: {name: '子目录', parentId: id, color: '#445566'}});
  const child = data.folders[2].id; assert.equal(folderPaths(data).get(child), '工作 / 子目录');
  data = apply(data, {kind: 'folder.save', expectedRevision: data.revision, folder: {...data.folders[1], name: '新工作', color: '#abcdef'}});
  assert.equal(data.folders[1].color, '#abcdef');
  data = apply(data, {kind: 'folder.move', id: child, parentId: null, beforeId: id}); assert.equal(ordered(data.folders.filter(f => f.parentId === null))[1].id, child);
});
test('folder self, cyclic, invalid parent and protected inbox are rejected', () => {
  const data = fixture(); data.folders.push(folder('a'), folder('b', 'a'));
  for (const c of [{kind: 'folder.move', id: 'a', parentId: 'a'}, {kind: 'folder.move', id: 'a', parentId: 'b'}, {kind: 'folder.move', id: 'a', parentId: 'missing'}, {kind: 'folder.move', id: 'inbox', parentId: 'a'}, {kind: 'folder.save', folder: {...data.folders[1], parentId: 'b'}, expectedRevision: 0}]) assert.throws(() => apply(data, c));
  assert.throws(() => validateData({...data, folders: [...data.folders, folder('c', 'nope')]}));
  assert.throws(() => validateData({...data, folders: data.folders.map(f => f.id === 'a' ? {...f, parentId: 'b'} : f)}));
});
test('deep folder trees validate and traverse without recursive call stack', () => {
  const data = createDefaultData(); for (let i = 0; i < 3000; i++) data.folders.push(folder(`f${i}`, i === 0 ? null : `f${i - 1}`));
  assert.equal(validateData(data).folders.length, 3001); assert.equal(descendants(data, 'f0').size, 3000);
});
test('delete subtree can preserve bookmarks or remove only local records', () => {
  const data = fixture(); data.folders.push(folder('a'), folder('b', 'a')); data.bookmarks[0].folderId = 'b';
  const moved = apply(data, {kind: 'folder.delete', id: 'a', mode: 'move', targetId: 'inbox', expectedRevision: 0});
  assert.equal(moved.bookmarks[0].folderId, 'inbox'); assert.equal(moved.folders.length, 1);
  const deleted = apply(data, {kind: 'folder.delete', id: 'a', mode: 'delete', expectedRevision: 0}); assert.equal(deleted.bookmarks.length, 0);
  assert.throws(() => apply(data, {kind: 'folder.delete', id: 'a', mode: 'move', targetId: 'b', expectedRevision: 0}));
  assert.throws(() => apply(data, {kind: 'folder.delete', id: 'inbox', mode: 'delete', expectedRevision: 0}));
});
test('bookmark and independent star reordering persist, including bulk moves', () => {
  let data = fixture(); data.folders.push(folder('a'));
  data.bookmarks = [bookmark({starred: true}), bookmark({id: 'b2', url: 'https://chatgpt.com/c/2', order: 1, starred: true, starOrder: 1}), bookmark({id: 'b3', url: 'https://chatgpt.com/c/3', order: 2, starred: true, starOrder: 2})];
  data = apply(data, {kind: 'star.move', id: 'b3', beforeId: 'b1'}); assert.deepEqual(starred(data).map(b => b.id), ['b3', 'b1', 'b2']);
  assert.deepEqual(ordered(data.bookmarks).map(b => b.id), ['b1', 'b2', 'b3']);
  data = apply(data, {kind: 'bookmark.move', ids: ['b2'], folderId: 'inbox', beforeId: 'b1'}); assert.deepEqual(ordered(data.bookmarks).map(b => b.id), ['b2', 'b1', 'b3']);
  data = apply(data, {kind: 'bookmark.move', ids: ['b1', 'b3'], folderId: 'a'}); assert.equal(data.bookmarks.filter(b => b.folderId === 'a').length, 2);
  data = apply(data, {kind: 'bookmark.star', id: 'b2', starred: false}); assert.equal(starred(data).length, 2);
});
test('search handles Chinese, case-insensitive English, tags, ancestor folders and filters', () => {
  const data = fixture(); data.folders.push(folder('工作')); data.bookmarks[0].folderId = '工作';
  assert.equal(searchBookmarks(data, '企业').length, 1); assert.equal(searchBookmarks(data, 'ai fde').length, 1);
  assert.equal(searchBookmarks(data, '工作').length, 1); assert.equal(searchBookmarks(data, 'ａｉ').length, 1);
  assert.equal(searchBookmarks(data, '无结果').length, 0); assert.equal(searchBookmarks(data, '', 'project').length, 0);
  data.bookmarks[0].type = 'project-conversation'; assert.equal(searchBookmarks(data, '', 'conversation').length, 1);
  assert.equal(searchBookmarks(data, '', 'starred').length, 0);
});
test('recent visits record only command opens, return 10 unique bookmarks, clear independently', () => {
  let data = largeFixture(20); assert.equal(recent(data).length, 10);
  data = applyCommand(data, {kind: 'bookmark.opened', id: 'b-18'}, {now: () => '2026-12-10T03:00:00.000Z'}).data;
  assert.equal(recent(data)[0].id, 'b-18'); assert.equal(new Set(recent(data).map(b => b.id)).size, 10);
  data = apply(data, {kind: 'recent.clear'}); assert.equal(recent(data).length, 0); assert.equal(data.bookmarks.length, 20);
});
test('JSON roundtrip preserves folders, metadata, settings, star and history order', () => {
  const data = largeFixture(); data.settings.theme = 'dark'; assert.deepEqual(parseBackup(exportBackup(data)), data);
});
test('merge remaps colliding IDs and deep parents, skips existing URLs without overwriting', () => {
  const data = fixture(); data.folders.push(folder('a')); data.bookmarks[0].title = '保留原名';
  const incoming = fixture(); incoming.folders.push({...folder('a'), name: '不同名称'}, folder('child', 'a'));
  incoming.bookmarks[0].title = '不应覆盖'; incoming.bookmarks.push(bookmark({id: 'new', url: 'https://chatgpt.com/c/new', folderId: 'child', starred: true}));
  const merged = mergeData(data, incoming); assert.deepEqual(merged.result, {added: 1, skipped: 1});
  assert.equal(merged.data.bookmarks[0].title, '保留原名');
  const newChild = merged.data.folders.find(f => f.name === 'child'); const newParent = merged.data.folders.find(f => f.name === '不同名称');
  assert.notEqual(newParent.id, 'a'); assert.equal(newChild.parentId, newParent.id);
  assert.equal(merged.data.bookmarks[1].folderId, newChild.id); assert.equal(merged.data.settings.theme, data.settings.theme);
});
test('merge reuses matching full folder paths and preserves star order', () => {
  const data = largeFixture(10); const incoming = structuredClone(data);
  incoming.bookmarks = [bookmark({id: 'n1', url: 'https://chatgpt.com/c/new1', starred: true, starOrder: 9}), bookmark({id: 'n2', url: 'https://chatgpt.com/c/new2', starred: true, starOrder: 2})];
  const result = mergeData(data, incoming).data;
  assert.equal(result.folders.length, data.folders.length); assert.deepEqual(starred(result).slice(-2).map(b => b.url), ['https://chatgpt.com/c/new2', 'https://chatgpt.com/c/new1']);
});
test('merge retains incoming sibling folder order even when records are shuffled', () => {
  const incoming = createDefaultData(); incoming.folders.push(folder('third', null, 3), folder('first', null, 1), folder('second', null, 2));
  const merged = mergeData(createDefaultData(), incoming).data;
  assert.deepEqual(ordered(merged.folders).map(f => f.name), ['未分类', 'first', 'second', 'third']);
});
test('replace import checks revision and validates before changing data', () => {
  const data = fixture(); const incoming = largeFixture(5);
  assert.throws(() => apply(data, {kind: 'import', mode: 'replace', data: incoming, expectedRevision: 99}), /其他窗口/);
  const replaced = apply(data, {kind: 'import', mode: 'replace', data: incoming, expectedRevision: 0}); assert.equal(replaced.bookmarks.length, 5); assert.equal(replaced.revision, 1);
  assert.throws(() => apply(data, {kind: 'import', mode: 'replace', data: {schemaVersion: 1}, expectedRevision: 0})); assert.equal(data.bookmarks.length, 1);
});
test('invalid JSON, hostile references and wrong field types reject the whole backup', () => {
  assert.throws(() => parseBackup('{')); assert.throws(() => parseBackup('null')); assert.throws(() => parseBackup('[]'));
  const cases = [d => { d.folders.push({...d.folders[0]}); }, d => { d.bookmarks[0].url = 'javascript:alert(1)'; }, d => { d.bookmarks.push({...d.bookmarks[0]}); }, d => { d.bookmarks[0].order = -1; }, d => { d.bookmarks[0].lastOpenedAt = 'yesterday'; }, d => { d.bookmarks[0].createdAt = '2026-02-31T00:00:00.000Z'; }, d => { d.settings.expandedFolders.push('missing'); }, d => { d.bookmarks[0].starred = 1; }, d => { d.folders[0].name = '被修改'; }];
  for (const change of cases) { const data = fixture(); change(data); assert.throws(() => parseBackup(JSON.stringify(data))); }
});
test('untrusted names remain plain data and prototype keys never pollute global objects', () => {
  const data = fixture(); data.bookmarks[0].title = '<img src=x onerror=alert(1)>'; data.bookmarks[0].tags = ['<script>alert(1)</script>'];
  const raw = JSON.parse(JSON.stringify(data)); Object.defineProperty(raw, '__proto__', {value: {polluted: true}, enumerable: true});
  const parsed = parseBackup(JSON.stringify(raw)); assert.equal({}.polluted, undefined); assert.equal(Object.hasOwn(parsed, '__proto__'), false); assert.equal(parsed.bookmarks[0].title, data.bookmarks[0].title);
});
test('tag rename and deletion update only metadata and check destructive revisions', () => {
  let data = fixture(); data = apply(data, {kind: 'tag.rename', from: 'FDE', to: '工程'}); assert.deepEqual(data.bookmarks[0].tags, ['工程']);
  assert.throws(() => apply(data, {kind: 'tag.delete', tag: '工程', expectedRevision: 0}));
  data = apply(data, {kind: 'tag.delete', tag: '工程', expectedRevision: data.revision}); assert.deepEqual(data.bookmarks[0].tags, []); assert.equal(data.bookmarks.length, 1);
});
test('UI state updates preserve unrelated fields and reject invalid settings', () => {
  let data = fixture(); data = apply(data, {kind: 'folder.expand', id: 'inbox', expanded: false}); assert.deepEqual(data.settings.expandedFolders, []);
  data = apply(data, {kind: 'section.collapse', section: 'stars', collapsed: true}); assert.deepEqual(data.settings.collapsedSections, ['stars']);
  data = apply(data, {kind: 'settings.patch', patch: {theme: 'dark'}}); assert.equal(data.settings.openMode, 'current-tab');
  assert.throws(() => apply(data, {kind: 'settings.patch', patch: {theme: 'unknown'}}));
  assert.throws(() => apply(data, {kind: 'settings.patch', patch: {unknown: 'x'}}));
});
test('revision overflow is rejected before replace or merge can persist an invalid state', () => {
  const data = fixture(); data.revision = Number.MAX_SAFE_INTEGER;
  for (const mode of ['merge', 'replace']) assert.throws(() => apply(data, {kind: 'import', mode, data: fixture(), expectedRevision: data.revision}));
  assert.equal(validateData(data).revision, Number.MAX_SAFE_INTEGER);
});
