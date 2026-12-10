import {readExportRecords} from './export-reader.js';
import {parseChatGPTUrl} from './url-parser.js';

const safeId = value => typeof value === 'string' && /^[a-z\d][a-z\d_-]{0,127}$/iu.test(value);
const clean = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/gu, ' ').trim() : '';
const projectPattern = /^g-p-([a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})(?:-|$)/iu;
const projectId = value => typeof value === 'string' ? value.match(projectPattern)?.[1]?.toLowerCase() : undefined;

function instant(value) {
  if (value == null || value === '' || typeof value === 'boolean') return null;
  let milliseconds;
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?$/u.test(value))) {
    const number = Number(value);
    milliseconds = number < 1e11 ? number * 1000 : number;
  } else if (typeof value === 'string' && /^\d{4}-\d\d-\d\d(?:T.*(?:Z|[+-]\d\d:\d\d))?$/iu.test(value)) {
    milliseconds = Date.parse(value);
  }
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function sourceType(file) {
  // An account export can also contain unrelated products and uploaded files.
  const parts = (file.webkitRelativePath || '').split('/');
  if (parts.length > 1 && parts[0].toLowerCase() === 'codex') return null;
  const folders = parts.slice(1, -1);
  if (folders.some(part => !['chatgpt', 'conversations', 'projects'].includes(part.toLowerCase()))) return null;
  return /^(conversations|projects)(?:[-_]\d+)?\.json$/iu.exec(file.name)?.[1]?.toLowerCase();
}

// Match an unambiguous native ID across the short chat URL and a project slug.
// Explicit links with query parameters or fragments keep their full identity.
export function historyIdentity(url) {
  const {pathname, search, hash} = new URL(url);
  if (search || hash) return url;
  const chat = /^(?:\/g\/g-p-[^/]+)?\/c\/([a-z\d_-]+)\/?$/iu.exec(pathname);
  if (chat) return 'chat:' + chat[1];
  const project = /^\/g\/([^/]+)\/project\/?$/u.exec(pathname);
  const id = projectId(project?.[1]);
  return id ? 'project:' + id : url;
}

function metadata(record, projects) {
  const dates = {created: instant(record.create_time ?? record.created_at), updated: instant(record.update_time ?? record.updated_at)};
  let link;
  const address = record.url ?? record.href;
  if (address != null && address !== '') {
    try { link = parseChatGPTUrl(address); } catch { return null; }
    if (projects ? link.type !== 'project' : !['conversation', 'project-conversation'].includes(link.type)) return null;
  }
  const path = link && new URL(link.url).pathname.split('/');
  const pid = projectId(path?.[1] === 'g' ? path[2] : null) ??
    projectId(record.project_id) ?? projectId(record.gizmo_id) ?? (projects ? projectId(record.id) : null);
  if (projects) {
    if (!pid && !link) return null;
    return {...dates, pid, type: 'project', url: link?.url ?? `https://chatgpt.com/g/g-p-${pid}/project`,
      title: clean(record.name) || clean(record.title) || clean(record.project_name)};
  }
  const id = record.conversation_id ?? record.id;
  if (!link && !safeId(id)) return null;
  return {...dates, pid, projectName: clean(record.project_name) || clean(record.project_title),
    type: pid || link?.type === 'project-conversation' ? 'project-conversation' : 'conversation',
    url: link?.url ?? `https://chatgpt.com/c/${id}`, title: clean(record.title) || '无标题对话'};
}

export async function readHistoryFiles(files, {onFile, signal} = {}) {
  const sources = Array.from(files).map(file => ({file, type: sourceType(file)})).filter(source => source.type);
  if (!sources.length) throw new Error('没有找到对话或项目 JSON。请解压 ChatGPT 导出包，选择对话文件所在目录，或直接多选分卷文件。');
  const chats = new Map();
  const projects = new Map();
  const references = new Map();
  let skipped = 0;
  let duplicates = 0;
  for (const [index, {file, type}] of sources.entries()) {
    signal?.throwIfAborted();
    onFile?.(index + 1, sources.length);
    await readExportRecords(file, type, record => {
      const row = metadata(record, type === 'projects');
      if (!row) { skipped++; return; }
      const map = row.type === 'project' ? projects : chats;
      const key = historyIdentity(row.url);
      const previous = map.get(key);
      if (previous) duplicates++;
      if (!previous || (row.updated ?? row.created ?? '') > (previous.updated ?? previous.created ?? '')) map.set(key, row);
    }, {signal, onProgress: percent => onFile?.(index + 1, sources.length, percent)});
  }
  for (const row of chats.values()) {
    if (row.pid && (row.projectName || !references.has(row.pid))) references.set(row.pid, row.projectName);
  }
  const names = new Map(references);
  const represented = new Set();
  for (const row of projects.values()) {
    if (!row.pid) continue;
    represented.add(row.pid);
    if (row.title) names.set(row.pid, row.title);
  }
  for (const [pid, title] of references) {
    if (!represented.has(pid)) projects.set('project:' + pid, {
      type: 'project', pid, title, url: `https://chatgpt.com/g/g-p-${pid}/project`, created: null, updated: null
    });
  }
  let unnamed = 0;
  for (const row of projects.values()) {
    row.title ||= names.get(row.pid);
    if (!row.title) { unnamed++; row.title = row.pid ? '项目 · ' + row.pid.slice(-8) : '未命名项目'; }
  }
  for (const row of chats.values()) row.projectName = names.get(row.pid) || '';
  return {entries: [...projects.values(), ...chats.values()], chats: chats.size, projects: projects.size,
    skipped, duplicates, unnamed, files: sources.length};
}

function localDay(value) {
  if (!/^\d{4}-\d\d-\d\d$/u.test(value)) throw new Error('请选择有效的起止日期。');
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) throw new Error('请选择有效的日历日期。');
  return date;
}

export function dateWindow(range, from = '', to = '', now = new Date()) {
  if (range === 'all') return null;
  if (range === 'custom') {
    if (!from && !to) throw new Error('请至少选择一个起止日期。');
    const start = from && localDay(from);
    const end = to && localDay(to);
    if (start && end && start > end) throw new Error('开始日期须早于或等于结束日期。');
    if (end) end.setDate(end.getDate() + 1);
    return [start ? start.getTime() : -Infinity, end ? end.getTime() : Infinity];
  }
  if (!['7', '30', '90'].includes(range)) throw new Error('请选择有效的时间范围。');
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const start = new Date(end);
  start.setDate(start.getDate() - Number(range));
  return [start.getTime(), end.getTime()];
}

export const rowDate = (row, basis) => basis === 'created' ? row.created : row.updated ?? row.created;
export function filterHistory(rows, basis, window) {
  if (!window) return rows;
  return rows.filter(row => {
    const time = Date.parse(rowDate(row, basis));
    return time >= window[0] && time < window[1];
  });
}
