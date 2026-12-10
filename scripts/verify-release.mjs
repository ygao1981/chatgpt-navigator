import {chromium} from 'playwright';
import {readFile, readdir, stat, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd(); const {version} = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
const release = path.join(root, `release/ChatGPT-Navigator-v${version}`);
async function files(directory) { const result = []; for (const name of await readdir(directory)) { const full = path.join(directory, name); if ((await stat(full)).isDirectory()) result.push(...await files(full)); else result.push(full); } return result; }
const shipped = await files(release);
for (const full of shipped) {
  const relative = path.relative(release, full);
  assert.doesNotMatch(relative, /(?:^|[\\/])(?:node_modules|\.git|\.browsers|\.npm-cache|output)(?:[\\/]|$)/u);
  assert.deepEqual(await readFile(full), await readFile(path.join(root, relative)), `Packaged file differs: ${relative}`);
}
const context = await chromium.launchPersistentContext(path.join(root, `output/playwright/release-smoke-${Date.now()}`), {executablePath: process.env.NAVIGATOR_CHROMIUM ?? path.join(root, '.browsers/chromium-1255/chrome-win64/chrome.exe'), channel: 'chromium', headless: true, args: [`--disable-extensions-except=${release}`, `--load-extension=${release}`]});
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker'); const id = new URL(worker.url()).hostname;
  const page = await context.newPage(); const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(`chrome-extension://${id}/src/manager/index.html`); await page.locator('#collection-count').filter({hasText: '0 条收藏'}).waitFor();
  await page.getByRole('button', {name: '添加收藏', exact: true}).click();
  const form = page.locator('dialog[open]'); await form.getByLabel('收藏名称', {exact: true}).fill('发布包隔离测试'); await form.getByLabel('ChatGPT 链接', {exact: true}).fill('https://chatgpt.com/c/release-smoke'); await form.getByRole('combobox', {name: '页面类型', exact: false}).selectOption('conversation'); await form.getByRole('button', {name: '保存', exact: true}).click();
  await page.locator('#collection-count').filter({hasText: '1 条收藏'}).waitFor(); assert.deepEqual(errors, []);
  const zip = path.join(root, `release/ChatGPT-Navigator-v${version}.zip`);
  const result = {result: 'PASS', files: shipped.length, chromium: context.browser().version(), sha256: createHash('sha256').update(await readFile(zip)).digest('hex'), checks: ['all shipped files byte-identical to source', 'excluded caches and profiles', 'packaged MV3 loads in independent browser profile', 'empty state and manual bookmark persisted', 'no page exceptions']};
  await writeFile('release/VERIFICATION.json', JSON.stringify(result, null, 2)); console.log(JSON.stringify(result, null, 2));
} finally { await context.close(); }
