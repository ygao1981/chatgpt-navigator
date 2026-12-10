import test from 'node:test';
import assert from 'node:assert/strict';
import {readExportRecords} from '../src/lib/export-reader.js';
import {dateWindow, filterHistory, historyIdentity, readHistoryFiles} from '../src/lib/history.js';
import {suggestFolders} from '../src/lib/classifier.js';
import {applyCommand, createDefaultData, STATE_KEY} from '../src/lib/model.js';
import {createStore} from '../src/lib/store.js';

const pid = 'g-p-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1';
const emptyId = 'g-p-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2';
const file = (name, records) => new File([JSON.stringify(records)], name);
const chat = (id, title, extra = {}) => ({id, title, create_time: 1700000000, ...extra});
const row = (id, title, target) => ({url: 'https://chatgpt.com/c/' + id, type: 'conversation', title, target});
const apply = (data, rows) => applyCommand(data, {kind: 'history.apply', rows, expectedRevision: data.revision});

test('streaming projection skips message trees and nested metadata across tiny UTF-8 chunks', async () => {
  const record = chat('a', '你好 "猫" 😺', {mapping: {a: {title: 'BODY_SECRET', content: ['BODY_SECRET', '\\"', {id: 'nested'}]}},
    plugin_tokens: ['BODY_SECRET'], update_time: 1700000100.125});
  const bytes = new TextEncoder().encode('\uFEFF' + JSON.stringify({conversations: [record]}).replace('你好', '\\u4f60好'));
  const input = {stream: () => new ReadableStream({start(controller) {
    for (let i = 0; i < bytes.length; i += 2) controller.enqueue(bytes.slice(i, i + 2));
    controller.close();
  }})};
  const parse = JSON.parse;
  const rows = [];
  try {
    JSON.parse = text => { assert.ok(!text.includes('BODY_SECRET')); return parse(text); };
    await readExportRecords(input, 'conversations', r => rows.push({...r}));
  } finally { JSON.parse = parse; }
  assert.deepEqual(rows, [{id: 'a', title: '你好 "猫" 😺', create_time: 1700000000, update_time: 1700000100.125}]);
});

test('malformed files and skipped subtrees reject the whole selection even after valid rows', async () => {
  const good = file('conversations-000.json', [chat('a', '例')]);
  for (const bad of ['[{"id":"b"},]', '[{"mapping":{"a":[false,]}}]', '[{"mapping":"\\q"}]', '[{"mapping":"\\u00']) {
    await assert.rejects(readHistoryFiles([good, new File([bad], 'conversations-001.json')]));
  }
  await assert.rejects(readHistoryFiles([file('conversations.json', {account_id: 'x'})]), /缺少/u);
});

test('reads only conversation/project files in selected ChatGPT directories', async () => {
  const good = file('conversations_000.json', [chat('a', '例')]);
  Object.defineProperty(good, 'webkitRelativePath', {value: 'Export/chatgpt/conversations_000.json'});
  const other = name => ({name, webkitRelativePath: 'Export/codex/' + name, stream() { assert.fail('unrelated file opened'); }});
  const result = await readHistoryFiles([good, other('conversations.json'), other('user.json'), other('projects-000.json')]);
  assert.equal(result.files, 1);
  await assert.rejects(readHistoryFiles([other('conversations.json'), file('chat.html', [])]), /没有找到/u);
});

test('shards, project membership, separate empty projects, missing names, bad URLs and GPTs', async () => {
  const chatFile = file('conversations-001.json', [
    chat('a', '项目对话', {gizmo_id: pid}),
    chat('b', '普通对话', {gizmo_id: 'g-custom-gpt'}),
    chat('c', '匿名项目', {project_id: 'g-p-ccccccccccccccccccccccccccccccc3'}),
    chat('d', '损坏链接', {url: 'https://example.org/c/d'}), chat('../x', '非法编号')
  ]);
  const other = file('conversations-000.json', [chat('a', '更新后的标题', {gizmo_id: pid, update_time: 1700001000})]);
  const projects = file('projects.json', {projects: [{project_id: pid, name: '样例项目', href: `https://chatgpt.com/g/${pid}-example/project`},
    {id: emptyId, name: '独立项目', created_at: '2024-04-02T12:00:00Z'}]});
  const data = await readHistoryFiles([other, chatFile, projects]);
  assert.deepEqual([data.chats, data.projects, data.duplicates, data.skipped, data.unnamed], [3, 3, 1, 2, 1]);
  assert.equal(data.entries.find(r => r.url.endsWith('/c/a')).projectName, '样例项目');
  assert.equal(data.entries.find(r => r.url.endsWith('/c/a')).title, '更新后的标题');
  assert.equal(data.entries.find(r => r.url.endsWith('/c/b')).type, 'conversation');
  assert.equal(data.entries.find(r => r.title === '独立项目').created, '2024-04-02T12:00:00.000Z');
  assert.equal(data.entries.find(r => r.title.startsWith('项目 · ')).created, null);
});

