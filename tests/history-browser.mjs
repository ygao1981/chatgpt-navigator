import {strict as assert} from 'node:assert';
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';

const root = process.cwd();
const out = path.join(root, 'output/playwright/history-' + Date.now());
await mkdir(out, {recursive: true});
const profile = path.join(out, 'profile');
const options = {
  executablePath: process.env.NAVIGATOR_CHROMIUM ?? path.join(root, '.browsers/chromium-1255/chrome-win64/chrome.exe'),
  channel: 'chromium', headless: true, viewport: {width: 1100, height: 860},
  args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`, '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']
};
let context = await chromium.launchPersistentContext(profile, options);
const errors = [];
const external = [];
const results = [];
async function check(name, work) {
  const start = performance.now();
  await work();
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  results.push({name, ms: Math.round(performance.now() - start)});
  console.log('PASS ' + name);
}
try {
  context.on('request', request => { if (/^https?:/u.test(request.url())) external.push(request.url()); });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  const readState = () => worker.evaluate(async () => (await chrome.storage.local.get('navigatorState')).navigatorState);
  const p = await context.newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`chrome-extension://${id}/src/manager/index.html`);
  await p.getByRole('link', {name: '智能整理历史'}).click();
  const pid = 'g-p-aaaaaaaabbbbbbbbccccccccdddddddd';
  const files = [
    {name: 'conversations-000.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify([
      {id: 'first', title: '酒店与旅行行程', create_time: '2026-06-15T12:00:00Z', update_time: '2026-11-01T12:00:00Z',
        mapping: {a: {message: {content: {parts: ['SYNTHETIC_BODY_MARKER']}}}}},
      {id: 'second', title: '代码调试笔记', create_time: '2026-06-16T12:00:00Z', gizmo_id: pid},
      {id: 'unknown', title: '后续事项'}]))},
    {name: 'conversations-001.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(Array.from({length: 1000}, (_, i) =>
      ({id: 'bulk-' + i, title: '科研文献阅读笔记 ' + i, create_time: '2024-01-15T12:00:00Z'}))))},
    {name: 'projects.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify([{id: pid, name: '软件开发', created_at: '2026-06-16T12:00:00Z'}]))}
  ];
  const directory = path.join(out, 'synthetic-export');
  await mkdir(directory);
  for (const f of files) await writeFile(path.join(directory, f.name), f.buffer);
  await check('management entry, directory picker, 1003 chats and a project preview with zero writes', async () => {
    await p.locator('#directory').setInputFiles(directory);
    await p.locator('#source-result').filter({hasText: '1003 条对话、1 个项目'}).waitFor();
    await p.locator('#apply').filter({hasText: '1004 项'}).waitFor();
    assert.equal(await p.locator('#rows li').count(), 40);
    assert.equal(await readState(), undefined);
    assert.ok(!(await p.locator('body').innerText()).includes('SYNTHETIC_BODY_MARKER'));
    await p.getByRole('button', {name: '下一页'}).click();
    assert.match(await p.locator('#page-info').innerText(), /第 2 \/ 26 页/u);
  });
  await check('calendar inclusion, created vs updated, preview override, skip and clean apply', async () => {
    await p.selectOption('#period', 'custom');
    await p.fill('#from', '2026-06-15');
    await p.fill('#to', '2026-06-16');
    await p.locator('#summary').filter({hasText: '范围内 2 项'}).waitFor();
    await p.selectOption('#basis', 'created');
    await p.locator('#summary').filter({hasText: '范围内 3 项'}).waitFor();
    await p.getByRole('combobox', {name: '酒店与旅行行程的目标文件夹'}).selectOption('id:inbox');
    await p.getByRole('combobox', {name: '代码调试笔记的目标文件夹'}).selectOption('skip');
    await p.screenshot({path: path.join(out, 'history-light.png')});
    await p.setViewportSize({width: 390, height: 840});
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.setViewportSize({width: 1100, height: 860});
    await p.getByRole('button', {name: '确认归类 2 项'}).click();
    await p.locator('#notice').filter({hasText: '新增 2 项'}).waitFor();
    const state = await readState();
    assert.equal(state.bookmarks.length, 2);
    assert.equal(state.bookmarks.find(b => b.title === '酒店与旅行行程').folderId, 'inbox');
    assert.equal(state.bookmarks.filter(b => b.type === 'project').length, 1);
    assert.ok(!JSON.stringify(state).includes('SYNTHETIC_BODY_MARKER'));
  });
  await check('stale preview refreshes and concurrent changes survive without partial writes', async () => {
    await p.evaluate(async () => {
      const reply = await chrome.runtime.sendMessage({action: 'write', command: {kind: 'settings.patch', patch: {theme: 'dark'}}});
      if (!reply.ok) throw new Error(reply.message);
    });
    await p.selectOption('#period', 'all');
    await p.locator('#apply').click();
    await p.locator('#notice').filter({hasText: '重新生成预览'}).waitFor();
    assert.equal((await readState()).bookmarks.length, 2);
    await p.locator('#apply').click();
    await p.locator('#notice').filter({hasText: '新增 1002 项'}).waitFor();
    assert.equal((await readState()).bookmarks.length, 1004);
  });
  await check('repeat file selection preserves counts; malformed replacement clears previous preview', async () => {
    await p.locator('#files').setInputFiles(files);
    await p.locator('#source-result').filter({hasText: '1003 条对话'}).waitFor();
    // An unfiled existing title may still get a recommendation on a later run.
    assert.equal((await readState()).bookmarks.length, 1004);
    await p.locator('#files').setInputFiles([files[0], {...files[1], buffer: Buffer.from('[{')}]);
    await p.locator('#notice').filter({hasText: 'JSON 格式'}).waitFor();
    assert.equal(await p.locator('#preview').isVisible(), false);
    assert.equal((await readState()).bookmarks.length, 1004);
    await p.getByRole('link', {name: '返回收藏管理'}).click();
    await p.locator('#collection-count').filter({hasText: '1004 条收藏'}).waitFor();
  });
  await check('after a full browser restart the saved chat and project open from their folders', async () => {
    const before = await readState();
    const project = before.bookmarks.find(b => b.type === 'project');
    const folder = before.folders.find(f => f.id === project.folderId);
    assert.equal(folder.name, '软件开发');
    await context.close();
    context = await chromium.launchPersistentContext(profile, options);
    const restarted = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    assert.equal(new URL(restarted.url()).host, id);
    const after = await restarted.evaluate(async () => (await chrome.storage.local.get('navigatorState')).navigatorState);
    assert.deepEqual(after, before);
    const manager = await context.newPage();
    manager.on('pageerror', e => errors.push(e.message));
    await manager.goto(`chrome-extension://${id}/src/manager/index.html`);
    const chat = before.bookmarks.find(b => b.url.endsWith('/c/first'));
    for (const saved of [project, chat]) {
      const parent = before.folders.find(f => f.id === saved.folderId);
      await manager.bringToFront();
      await manager.locator('#folder-tree .folder-name').filter({hasText: parent.name}).click();
      const entry = manager.locator('#list .table-open').filter({hasText: saved.title});
      await entry.waitFor();
      await context.route(saved.url, route => route.fulfill({contentType: 'text/html', body: '<title>合成页面</title>'}));
      const opened = context.waitForEvent('page');
      await entry.click();
      await (await opened).waitForURL(saved.url);
    }
  });
  await writeFile(path.join(out, 'results.json'), JSON.stringify({chromium: context.browser().version(), results}, null, 2));
  console.log(out);
} finally {
  await context.close();
}
