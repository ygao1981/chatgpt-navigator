import {chromium} from 'playwright';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {largeFixture} from './fixtures.js';

const root = process.cwd();
const context = await chromium.launchPersistentContext(path.join(root, `output/playwright/perf-probe-${Date.now()}`), {executablePath: path.join(root, '.browsers/chromium-1255/chrome-win64/chrome.exe'), channel: 'chromium', headless: true, args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`]});
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker'); const id = new URL(worker.url()).hostname;
  await worker.evaluate(async data => chrome.storage.local.set({navigatorState: data}), largeFixture(1000));
  const page = await context.newPage(); await page.goto(`chrome-extension://${id}/src/manager/index.html`); await page.locator('tbody tr').nth(999).waitFor();
  const cdp = await context.newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Performance.enable');
  const before = (await cdp.send('Performance.getMetrics')).metrics; await cdp.send('Profiler.start');
  const start = Date.now();
  await page.evaluate(async () => { const r = await chrome.runtime.sendMessage({action:'write',command:{kind:'settings.patch',patch:{theme:'dark'}}}); if(!r.ok) throw new Error(r.message); });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  const elapsed = Date.now()-start; const {profile} = await cdp.send('Profiler.stop'); const after = (await cdp.send('Performance.getMetrics')).metrics;
  await writeFile('output/playwright/manager-settings.cpuprofile', JSON.stringify(profile));
  const sampled = profile.nodes.filter(n=>n.hitCount).sort((a,b)=>b.hitCount-a.hitCount).slice(0,15).map(n=>({fn:n.callFrame.functionName,url:n.callFrame.url.split('/').slice(-2).join('/'),samples:n.hitCount}));
  const metrics = Object.fromEntries(after.filter(m=>['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration'].includes(m.name)).map(m=>[m.name,m.value-before.find(x=>x.name===m.name).value]));
  const result = {diagnosticOnly:true,elapsedWithProfilerMs:elapsed,metrics,sampled}; await writeFile('output/playwright/perf-diagnostic.json', JSON.stringify(result,null,2)); console.log(JSON.stringify(result,null,2));
} finally { await context.close(); }
