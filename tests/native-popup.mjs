import {writeFile} from 'node:fs/promises';

export async function waitUntil(work, label, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await work()) return;
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  throw new Error(`Timed out: ${label}`);
}

// Playwright pauses Chrome extension popups as "other" targets. Resume and drive
// that native target through a second CDP session; do not replace it with a tab.
export async function openNativePopup(context, browserSession, extensionId, page) {
  await page.bringToFront();
  const before = new Set((await browserSession.send('Target.getTargets', {filter: [{}]})).targetInfos.map(t => t.targetId));
  const tab = (await browserSession.send('Target.getTargets', {filter: [{type: 'tab'}]})).targetInfos.find(t => t.url === page.url() && t.embedderData?.tabActive);
  if (!tab) throw new Error('Active test tab target not found');
  await browserSession.send('Extensions.triggerAction', {id: extensionId, targetId: tab.targetId});
  let target;
  await waitUntil(async () => {
    target = (await browserSession.send('Target.getTargets', {filter: [{}]})).targetInfos.find(t => !before.has(t.targetId) && (t.type === 'other' || (t.type === 'page' && t.url.includes('/popup/'))));
    return Boolean(target);
  }, 'native popup target');
  const {sessionId} = await browserSession.send('Target.attachToTarget', {targetId: target.targetId, flatten: false});
  let nextId = 0; const pending = new Map();
  const listener = event => {
    if (event.sessionId !== sessionId) return;
    const message = JSON.parse(event.message);
    if (!message.id) return;
    const promise = pending.get(message.id); if (!promise) return;
    pending.delete(message.id); clearTimeout(promise.timer);
    if (message.error) promise.reject(new Error(message.error.message)); else promise.resolve(message.result);
  };
  browserSession.on('Target.receivedMessageFromTarget', listener);
  async function send(method, params = {}) {
    const id = ++nextId;
    const promise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 10000);
      pending.set(id, {resolve, reject, timer});
    });
    try { await browserSession.send('Target.sendMessageToTarget', {sessionId, message: JSON.stringify({id, method, params})}); }
    catch (error) { const entry = pending.get(id); clearTimeout(entry.timer); pending.delete(id); entry.reject(error); }
    return promise;
  }
  async function evaluate(expression) {
    const response = await send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  }
  await send('Runtime.runIfWaitingForDebugger'); await send('Page.enable'); await send('Runtime.enable');
  await waitUntil(() => evaluate("Boolean(document.readyState === 'complete' && document.querySelector('#search') && !document.querySelector('#navigation')?.textContent.includes('正在读取'))"), 'native popup fully loaded');
  return {
    targetId: target.targetId, evaluate, send,
    click: selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`),
    fill: (selector, value) => evaluate(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});n.value=${JSON.stringify(value)};n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));})()`),
    key: async key => {
      const code = {ArrowDown: 40, ArrowUp: 38, Enter: 13, Escape: 27}[key];
      await send('Input.dispatchKeyEvent', {type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, ...(key === 'Enter' ? {text: '\r'} : {})});
      try { await send('Input.dispatchKeyEvent', {type: 'keyUp', key, code: key, windowsVirtualKeyCode: code}); }
      catch (error) { if (!['Enter', 'Escape'].includes(key)) throw error; }
    },
    screenshot: async path => {
      await send('Page.bringToFront');
      await evaluate('document.fonts.ready.then(()=>true)');
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const shot = await send('Page.captureScreenshot'); await writeFile(path, Buffer.from(shot.data, 'base64')); return;
        } catch (error) {
          if (attempt === 2) throw error;
          await evaluate('new Promise(resolve=>setTimeout(resolve,100))');
        }
      }
    },
    close: async () => { browserSession.off('Target.receivedMessageFromTarget', listener); await browserSession.send('Target.closeTarget', {targetId: target.targetId}); }
  };
}
