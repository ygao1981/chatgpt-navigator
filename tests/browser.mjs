import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {performance} from 'node:perf_hooks';
import {largeFixture, bookmark} from './fixtures.js';
import {validateData} from '../src/lib/model.js';
import {openNativePopup, waitUntil} from './native-popup.mjs';

const root = process.cwd(); const out = path.join(root, 'output/playwright');
await mkdir(out, {recursive: true}); await mkdir('docs/screenshots', {recursive: true});
const executablePath = process.env.NAVIGATOR_CHROMIUM ?? path.join(root, '.browsers/chromium-1255/chrome-win64/chrome.exe');
const profile = path.join(out, `test-profile-${Date.now()}`);
const options = {executablePath, channel: 'chromium', headless: process.env.NAVIGATOR_HEADLESS === '1', args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`, '--enable-unsafe-extension-debugging', '--no-first-run', '--disable-background-networking', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost', ...(process.env.NAVIGATOR_HEADLESS === '1' ? ['--screen-info={1600x1200 devicePixelRatio=1.0}'] : [])], viewport: {width: 1280, height: 900}, acceptDownloads: true};
let context; let worker; let manager; let session; let id; let activeCheck = 'startup'; const errors = []; const errorDetails = []; const externalRequests = [];
const report = {date: new Date().toISOString(), environment: {os: `${os.platform()} ${os.release()}`, cpu: os.cpus()[0].model.trim(), logicalCPUs: os.cpus().length, RAMGiB: Math.round(os.totalmem() / 1024 ** 3), freeRAMGiB: Math.round(os.freemem() / 1024 ** 3), node: process.version, playwright: JSON.parse(await readFile('node_modules/playwright/package.json', 'utf8')).version, headless: options.headless}, tests: [], performance: {}, errors, errorDetails, externalRequests, profile};
async function check(name, work) {
  activeCheck = name;
  const start = performance.now();
  try { await work(); assert.deepEqual(errors, [], `Unhandled page error during ${name}`); report.tests.push({name, status: 'PASS', ms: +(performance.now() - start).toFixed(2)}); console.log(`PASS ${name}`); }
  catch (error) { report.tests.push({name, status: 'FAIL', message: error.message}); throw error; }
}
async function state() { return worker.evaluate(async () => (await chrome.storage.local.get('navigatorState')).navigatorState); }
async function seed(data) { await worker.evaluate(async data => chrome.storage.local.set({navigatorState: data}), data); }
async function command(page, cmd) {
  return page.evaluate(async command => { const reply = await chrome.runtime.sendMessage({action: 'write', command}); if (!reply.ok) throw new Error(reply.message); return reply.value; }, cmd);
}
async function attach() {
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker'); id = new URL(worker.url()).hostname;
  session = await context.browser().newBrowserCDPSession();
  context.on('page', page => { page.on('pageerror', error => {const url = new URL(page.url()); const source = url.origin + url.pathname; errors.push(error.message); errorDetails.push({page: source, check: activeCheck, stack: error.stack}); console.log(`PAGE ERROR during ${activeCheck}: ${source}: ${error.message}`);}); });
  context.on('request', request => {
    if (/^https?:/u.test(request.url())) {
      let fromExtension = false;
      try { fromExtension = request.frame().url().startsWith(`chrome-extension://${id}`); } catch { fromExtension = Boolean(request.serviceWorker()); }
      if (fromExtension && request.resourceType() !== 'document') externalRequests.push(request.url());
    }
  });
  // All external page navigation is synthetic and cannot reach an account.
  await context.route(/^https?:/u, route => route.fulfill({contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>合成项目 · 标题可手动修改</title></head><body><main>隔离测试页，无真实账号或聊天内容。</main></body></html>'}));
  const setup = await context.newPage(); await setup.goto('chrome://extensions');
  const developerMode = setup.getByRole('switch', {name: '开发者模式', exact: true});
  if (await developerMode.getAttribute('aria-checked') !== 'true') await developerMode.click();
  await setup.close();
}
async function managerPage() { const p = await context.newPage(); await p.goto(`chrome-extension://${id}/src/manager/index.html`); await p.locator('#collection-count').filter({hasText: '条收藏'}).waitFor(); return p; }
async function count(n) { await waitUntil(async () => (await worker.evaluate(async () => (await chrome.storage.local.get('navigatorState')).navigatorState?.bookmarks.length)) === n, `committed ${n} records`); }
const currentDialog = () => manager.locator('dialog[open]').last();

try {
  context = await chromium.launchPersistentContext(profile, options); await attach(); report.environment.chromium = context.browser().version();
  manager = await managerPage();
  await check('MV3 loads, empty manager renders, minimal permissions and no default shortcut', async () => {
    assert.match(await manager.locator('#list').innerText(), /开始整理/u);
    const permissions = await worker.evaluate(() => chrome.permissions.getAll()); assert.deepEqual(permissions.permissions.sort(), ['activeTab', 'storage']); assert.deepEqual(permissions.origins, []);
    const commands = await worker.evaluate(() => chrome.commands.getAll()); assert.equal(commands[0].shortcut, '');
  });
  const synthetic = await context.newPage();
  let firstId;
  await check('Native Action popup grants activeTab, autofocuses, and saves Projects', async () => {
    await synthetic.goto('https://chatgpt.com/g/g-p-synthetic/project');
    const before = await synthetic.evaluate(() => ({width: innerWidth, text: document.body.textContent}));
    const popup = await openNativePopup(context, session, id, synthetic);
    assert.equal(await popup.evaluate('document.activeElement.id'), 'search');
    assert.deepEqual(await popup.evaluate('({width:innerWidth,height:innerHeight})'), {width: 420, height: 560});
    await popup.click('#save-current');
    assert.equal(await popup.evaluate("document.querySelector('dialog select').value"), 'project');
    await popup.fill('dialog input[type=text]', '真实 Popup 合成项目'); await popup.click('dialog button[type=submit]');
    await count(1); firstId = (await state()).bookmarks[0].id;
    await popup.screenshot(path.join(out, 'native-first-save.png')); await popup.close();
    assert.deepEqual(await synthetic.evaluate(() => ({width: innerWidth, text: document.body.textContent})), before);
  });
  await check('Native popup handles duplicates, conversations, project chats and manual types', async () => {
    let popup = await openNativePopup(context, session, id, synthetic);
    assert.match(await popup.evaluate("document.querySelector('#save-label').textContent"), /已收藏/u); await popup.close();
    const routes = [['/c/conversation-a', 'conversation'], ['/g/g-p-test/c/thread-a', 'project-conversation'], ['/future/project-route?keep=yes', '']];
    for (const [route, type] of routes) {
      await synthetic.goto(`https://chatgpt.com${route}`); popup = await openNativePopup(context, session, id, synthetic); await popup.click('#save-current');
      assert.equal(await popup.evaluate("document.querySelector('dialog select').value"), type);
      if (!type) await popup.fill('dialog select', 'project');
      await popup.click('dialog button[type=submit]'); await waitUntil(() => popup.evaluate("!document.querySelector('dialog')"), 'save dialog closed'); await popup.close();
    }
    await count(4); assert.equal((await state()).bookmarks.at(-1).url, 'https://chatgpt.com/future/project-route?keep=yes');
  });
  await check('Popup keyboard opens current ChatGPT tab, closes, and records recent access', async () => {
    const popup = await openNativePopup(context, session, id, synthetic); await popup.fill('#search', '真实 Popup');
    await popup.key('ArrowDown'); assert.equal(await popup.evaluate('document.activeElement.dataset.openId'), firstId);
    // Enter dispatch may close its own target before the command reply reaches CDP.
    await popup.key('Enter').catch(error => { if (!/closed|timeout|session|target/iu.test(error.message)) throw error; });
    await synthetic.waitForURL('https://chatgpt.com/g/g-p-synthetic/project');
    await waitUntil(async () => Boolean((await state()).bookmarks.find(b => b.id === firstId).lastOpenedAt), 'recent visit committed');
    await waitUntil(async () => !(await session.send('Target.getTargets', {filter: [{}]})).targetInfos.some(t => t.targetId === popup.targetId), 'popup closes after opening bookmark');
  });
  await check('Non-ChatGPT current page is preserved and bookmark opens in a new tab', async () => {
    const other = await context.newPage(); await other.goto('https://example.test/unrelated');
    const popup = await openNativePopup(context, session, id, other); assert.match(await popup.evaluate("document.querySelector('#save-label').textContent"), /无法收藏/u);
    await popup.fill('#search', '真实 Popup'); await popup.click('[data-open-id]').catch(error => { if (!/closed|timeout|target/iu.test(error.message)) throw error; });
    await waitUntil(async () => context.pages().filter(p => p.url() === 'https://chatgpt.com/g/g-p-synthetic/project').length === 2, 'new chatgpt tab'); assert.equal(other.url(), 'https://example.test/unrelated');
  });
  await manager.bringToFront();
  await check('Manager manual add and malicious titles render as inert text', async () => {
    await manager.getByRole('button', {name: '添加收藏', exact: true}).click();
    await currentDialog().getByLabel('收藏名称', {exact: true}).fill('<img src=x onerror=alert(1)>');
    await currentDialog().getByLabel('ChatGPT 链接', {exact: true}).fill('https://chatgpt.com/c/xss-test');
    await currentDialog().getByLabel('页面类型', {exact: false}).selectOption('conversation');
    await currentDialog().getByLabel('标签', {exact: false}).fill('工程\nResearch');
    await currentDialog().getByRole('button', {name: '保存', exact: true}).click(); await count(5);
    assert.equal(await manager.locator('img[src="x"]').count(), 0); assert.match(await manager.locator('#list').innerText(), /<img src=x onerror=alert\(1\)>/u);
  });
  let parentId; let childId;
  await check('Folder dialogs create nested folders, colors and editable parent choices', async () => {
    await manager.getByRole('button', {name: '新建文件夹', exact: true}).click(); await currentDialog().getByLabel('文件夹名称', {exact: true}).fill('自动化整理');
    await currentDialog().getByLabel('文件夹颜色', {exact: true}).fill('#337755'); await currentDialog().getByRole('button', {name: '保存', exact: true}).click();
    await waitUntil(async () => Boolean((await state()).folders.find(f => f.name === '自动化整理')), 'folder saved'); parentId = (await state()).folders.find(f => f.name === '自动化整理').id;
    await manager.locator(`[data-folder-id="${parentId}"] .folder-name`).click();
    await manager.getByRole('button', {name: '新建子文件夹', exact: true}).click(); await currentDialog().getByLabel('文件夹名称', {exact: true}).fill('子文件夹');
    await currentDialog().getByRole('button', {name: '保存', exact: true}).click();
    await waitUntil(async () => Boolean((await state()).folders.find(f => f.name === '子文件夹')), 'child saved'); childId = (await state()).folders.find(f => f.name === '子文件夹').id;
    assert.equal((await state()).folders.find(f => f.id === childId).parentId, parentId);
  });
  await check('Batch selection and movement use the shared persisted state', async () => {
    await manager.locator('#all-bookmarks').click(); await manager.getByRole('checkbox', {name: '选择全部当前结果'}).check();
    await manager.getByRole('button', {name: '移动到文件夹', exact: true}).click(); await currentDialog().getByLabel('目标文件夹').selectOption(childId);
    await currentDialog().getByRole('button', {name: '保存', exact: true}).click();
    await waitUntil(async () => (await state()).bookmarks.every(b => b.folderId === childId), 'bulk move');
    await manager.locator(`[data-folder-id="${parentId}"] .folder-toggle`).click();
  });
  await check('Real HTML drag changes bookmark order, folder parent, and rejects cycles', async () => {
    const rows = manager.locator('tbody tr'); const before = (await state()).bookmarks;
    const fromId = await rows.nth(1).getAttribute('data-bookmark-id'); const toId = await rows.nth(0).getAttribute('data-bookmark-id');
    await rows.nth(1).dragTo(rows.nth(0)); await waitUntil(async () => { const b = (await state()).bookmarks; return b.find(x => x.id === fromId).order < b.find(x => x.id === toId).order; }, 'drag reorder');
    assert.equal((await state()).bookmarks.length, before.length);
    await manager.locator(`[data-folder-id="${childId}"]`).dragTo(manager.locator('#all-bookmarks'));
    await waitUntil(async () => (await state()).folders.find(f => f.id === childId).parentId === null, 'move to root');
    await manager.locator(`[data-folder-id="${childId}"]`).dragTo(manager.locator(`[data-folder-id="${parentId}"]`));
    await waitUntil(async () => (await state()).folders.find(f => f.id === childId).parentId === parentId, 'move into parent');
    await manager.locator(`[data-folder-id="${parentId}"]`).dragTo(manager.locator(`[data-folder-id="${childId}"]`));
    await manager.locator('#status').filter({hasText: '不能将文件夹'}).waitFor();
    assert.equal((await state()).folders.find(f => f.id === parentId).parentId, null);
  });
  await check('Concurrent edits across two real Chrome windows preserve 40 independent saves', async () => {
    const nextPage = context.waitForEvent('page');
    await worker.evaluate(() => chrome.windows.create({url: chrome.runtime.getURL('src/manager/index.html')}));
    const second = await nextPage; await second.locator('#collection-count').filter({hasText: '条收藏'}).waitFor();
    const startCount = (await state()).bookmarks.length;
    await Promise.all([manager, second].map((page, index) => page.evaluate(async index => {
      await Promise.all(Array.from({length: 20}, async (_, i) => {
        const reply = await chrome.runtime.sendMessage({action: 'write', command: {kind: 'bookmark.save', bookmark: {title: `窗口 ${index} 收藏 ${i}`, url: `https://chatgpt.com/c/window-${index}-${i}`, type: 'conversation', folderId: 'inbox', tags: [], starred: false}}}); if (!reply.ok) throw new Error(reply.message);
      }));
    }, index)));
    await count(startCount + 40); await waitUntil(async () => (await manager.locator('tbody tr').count()) === startCount + 40 && (await second.locator('tbody tr').count()) === startCount + 40, 'both windows synchronized');
    const b = (await state()).bookmarks[0]; await manager.bringToFront(); await manager.getByRole('button', {name: `操作：${b.title}`, exact: true}).click(); await currentDialog().getByRole('button', {name: '编辑收藏', exact: true}).click();
    await command(second, {kind: 'bookmark.save', expectedUpdatedAt: b.updatedAt, bookmark: {...b, title: '另一窗口已修改'}});
    await currentDialog().getByLabel('收藏名称', {exact: true}).fill('不应覆盖'); await currentDialog().getByRole('button', {name: '保存', exact: true}).click();
    await currentDialog().locator('.dialog-error').filter({hasText: '其他窗口'}).waitFor(); assert.equal((await state()).bookmarks[0].title, '另一窗口已修改');
    await currentDialog().getByRole('button', {name: '取消', exact: true}).click(); await second.close();
  });
  await check('Storage failure stays visible in editor and never claims a successful save', async () => {
    const before = await state(); await worker.evaluate(() => { globalThis.testOriginalSet = chrome.storage.local.set; chrome.storage.local.set = async () => { throw new Error('QUOTA_BYTES test failure'); }; });
    try {
      await manager.getByRole('button', {name: '添加收藏', exact: true}).click(); await currentDialog().getByLabel('收藏名称', {exact: true}).fill('不会保存'); await currentDialog().getByLabel('ChatGPT 链接', {exact: true}).fill('https://chatgpt.com/c/quota-test'); await currentDialog().getByLabel('页面类型', {exact: false}).selectOption('conversation');
      await currentDialog().getByRole('button', {name: '保存', exact: true}).click(); await currentDialog().locator('.dialog-error').filter({hasText: '空间不足'}).waitFor(); assert.deepEqual(await state(), before); await currentDialog().getByRole('button', {name: '取消', exact: true}).click();
    } finally { await worker.evaluate(() => { chrome.storage.local.set = globalThis.testOriginalSet; delete globalThis.testOriginalSet; }); }
  });
  await check('Backup downloads, invalid import is atomic, merge skips duplicate URLs', async () => {
    const [download] = await Promise.all([manager.waitForEvent('download'), manager.getByRole('button', {name: '导出备份', exact: true}).click()]); await download.saveAs(path.join(out, 'ui-backup.json'));
    const backup = validateData(JSON.parse(await readFile(path.join(out, 'ui-backup.json'), 'utf8'))); const before = await state();
    await manager.locator('#import-file').setInputFiles({name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"schemaVersion":1}')}); await manager.locator('#status').filter({hasText: '数据缺少'}).waitFor(); assert.deepEqual(await state(), before);
    backup.bookmarks.push(bookmark({id: backup.bookmarks[0].id + '-collision', title: '合并新增', url: 'https://chatgpt.com/c/import-unique'}));
    await manager.getByRole('button', {name: '导入备份', exact: true}).click(); await manager.locator('#import-file').setInputFiles({name: 'merge.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup))});
    await currentDialog().getByRole('button', {name: '确认导入', exact: true}).click(); await count(before.bookmarks.length + 1);
    assert.equal((await state()).bookmarks[0].title, before.bookmarks[0].title);
  });
  await check('Replace import requires confirmation and restores complete metadata', async () => {
    const imported = largeFixture(12); await manager.getByRole('button', {name: '导入备份', exact: true}).click(); await manager.locator('#import-file').setInputFiles({name: 'replace.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported))});
    await currentDialog().getByLabel('导入方式').selectOption('replace'); await currentDialog().getByRole('button', {name: '确认导入', exact: true}).click(); await currentDialog().locator('.dialog-error').filter({hasText: '勾选确认'}).waitFor();
    await currentDialog().getByRole('checkbox').check(); await currentDialog().getByRole('button', {name: '确认导入', exact: true}).click(); await count(12); assert.deepEqual((await state()).bookmarks, imported.bookmarks);
  });
  await check('Light/dark manager, native popup and narrow layout render without overflow', async () => {
    await manager.bringToFront(); await command(manager, {kind: 'settings.patch', patch: {theme: 'light'}}); await manager.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await manager.screenshot({path: 'docs/screenshots/manager-light.png'});
    assert.equal(await manager.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await synthetic.goto('https://chatgpt.com/g/g-p-test-0/project'); const popup = await openNativePopup(context, session, id, synthetic); await popup.screenshot(path.join(root, 'docs/screenshots/popup-light.png')); await popup.close();
    await manager.bringToFront(); await command(manager, {kind: 'settings.patch', patch: {theme: 'dark'}}); await manager.waitForFunction(() => document.documentElement.dataset.theme === 'dark'); await manager.screenshot({path: 'docs/screenshots/manager-dark.png'});
    const darkPopup = await openNativePopup(context, session, id, synthetic); await darkPopup.screenshot(path.join(root, 'docs/screenshots/popup-dark.png')); await darkPopup.close();
    await manager.setViewportSize({width: 600, height: 900}); assert.equal(await manager.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await manager.screenshot({path: path.join(out, 'manager-narrow.png')}); await manager.setViewportSize({width: 1280, height: 900});
    await command(manager, {kind: 'settings.patch', patch: {theme: 'light'}});
  });
  await check('Corrupt storage blocks writes, raw export and confirmed recovery retain originals', async () => {
    const before = await state(); await seed({schemaVersion: 999, retained: 'synthetic corrupted state'}); await manager.locator('#recovery').waitFor({state: 'visible'});
    const [download] = await Promise.all([manager.waitForEvent('download'), manager.getByRole('button', {name: '导出原始数据', exact: true}).click()]); await download.saveAs(path.join(out, 'raw-recovery.json')); assert.equal(JSON.parse(await readFile(path.join(out, 'raw-recovery.json'), 'utf8')).navigatorState.retained, 'synthetic corrupted state');
    await manager.getByRole('button', {name: '从有效备份恢复', exact: true}).click(); await manager.locator('#import-file').setInputFiles({name: 'valid.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(before))}); await currentDialog().getByRole('checkbox').check(); await currentDialog().getByRole('button', {name: '恢复收藏', exact: true}).click(); await count(12);
    assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get('navigatorRecovery')).navigatorRecovery.original.navigatorState.schemaVersion), 999);
  });
  await check('1000-record performance: native startup, search, filters, expansion, drag, save and JSON', async () => {
    const samples = {popupStartup: [], popupSearch: [], popupFilter: [], folderToggle: [], dragReorder: [], save: [], jsonExport: [], jsonReplaceImport: []};
    for (let run = 0; run < 5; run++) {
      console.log(`Performance run ${run + 1}/5`);
      const fixture = largeFixture(1000); fixture.revision = 10000 + run * 100; fixture.settings.theme = 'light'; await seed(fixture); await waitUntil(async () => (await manager.locator('tbody tr').count()) === 1000, '1000 manager rows');
      let start = performance.now(); const popup = await openNativePopup(context, session, id, synthetic); samples.popupStartup.push(performance.now() - start);
      start = performance.now(); await popup.fill('#search', '研究笔记 999'); assert.equal(await popup.evaluate("document.querySelectorAll('[data-open-id]').length"), 1); samples.popupSearch.push(performance.now() - start);
      await popup.fill('#search', ''); start = performance.now(); await popup.evaluate("[...document.querySelectorAll('#filters button')].find(b=>b.textContent==='项目').click()"); await waitUntil(() => popup.evaluate("document.querySelectorAll('[data-open-id]').length===334"), '334 project results'); samples.popupFilter.push(performance.now() - start);
      await popup.evaluate("document.querySelector('#filters button').click()"); await waitUntil(() => popup.evaluate("Boolean(document.querySelector('[data-folder-id=work]'))"), 'folder view');
      start = performance.now(); await popup.click('[data-folder-id=work] .folder-toggle'); await waitUntil(() => popup.evaluate("document.querySelector('[data-folder-id=work] .folder-toggle').getAttribute('aria-expanded')==='false'"), 'folder collapsed'); samples.folderToggle.push(performance.now() - start); await popup.close();
      await manager.bringToFront(); const rows = manager.locator('tbody tr');
      await manager.evaluate(() => { globalThis.testDragEvents = []; for (const type of ['dragstart', 'drop', 'dragend']) document.addEventListener(type, event => globalThis.testDragEvents.push({type, row: event.target.closest('tr')?.dataset.bookmarkId, types: [...event.dataTransfer.types]}), {capture: true, once: true}); });
      const second = await rows.nth(1).getAttribute('data-bookmark-id'); const first = await rows.nth(0).getAttribute('data-bookmark-id');
      start = performance.now(); await rows.nth(1).dragTo(rows.nth(0));
      try { await waitUntil(() => worker.evaluate(async ({first, second}) => { const b = (await chrome.storage.local.get('navigatorState')).navigatorState.bookmarks; return b.find(x => x.id === second).folderId === b.find(x => x.id === first).folderId && b.find(x => x.id === second).order < b.find(x => x.id === first).order; }, {first, second}), '1000 drag'); }
      catch (error) { report.dragDiagnostic = {run, first, second, events: await manager.evaluate(() => globalThis.testDragEvents), records: (await state()).bookmarks.filter(b => [first, second].includes(b.id)), status: await manager.locator('#status').innerText()}; throw error; }
      samples.dragReorder.push(performance.now() - start);
      start = performance.now(); await command(manager, {kind: 'bookmark.save', bookmark: {title: '性能测试实际保存', url: `https://chatgpt.com/c/perf-${run}`, type: 'conversation', folderId: 'inbox', tags: [], starred: false}}); await count(1001); samples.save.push(performance.now() - start);
      start = performance.now(); const json = await manager.evaluate(async () => { const {exportBackup} = await import('../lib/model.js'); const reply = await chrome.runtime.sendMessage({action: 'read'}); if (!reply.ok) throw new Error(reply.message); return exportBackup(reply.value); }); assert.equal(JSON.parse(json).bookmarks.length, 1001); samples.jsonExport.push(performance.now() - start);
      start = performance.now(); const latest = await state(); await command(manager, {kind: 'import', mode: 'replace', data: fixture, expectedRevision: latest.revision}); await count(1000); samples.jsonReplaceImport.push(performance.now() - start);
    }
    for (const [name, values] of Object.entries(samples)) { const sorted = [...values].sort((a, b) => a - b); report.performance[name] = {unit: 'ms', runs: 5, median: +sorted[2].toFixed(2), min: +sorted[0].toFixed(2), max: +sorted.at(-1).toFixed(2), samples: values.map(x => +x.toFixed(2))}; }
    report.performance.notes = 'End-to-end browser automation wall time, including CDP/Playwright roundtrips and repaint/storage waits; not a pure rendering benchmark. Shared workstation load uncontrolled. No speedup comparison or guaranteed latency claimed. Fixture has 1000 records and 6 folders; deep-folder behavior is tested separately.';
  });
  await check('Browser restart preserves data; runtime reload keeps V1 schema intact', async () => {
    // Session restore starts before a new context can install request routes.
    // Keep only local test pages in the isolated browser's restored session.
    for (const page of context.pages()) if (/^https?:/u.test(page.url())) await page.close();
    const before = await state(); await context.close(); context = await chromium.launchPersistentContext(profile, options);
    assert.ok(context.pages().every(page => !/^https?:/u.test(page.url())), 'isolated restart must not restore external pages before routes');
    await attach(); manager = await managerPage();
    assert.deepEqual(await state(), before);
    // Normal reload uses Chrome's real extension lifecycle, not a store mock.
    const reloadStarted = worker.evaluate(() => chrome.runtime.reload()).catch(() => {}); await reloadStarted;
    await waitUntil(() => !context.serviceWorkers().includes(worker), 'old worker stopped by extension reload');
    await waitUntil(async () => (await session.send('Extensions.getExtensions')).extensions.some(extension => extension.id === id && extension.enabled), 'extension enabled after reload');
    manager = await managerPage(); await manager.locator('#collection-count').filter({hasText: '1000 条收藏'}).waitFor();
    await waitUntil(() => context.serviceWorkers().some(w => w.url().includes(id) && w !== worker), 'worker after extension reload'); worker = context.serviceWorkers().find(w => w.url().includes(id));
    assert.deepEqual(await state(), before);
    report.lifecycle = 'Browser process restart and same-version extension reload passed; an actual future-version upgrade remains manual.';
  });
  await check('No unhandled page exceptions or extension-origin external resource requests', async () => { assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []); });
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL'; report.failure = error.stack; console.error(error);
  if (manager && !manager.isClosed()) await manager.screenshot({path: path.join(out, 'failure.png')}).catch(() => {});
  process.exitCode = 1;
} finally {
  await writeFile(path.join(out, 'browser-results.json'), JSON.stringify(report, null, 2));
  if (context) await context.close();
  console.log(`Results: ${path.join(out, 'browser-results.json')}`);
}
