import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {writeFile, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {largeFixture} from './fixtures.js';
import {waitUntil} from './native-popup.mjs';

const root = process.cwd(); const results = [];
let page;
const context = await chromium.launchPersistentContext(path.join(root, `output/playwright/actions-${Date.now()}`), {executablePath: process.env.NAVIGATOR_CHROMIUM ?? path.join(root, '.browsers/chromium-1255/chrome-win64/chrome.exe'), channel: 'chromium', headless: true, args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`], viewport: {width: 1280, height: 900}});
async function check(name, work) { try { await work(); results.push({name, status: 'PASS'}); console.log(`PASS ${name}`); } catch (error) { results.push({name, status: 'FAIL', message: error.message}); throw error; } }
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker'); const id = new URL(worker.url()).hostname;
  const fixture = largeFixture(12); await worker.evaluate(async data => chrome.storage.local.set({navigatorState: data}), fixture);
  page = await context.newPage(); page.setDefaultTimeout(5000); await page.goto(`chrome-extension://${id}/src/manager/index.html`); await page.locator('tbody tr').nth(11).waitFor();
  const state = () => worker.evaluate(async () => (await chrome.storage.local.get('navigatorState')).navigatorState);
  const currentDialog = () => page.locator('dialog[open]').last();
  await check('Real Chrome quota rejection preserves both state and recovery keys', async () => {
    const before = await worker.evaluate(() => chrome.storage.local.get(null));
    const rejected = await worker.evaluate(async () => {
      try { await chrome.storage.local.set({navigatorState: {schemaVersion: 999}, navigatorRecovery: 'x'.repeat(11 * 1024 * 1024)}); return false; }
      catch (error) { return /quota/iu.test(error.message); }
    });
    assert.equal(rejected, true); assert.deepEqual(await worker.evaluate(() => chrome.storage.local.get(null)), before);
  });
  await check('Star toggles and independent drag sorting keep folder order intact', async () => {
    const before = await state(); const target = before.bookmarks[4]; await page.getByRole('button', {name: `添加星标：${target.title}`, exact: true}).click(); await waitUntil(async () => (await state()).bookmarks[4].starred, 'star added');
    await page.locator('#filters').getByRole('button', {name: '星标', exact: true}).click(); const rows = page.locator('tbody tr'); const first = await rows.first().getAttribute('data-bookmark-id'); const second = await rows.nth(1).getAttribute('data-bookmark-id');
    await rows.nth(1).dragTo(rows.first()); await waitUntil(async () => { const b = (await state()).bookmarks; return b.find(x => x.id === second).starOrder < b.find(x => x.id === first).starOrder; }, 'star reordered');
    assert.deepEqual((await state()).bookmarks.map(b => [b.id, b.order, b.folderId]), before.bookmarks.map(b => [b.id, b.order, b.folderId])); await page.locator('#filters').getByRole('button', {name: '全部', exact: true}).click();
  });
  await check('Tag manager rename and confirmed removal leave bookmarks intact', async () => {
    await page.getByRole('button', {name: '管理标签', exact: true}).click(); await currentDialog().getByRole('textbox', {name: '标签名称：工作', exact: true}).fill('已整理'); await currentDialog().getByRole('button', {name: '重命名标签：工作', exact: true}).click();
    await waitUntil(async () => (await state()).bookmarks.some(b => b.tags.includes('已整理')), 'tag renamed');
    await page.getByRole('button', {name: '管理标签', exact: true}).click(); await currentDialog().getByRole('button', {name: '删除标签：已整理', exact: true}).click(); await currentDialog().getByRole('button', {name: '确认删除', exact: true}).click();
    await waitUntil(async () => (await state()).bookmarks.every(b => !b.tags.includes('已整理')), 'tag removed'); assert.equal((await state()).bookmarks.length, 12);
  });
  await check('Settings persist theme, open mode and system theme selection', async () => {
    await page.getByRole('button', {name: '设置', exact: true}).click(); await currentDialog().getByRole('combobox', {name: '外观', exact: true}).selectOption('dark'); await currentDialog().getByRole('combobox', {name: '默认打开方式', exact: false}).selectOption('new-tab'); await currentDialog().getByRole('button', {name: '保存', exact: true}).click(); await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    assert.equal((await state()).settings.openMode, 'new-tab');
    await page.getByRole('button', {name: '设置', exact: true}).click(); await currentDialog().getByRole('combobox', {name: '外观', exact: true}).selectOption('system'); await currentDialog().getByRole('button', {name: '保存', exact: true}).click(); await waitUntil(async () => (await state()).settings.theme === 'system', 'system saved'); await page.emulateMedia({colorScheme: 'light'}); await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  });
  await check('Folder deletion can preserve contents in inbox or remove navigation records', async () => {
    await page.locator('[data-folder-id=work] .folder-name').click(); await page.getByRole('button', {name: '删除文件夹', exact: true}).click(); assert.equal(await currentDialog().getByRole('combobox', {name: '处理方式', exact: true}).inputValue(), 'move');
    await currentDialog().getByRole('button', {name: '确认删除文件夹', exact: true}).click(); await waitUntil(async () => !(await state()).folders.some(f => f.id === 'work'), 'folder deleted'); assert.equal((await state()).bookmarks.length, 12); assert.equal((await state()).bookmarks.filter(b => b.folderId === 'inbox').length, 3);
    await page.locator('[data-folder-id=key] .folder-name').click(); await page.getByRole('button', {name: '删除文件夹', exact: true}).click(); await currentDialog().getByRole('combobox', {name: '处理方式', exact: true}).selectOption('delete'); await currentDialog().getByRole('button', {name: '确认删除文件夹', exact: true}).click(); await waitUntil(async () => (await state()).bookmarks.length === 9, 'records deleted');
  });
  await check('Batch deletion can be cancelled, then requires explicit confirmation', async () => {
    await page.getByRole('checkbox', {name: '选择全部当前结果'}).check(); await page.getByRole('button', {name: '删除所选', exact: true}).click(); await currentDialog().getByRole('button', {name: '取消', exact: true}).click(); assert.equal((await state()).bookmarks.length, 9);
    await page.getByRole('button', {name: '删除所选', exact: true}).click(); await currentDialog().getByRole('button', {name: '确认删除', exact: true}).click(); await waitUntil(async () => (await state()).bookmarks.length === 0, 'batch deleted');
  });
} catch (error) { console.error(error); if (page) console.error(await page.locator('body').ariaSnapshot()); process.exitCode = 1; }
finally { await mkdir('output/playwright', {recursive: true}); await writeFile('output/playwright/manager-actions.json', JSON.stringify(results, null, 2)); await context.close(); }
