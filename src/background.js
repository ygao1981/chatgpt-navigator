import {createStore} from './lib/store.js';
import {NavigatorError, isChatGPTUrl, parseChatGPTUrl} from './lib/url-parser.js';
import {installToolbar} from './lib/toolbar.js';

installToolbar(chrome);
const store = createStore(chrome.storage.local);
async function handle(message) {
  switch (message.action) {
    case 'read': return store.read();
    case 'raw': return store.raw();
    case 'write': {
      const {data, result} = await store.write(message.command);
      return {revision: data.revision, result};
    }
    case 'recover': return store.recover(message.data);
    case 'open': {
      const data = await store.read();
      const b = data.bookmarks.find(x => x.id === message.id);
      if (!b) throw new NavigatorError('这条收藏已被删除，请刷新后重试。');
      const {url} = parseChatGPTUrl(b.url);
      const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
      if (!message.newTab && data.settings.openMode === 'current-tab' && tab?.id !== undefined && isChatGPTUrl(tab.url)) {
        await chrome.tabs.update(tab.id, {url});
      } else await chrome.tabs.create({url});
      try { await store.write({kind: 'bookmark.opened', id: b.id}); return {warning: null}; }
      catch { return {warning: '页面已打开，但最近访问未能保存。请检查本地存储后重试。'}; }
    }
    case 'manager': await chrome.tabs.create({url: chrome.runtime.getURL('src/manager/index.html')}); return null;
    case 'shortcuts': await chrome.tabs.create({url: 'chrome://extensions/shortcuts'}); return null;
    default: throw new NavigatorError('不支持的操作。');
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const root = chrome.runtime.getURL('');
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(root)) return false;
  handle(message).then(value => sendResponse({ok: true, value})).catch(error => {
    const known = error instanceof NavigatorError;
    const quota = /quota|QUOTA_BYTES/iu.test(error?.message ?? '');
    sendResponse({ok: false, code: known ? error.code : quota ? 'quota' : 'storage', message: known ? error.message : quota ? '本地存储空间不足。请先导出备份，再整理不需要的收藏。' : '操作未能完成。请关闭后重新打开扩展；若仍失败，请先导出备份。'});
  });
  return true;
});
