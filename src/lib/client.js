import {STATE_KEY} from './model.js';

export async function request(action, payload = {}) {
  let response;
  try { response = await chrome.runtime.sendMessage({action, ...payload}); }
  catch { throw new Error('无法连接扩展后台。请重新打开扩展；更新扩展后请刷新管理页。'); }
  if (!response?.ok) {
    const error = new Error(response?.message ?? '扩展没有完成操作，请重新打开后重试。');
    error.code = response?.code; throw error;
  }
  return response.value;
}
export const readData = () => request('read');
export const writeCommand = command => request('write', {command});
export function subscribe(onChange) {
  const listener = (changes, area) => { if (area === 'local' && Object.hasOwn(changes, STATE_KEY)) onChange(); };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
