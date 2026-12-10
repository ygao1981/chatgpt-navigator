import {createDefaultData} from '../src/lib/model.js';

export const TIME = '2026-12-10T02:00:00.000Z';
export function bookmark(overrides = {}) {
  return {id: 'b1', title: '企业 AI 研究', url: 'https://chatgpt.com/c/example-1', type: 'conversation', folderId: 'inbox', tags: ['FDE'], starred: false, starOrder: 0, order: 0, createdAt: TIME, updatedAt: TIME, lastOpenedAt: null, ...overrides};
}
export function fixture() { const data = createDefaultData(); data.bookmarks.push(bookmark()); return data; }
export function largeFixture(count = 1000) {
  const data = createDefaultData();
  const groups = [['work', '企业 AI 与 FDE', '#6b86bd'], ['key', '公司重点项目', '#bd952e'], ['dev', '个人软件开发', '#529e8d'], ['tech', '技术研究', '#9984ba'], ['life', '家庭与个人', '#bf8096']];
  groups.forEach(([id, name, color], i) => data.folders.push({id, name, color, parentId: null, order: i + 1}));
  const names = ['企业 AI 应用', '采购方案讨论', '季度项目规划', '个人开发计划', '知识库建设'];
  for (let i = 0; i < count; i++) {
    const type = i % 3 === 0 ? 'project' : i % 3 === 1 ? 'conversation' : 'project-conversation';
    const url = type === 'project' ? `https://chatgpt.com/g/g-p-test-${i}/project` : type === 'conversation' ? `https://chatgpt.com/c/test-${i}` : `https://chatgpt.com/g/g-p-test-${i}/c/thread-${i}`;
    data.bookmarks.push(bookmark({id: `b-${i}`, title: i < 5 ? names[i] : `研究笔记 ${i} · 中文与 English`, url, type, folderId: groups[i % 5][0], tags: i % 2 ? ['开发', 'Research'] : ['工作'], starred: i < 4 || i % 50 === 0, starOrder: i, order: i, lastOpenedAt: i < 10 ? new Date(Date.parse(TIME) + i * 1000).toISOString() : null}));
  }
  data.settings.expandedFolders = ['work'];
  return data;
}
