export class NavigatorError extends Error {
  constructor(message, code = 'invalid') { super(message); this.name = 'NavigatorError'; this.code = code; }
}

export const TYPES = Object.freeze({
  project: '项目', conversation: '对话', 'project-conversation': '项目内对话', gpt: '自定义 GPT'
});

export function parseChatGPTUrl(value) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f\\]/u.test(value) || / /u.test(value.trim())) {
    throw new NavigatorError('请输入完整的 ChatGPT HTTPS 链接，链接中不能包含空格或控制字符。');
  }
  let url;
  try { url = new URL(value.trim()); }
  catch { throw new NavigatorError('链接格式不正确，请从浏览器地址栏复制完整链接。'); }
  if (url.protocol !== 'https:' || url.hostname !== 'chatgpt.com' || url.port || url.username || url.password) {
    throw new NavigatorError('仅支持 https://chatgpt.com 的链接，不能包含账号密码或自定义端口。');
  }
  const path = url.pathname;
  let type = null;
  if (/^\/g\/g-p-[^/]+\/c\/[^/]+\/?$/u.test(path)) type = 'project-conversation';
  else if (/^\/g\/g-p-[^/]+\/project\/?$/u.test(path)) type = 'project';
  else if (/^\/c\/[^/]+\/?$/u.test(path)) type = 'conversation';
  else if (/^\/g\/g-(?!p-)[^/]+\/?$/u.test(path)) type = 'gpt';
  return {url: url.href, type};
}

export function isChatGPTUrl(value) {
  try { parseChatGPTUrl(value); return true; } catch { return false; }
}
