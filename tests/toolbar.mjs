import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fixture} from './fixtures.js';

// Use a raw browser connection: never auto-attach or pause a popup target.
const root = process.cwd(); const out = path.join(root, 'output/playwright');
const profile = path.join(out, `toolbar-profile-${Date.now()}`);
const headless = process.env.NAVIGATOR_HEADLESS === '1';
await mkdir(profile, {recursive: true});
const processHandle = spawn(process.env.NAVIGATOR_CHROMIUM ?? path.join(root, '.browsers/chromium-1255/chrome-win64/chrome.exe'), [
  `--user-data-dir=${profile}`, `--load-extension=${root}`, `--disable-extensions-except=${root}`,
  ...(headless ? ['--headless=new', '--screen-info={1600x1200 devicePixelRatio=1.0}'] : []),
  '--remote-debugging-port=0', '--enable-unsafe-extension-debugging', '--no-first-run',
  '--no-default-browser-check', '--disable-background-networking', '--window-size=1280,1000', 'about:blank'
], {stdio: 'ignore'});
let socket; let launchError; const targetEvents = []; processHandle.on('error', error => {launchError = error;});
const pending = new Map(); let nextId = 0;
const report = {date: new Date().toISOString(), profile: path.relative(root, profile), headless, tests: [], limitations: ['CDP action trigger, not a physical mouse click', 'isolated Chrome for Testing, not the user Chrome profile']};
async function until(read, label, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (launchError) throw launchError;
    const result = await read(); if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out: ${label}`);
}
function send(method, params = {}, sessionId) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {pending.delete(id); reject(new Error(`CDP timeout: ${method}`));}, 10000);
    pending.set(id, {resolve, reject, timer});
    socket.send(JSON.stringify({id, method, params, ...(sessionId ? {sessionId} : {})}));
  });
}
async function evaluate(sessionId, expression) {
  const result = await send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true}, sessionId);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}
async function check(name, work) {
  try {await work(); report.tests.push({name, status: 'PASS'}); console.log(`PASS ${name}`);}
  catch (error) {report.tests.push({name, status: 'FAIL', error: error.message}); throw error;}
}
const targets = async () => (await send('Target.getTargets', {filter: [{}]})).targetInfos;
try {
  const endpoint = await until(async () => {
    try {const [port, suffix] = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\r?\n/u); return `ws://127.0.0.1:${port}${suffix}`;}
    catch (error) {if (error.code === 'ENOENT') return null; throw error;}
  }, 'isolated browser endpoint', 30000);
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => {socket.onopen = resolve; socket.onerror = reject;});
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (!message.id && message.method?.startsWith('Target.')) targetEvents.push(message);
    const item = pending.get(message.id); if (!item) return;
    pending.delete(message.id); clearTimeout(item.timer);
    if (message.error) item.reject(new Error(JSON.stringify(message.error))); else item.resolve(message.result);
  };
  report.chromium = (await send('Browser.getVersion')).product;
  await send('Target.setDiscoverTargets', {discover: true, filter: [{}]});
  const worker = await until(async () => (await targets()).find(t => t.type === 'service_worker' && t.url.endsWith('/src/background.js')), 'extension worker');
  const id = new URL(worker.url).hostname; const popupUrl = `chrome-extension://${id}/src/popup/index.html`;
  const {sessionId: workerSession} = await send('Target.attachToTarget', {targetId: worker.targetId, flatten: true});
  const run = expression => evaluate(workerSession, expression);
  await until(() => run('typeof chrome === "object" && Boolean(chrome.action)'), 'extension runtime');
  report.version = await run('chrome.runtime.getManifest().version');
  const tab = (await targets()).find(t => t.type === 'tab' && t.url === 'about:blank' && t.embedderData?.tabActive);
  assert.ok(tab, 'active isolated tab');
  const mainPage = (await targets()).find(t => t.type === 'page' && t.url === 'about:blank');
  assert.ok(mainPage, 'isolated page target');
  const {sessionId: pageSession} = await send('Target.attachToTarget', {targetId: mainPage.targetId, flatten: true});
  const [active] = await run('chrome.tabs.query({active:true,currentWindow:true})');
  const data = fixture();
  await run(`chrome.storage.local.set({navigatorState:${JSON.stringify(data)}})`);
  async function open() {
    await send('Page.bringToFront', {}, pageSession);
    const before = new Set((await targets()).map(t => t.targetId));
    await send('Extensions.triggerAction', {id, targetId: tab.targetId});
    const target = await until(async () => (await targets()).find(t => !before.has(t.targetId) && t.url === popupUrl), 'toolbar click must create the native popup');
    const {sessionId} = await send('Target.attachToTarget', {targetId: target.targetId, flatten: true});
    const visible = await until(async () => {
      const state = await evaluate(sessionId, '({ready:document.readyState,body:document.body?.innerText,focus:document.activeElement?.id,width:innerWidth,height:innerHeight})');
      return state?.ready === 'complete' && state.body?.includes('管理收藏') && !state.body.includes('正在读取') && state;
    }, 'native popup must finish loading without debugger resume');
    assert.deepEqual({width: visible.width, height: visible.height}, {width: 420, height: 560});
    assert.equal(visible.focus, 'search');
    return {target, sessionId};
  }
  async function close(popup) {
    await send('Target.closeTarget', {targetId: popup.target.targetId});
    await until(async () => !(await targets()).some(t => t.targetId === popup.target.targetId), 'old popup closed');
  }
  await check('normal toolbar action renders without debugger resume', async () => {
    const popup = await open(); await close(popup);
  });
  await check('all icons render their geometry without external resource dependencies', async () => {
    const popup = await open(); const source = await readFile(path.join(root, 'assets/icons/symbols.svg'), 'utf8');
    const icons = await evaluate(popup.sessionId, `(async()=>{
      const {icon}=await import('../lib/ui.js');
      const source=new DOMParser().parseFromString(${JSON.stringify(source)},'image/svg+xml');
      const shape=n=>({tag:n.localName,attributes:Object.fromEntries([...n.attributes].map(a=>[a.name,a.value]).sort((a,b)=>a[0].localeCompare(b[0])))});
      return [...source.querySelectorAll('symbol')].map(symbol=>{
        const rendered=icon(symbol.id);
        return {name:symbol.id,expected:[...symbol.children].map(shape),actual:[...rendered.children].map(shape),resources:[...rendered.querySelectorAll('[href],[src]')].map(n=>n.getAttribute('href')??n.getAttribute('src'))};
      });
    })()`);
    assert.equal(icons.length, 27);
    for (const icon of icons) {assert.deepEqual(icon.resources, [], `${icon.name}: icon must not wait for another resource`); assert.deepEqual(icon.actual, icon.expected, `${icon.name}: geometry must match`);}
    await close(popup);
  });
  await check('missing global popup binding recovers on the same action click', async () => {
    await run("chrome.action.setPopup({popup:''})");
    assert.equal(await run('chrome.action.getPopup({})'), '');
    const popup = await open();
    assert.equal(await run('chrome.action.getPopup({})'), popupUrl);
    await close(popup);
  });
  await check('missing per-tab binding recovers without creating a navigation tab', async () => {
    const before = (await run('chrome.tabs.query({})')).length;
    await run(`chrome.action.setPopup({tabId:${active.id},popup:''})`);
    assert.equal(await run(`chrome.action.getPopup({tabId:${active.id}})`), '');
    const popup = await open();
    assert.equal(await run(`chrome.action.getPopup({tabId:${active.id}})`), popupUrl);
    assert.equal((await run('chrome.tabs.query({})')).length, before);
    const screenshot = await send('Page.captureScreenshot', {}, popup.sessionId);
    await writeFile(path.join(out, 'toolbar-recovery.png'), Buffer.from(screenshot.data, 'base64'));
    await close(popup);
  });
  await check('toolbar recovery preserves all bookmarks and settings', async () => {
    assert.deepEqual(await run("chrome.storage.local.get('navigatorState').then(x=>x.navigatorState)"), data);
    assert.deepEqual((await run('chrome.permissions.getAll()')).permissions.sort(), ['activeTab', 'storage']);
  });
} finally {
  await writeFile(path.join(out, 'toolbar.json'), JSON.stringify(report, null, 2));
  if (report.tests.some(t => t.status === 'FAIL')) await writeFile(path.join(out, 'toolbar-failure-targets.json'), JSON.stringify(targetEvents, null, 2));
  if (socket?.readyState === WebSocket.OPEN) {try {await send('Browser.close');} catch (error) {console.error(`Test browser close: ${error.message}`);} socket.close();}
  for (const item of pending.values()) {clearTimeout(item.timer); item.reject(new Error('Test browser closed'));}
  if (processHandle.exitCode === null) processHandle.kill();
}
