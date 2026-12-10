import test from 'node:test';
import assert from 'node:assert/strict';
import {installToolbar} from '../src/lib/toolbar.js';

function event() {
  const listeners = [];
  return {addListener: listener => listeners.push(listener), fire: (...args) => Promise.all(listeners.map(listener => listener(...args)))};
}
function platform() {
  const popups = new Map(); const enabled = new Map(); const titles = []; const opened = [];
  const api = {
    runtime: {getManifest: () => ({action: {default_popup: 'src/popup/index.html', default_title: 'ChatGPT Navigator'}}), onInstalled: event(), onStartup: event()},
    action: {
      onClicked: event(),
      setPopup: async ({tabId, popup}) => {popups.set(tabId, popup);},
      enable: async tabId => {enabled.set(tabId, true);},
      setTitle: async ({title}) => {titles.push(title);},
      openPopup: async options => {opened.push(options);}
    }
  };
  return {api, popups, enabled, titles, opened};
}

test('worker initialization restores the declared popup and enabled action', async () => {
  const p = platform(); p.enabled.set(undefined, false); p.popups.set(undefined, '');
  await installToolbar(p.api);
  assert.equal(p.popups.get(undefined), 'src/popup/index.html'); assert.equal(p.enabled.get(undefined), true);
  assert.deepEqual(p.opened, []); assert.deepEqual(p.titles, ['ChatGPT Navigator']);
});

test('installation and browser startup both restore the toolbar', async () => {
  const p = platform(); await installToolbar(p.api);
  for (const lifecycle of [p.api.runtime.onInstalled, p.api.runtime.onStartup]) {
    p.popups.set(undefined, ''); p.enabled.set(undefined, false);
    await lifecycle.fire();
    assert.equal(p.popups.get(undefined), 'src/popup/index.html'); assert.equal(p.enabled.get(undefined), true);
  }
  assert.deepEqual(p.opened, []);
});

test('unbound action click restores global and tab state and opens in the clicked window', async () => {
  const p = platform(); await installToolbar(p.api); p.popups.set(undefined, ''); p.popups.set(23, '');
  await p.api.action.onClicked.fire({id: 23, windowId: 8});
  assert.equal(p.popups.get(undefined), 'src/popup/index.html'); assert.equal(p.popups.get(23), 'src/popup/index.html');
  assert.equal(p.enabled.get(23), true); assert.deepEqual(p.opened, [{windowId: 8}]);
});

test('Chrome without openPopup retains the native binding and prompts another click', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const p = platform(); delete p.api.action.openPopup; await installToolbar(p.api);
  await p.api.action.onClicked.fire({id: 23, windowId: 8});
  assert.equal(p.popups.get(23), 'src/popup/index.html');
  assert.equal(p.titles.at(-1), '入口已恢复，请再次点击打开导航'); assert.equal(warn.mock.calls.length, 1);
});

test('rejected native open preserves the repaired binding and reports the failure', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const p = platform(); p.api.action.openPopup = async () => {throw new Error('No active browser window');};
  await installToolbar(p.api); await p.api.action.onClicked.fire({id: 23, windowId: 8});
  assert.equal(p.popups.get(23), 'src/popup/index.html'); assert.match(p.titles.at(-1), /再次点击/u);
  assert.equal(warn.mock.calls[0].arguments[1].message, 'No active browser window');
});

test('registration failure is reported and a later startup can retry', async t => {
  const error = t.mock.method(console, 'error', () => {});
  const p = platform(); const setPopup = p.api.action.setPopup;
  p.api.action.setPopup = async () => {throw new Error('Action API failure');};
  await installToolbar(p.api);
  assert.equal(error.mock.calls[0].arguments[1].message, 'Action API failure'); assert.deepEqual(p.opened, []);
  p.api.action.setPopup = setPopup; await p.api.runtime.onStartup.fire();
  assert.equal(p.popups.get(undefined), 'src/popup/index.html'); assert.equal(p.enabled.get(undefined), true);
});
