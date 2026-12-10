import {chromium} from 'playwright';
import {cp, mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {largeFixture} from './fixtures.js';

const root = process.cwd(); const base = path.join(root, `output/playwright/upgrade-${Date.now()}`);
const extension = path.join(base, 'extension'); const profile = path.join(base, 'profile');
await mkdir(extension, {recursive: true});
for (const name of ['src', 'assets', 'manifest.json']) await cp(path.join(root, name), path.join(extension, name), {recursive: true});
const options = {executablePath: process.env.NAVIGATOR_CHROMIUM ?? path.join(root, '.browsers/chromium-1255/chrome-win64/chrome.exe'), channel: 'chromium', headless: true, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]};
let context;
try {
  context = await chromium.launchPersistentContext(profile, options);
  let worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker'); const oldId = new URL(worker.url()).hostname;
  const data = largeFixture(1000); data.settings.theme = 'dark';
  await worker.evaluate(async data => chrome.storage.local.set({navigatorState: data}), data); await context.close();
  const manifestPath = path.join(extension, 'manifest.json'); const manifest = JSON.parse(await readFile(manifestPath, 'utf8')); const previousVersion = manifest.version;
  const parts = previousVersion.split('.').map(Number); parts[parts.length - 1] += 1; const testVersion = parts.join('.');
  manifest.version = testVersion; await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  context = await chromium.launchPersistentContext(profile, options); worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  assert.equal(new URL(worker.url()).hostname, oldId); assert.equal(await worker.evaluate(() => chrome.runtime.getManifest().version), testVersion);
  assert.deepEqual(await worker.evaluate(async () => (await chrome.storage.local.get('navigatorState')).navigatorState), data);
  const page = await context.newPage(); await page.goto(`chrome-extension://${oldId}/src/manager/index.html`); await page.locator('#collection-count').filter({hasText: '1000 条收藏'}).waitFor(); await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  const result = {result: 'PASS', previousVersion, testVersion, schemaVersion: 1, records: 1000, method: 'same code and schema, manifest-only version change in isolated extension copy; same loading path/profile; browser process restart', limitation: 'does not verify future code changes or future schema migrations'};
  await writeFile('output/playwright/upgrade.json', JSON.stringify(result, null, 2)); console.log(JSON.stringify(result, null, 2));
} finally { if (context) await context.close(); }
