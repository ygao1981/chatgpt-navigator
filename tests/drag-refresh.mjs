import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
import {largeFixture} from './fixtures.js';

const root = process.cwd();
const context = await chromium.launchPersistentContext(path.join(root, `output/playwright/drag-refresh-${Date.now()}`), {executablePath: process.env.NAVIGATOR_CHROMIUM ?? path.join(root, '.browsers/chromium-1255/chrome-win64/chrome.exe'), channel: 'chromium', headless: true, args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`]});
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker'); const id = new URL(worker.url()).hostname;
  await worker.evaluate(async data => chrome.storage.local.set({navigatorState: data}), largeFixture(1000));
  const page = await context.newPage(); await page.goto(`chrome-extension://${id}/src/manager/index.html`); await page.locator('tbody tr').nth(999).waitFor();
  const source = page.locator('tbody tr').nth(1); const originalNode = await source.elementHandle(); const transfer = await page.evaluateHandle(() => new DataTransfer());
  await source.dispatchEvent('dragstart', {dataTransfer: transfer});
  const next = await page.evaluate(async () => chrome.runtime.sendMessage({action: 'write', command: {kind: 'bookmark.save', expectedUpdatedAt: '2026-12-10T02:00:00.000Z', bookmark: {id:'b-1',title:'拖拽中的同步修改',url:'https://chatgpt.com/c/test-1',type:'conversation',folderId:'key',tags:['开发','Research'],starred:true}}})); assert.equal(next.ok, true);
  await page.waitForFunction(revision => document.documentElement.dataset.revision === String(revision), next.value.revision);
  assert.equal(await originalNode.evaluate(node => node.isConnected), true, 'storage refresh must retain the source DOM node during a drag');
  await originalNode.dispatchEvent('dragend', {dataTransfer: transfer}); await page.getByRole('button', {name: '拖拽中的同步修改\nhttps://chatgpt.com/c/test-1', exact: true}).waitFor();
  console.log('PASS: concurrent storage refresh retains active drag DOM and renders after dragend.');
} finally { await context.close(); }