test('local inclusive boundaries, rolling calendar days, one-sided, invalid and unknown dates', () => {
  const local = (day, h = 0, minute = 0) => new Date(2024, 2, day, h, minute).toISOString();
  const rows = [{created: local(9), updated: local(10)}, {created: local(9, 23, 59), updated: null}, {created: null, updated: null}];
  const oneDay = dateWindow('custom', '2024-03-09', '2024-03-09');
  assert.equal(filterHistory(rows, 'created', oneDay).length, 2);
  assert.deepEqual(filterHistory(rows, 'updated', oneDay), [rows[1]]);
  assert.equal(filterHistory(rows, 'updated', dateWindow('all')).length, 3);
  assert.deepEqual(dateWindow('custom', '', '2024-03-09'), [-Infinity, Date.parse(local(10))]);
  assert.deepEqual(dateWindow('custom', '2024-03-09', ''), [Date.parse(local(9)), Infinity]);
  for (const days of ['7', '30', '90']) assert.deepEqual(dateWindow(days, '', '', new Date(2024, 2, 15, 20)),
    [new Date(2024, 2, 16 - Number(days)).getTime(), new Date(2024, 2, 16).getTime()]);
  for (const [a, b] of [['', ''], ['2024-02-30', ''], ['2024-05-03', '2024-05-02']]) assert.throws(() => dateWindow('custom', a, b));
});

test('older duplicates cannot create phantom projects after the chat has moved', async () => {
  const a = file('conversations-000.json', [chat('a', '已移出', {gizmo_id: null, update_time: 1710000000})]);
  const b = file('conversations-001.json', [chat('a', '旧归属', {gizmo_id: pid, update_time: 1700000000})]);
  for (const files of [[a, b], [b, a]]) {
    const result = await readHistoryFiles(files);
    assert.equal(result.projects, 0);
    assert.equal(result.entries[0].title, '已移出');
    assert.equal(result.entries[0].type, 'conversation');
  }
});

test('classifier learns personal examples, keeps filed items, follows a project and abstains', async () => {
  const seeded = apply(createDefaultData(), [row('saved', '离线声呐标定曲线', 'new:水声实验')]).data;
  const source = await readHistoryFiles([file('conversations.json', [
    chat('saved', '导出名称'), chat('similar', '离线声呐标定复核'), chat('dev', '优化 Docker 服务部署'),
    chat('unknown', '……'), chat('work', '客户报价和投标材料'), chat('member', '对话', {gizmo_id: pid})
  ]), file('projects.json', [{id: pid, name: '专案甲'}])]);
  const plan = suggestFolders(source.entries, seeded);
  const chosen = suffix => plan.rows.find(r => r.url.endsWith(suffix));
  assert.equal(chosen('/saved').title, '离线声呐标定曲线');
  assert.equal(chosen('/similar').target, 'id:' + seeded.bookmarks[0].folderId);
  assert.equal(chosen('/dev').target, 'new:软件开发');
  assert.equal(chosen('/work').target, 'new:工作与项目');
  assert.equal(chosen('/unknown').target, 'id:inbox');
  assert.equal(chosen('/member').target, chosen('/project').target);
});

test('reuse project chat and project slug aliases while preserving query-bearing variants', async () => {
  const scoped = `https://chatgpt.com/g/${pid}-name/c/a`;
  const data = apply(createDefaultData(), [{...row('a', '旧名称', 'id:inbox'), url: scoped, type: 'project-conversation'}]).data;
  const source = await readHistoryFiles([file('conversations.json', [chat('a', '对话')])]);
  const [suggestion] = suggestFolders(source.entries, data).rows;
  assert.equal(suggestion.url, scoped);
  assert.equal(apply(data, [{...suggestion, target: 'new:测试'}]).data.bookmarks.length, 1);
  assert.notEqual(historyIdentity(scoped + '?x=1'), historyIdentity(scoped));
  assert.equal(historyIdentity(`https://chatgpt.com/g/${pid}-slug/project`), historyIdentity(`https://chatgpt.com/g/${pid}/project`));
});

test('bulk commit is idempotent, appends in order, preserves existing metadata and stale previews fail', () => {
  const original = apply(createDefaultData(), [row('a', '原题', 'id:inbox')]).data;
  Object.assign(original.bookmarks[0], {tags: ['标签'], starred: true, lastOpenedAt: '2024-05-10T00:00:00.000Z'});
  const batch = [row('a', '新题', 'new:归档'), row('b', '新书签', 'new:归档')];
  const first = apply(original, batch);
  assert.deepEqual(first.result, {added: 1, moved: 1, kept: 0});
  assert.deepEqual(first.data.bookmarks.map(b => b.order), [0, 1]);
  const kept = first.data.bookmarks[0];
  for (const key of ['id', 'title', 'tags', 'starred', 'lastOpenedAt', 'createdAt']) assert.deepEqual(kept[key], original.bookmarks[0][key]);
  assert.deepEqual(apply(first.data, batch).result, {added: 0, moved: 0, kept: 2});
  assert.throws(() => applyCommand(first.data, {kind: 'history.apply', rows: batch, expectedRevision: original.revision}), /其他窗口/u);
});

test('malformed batches and quota failure never write a partial result', async () => {
  const original = createDefaultData();
  let writes = 0;
  const store = createStore({get: async () => ({[STATE_KEY]: original}), set: async () => { writes++; throw new Error('quota'); }});
  const good = row('a', '一', 'new:试验');
  for (const bad of [{...good, url: 'javascript:alert(1)'}, row('b', '二', 'id:missing'), {...good, type: 'project'}, good]) {
    await assert.rejects(store.write({kind: 'history.apply', expectedRevision: 0, rows: [good, bad]}));
  }
  assert.equal(writes, 0);
  await assert.rejects(store.write({kind: 'history.apply', expectedRevision: 0, rows: [good]}), /quota/u);
  assert.equal(writes, 1);
  assert.deepEqual(original, createDefaultData());
});
