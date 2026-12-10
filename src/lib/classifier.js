import {folderPaths, INBOX} from './model.js';
import {historyIdentity} from './history.js';

// Small, public training examples for a cold start. Personal examples come only
// from the user's existing filed titles. All training and inference are local.
const examples = {
  '软件开发': ['前端页面和界面组件开发', '排查 Python 脚本报错', 'JavaScript 插件开发与调试', 'Git 仓库与版本控制', '服务器部署 Docker 容器', 'API 接口和数据库设计', 'Debug a React component', 'Deploy a web service'],
  '数据与分析': ['Excel 数据透视表和统计图', '销售数据分析与报表', 'SQL 查询与数据清洗', '数据可视化仪表板', 'Analyze a spreadsheet', 'Data analysis and visualization'],
  '工作与项目': ['项目进度与风险管理', '会议纪要和行动清单', '周工作总结与下周计划', '客户需求和商务报价', '招标投标文件与采购合同', 'Project timeline and meeting notes'],
  '写作与表达': ['润色文章和修改措辞', '撰写邮件和新闻稿', '修改演讲稿和文案', '编辑小说故事和对白', 'Rewrite an email draft', 'Edit a book chapter'],
  '学习与研究': ['科研论文阅读与文献综述', '机器学习模型和神经网络原理', '数学证明与物理习题', '英语语法和词汇练习', '课程学习与复习笔记', 'Literature review and research methods'],
  '财务与预算': ['家庭预算与现金流', '投资基金和资产配置', '会计报销与税务申报', '贷款利率和还款计算', 'Investment portfolio and taxes'],
  '生活与出行': ['旅行行程和酒店预订', '美食食谱与家庭烹饪', '健身训练和运动计划', '亲子活动与家庭生活', 'Trip itinerary and hotel booking']
};
const segmenter = new Intl.Segmenter('zh', {granularity: 'word'});
const ignored = new Set('如何 帮我 关于 一个 这个 那个 什么 怎么 进行 一下 方案 问题 对话 项目 讨论 以及 the and for with how new chat'.split(' '));

function features(title) {
  const text = title.normalize('NFKC').toLowerCase();
  const terms = new Set();
  for (const {segment, isWordLike} of segmenter.segment(text)) {
    if (isWordLike && segment.length > 1 && !ignored.has(segment) && !/^\d+$/u.test(segment)) terms.add(segment);
  }
  for (const [han] of text.matchAll(/\p{Script=Han}{2,}/gu)) {
    for (let i = 0; i + 1 < han.length; i++) {
      const pair = han.slice(i, i + 2);
      if (!ignored.has(pair)) terms.add(pair);
    }
  }
  return terms;
}

// TF-IDF nearest-example classifier. The inverted index scores only examples
// that share a feature with the query. An ambiguous or weak vote stays unfiled.
function train(samples) {
  const documents = samples.map(([target, title]) => ({target, terms: features(title)}));
  const df = new Map();
  for (const {terms} of documents) for (const term of terms) df.set(term, (df.get(term) ?? 0) + 1);
  const idf = new Map([...df].map(([term, n]) => [term, 1 + Math.log((documents.length + 1) / (n + 1))]));
  const index = new Map();
  for (const [i, {terms}] of documents.entries()) {
    const norm = Math.sqrt([...terms].reduce((sum, term) => sum + idf.get(term) ** 2, 0));
    for (const term of terms) {
      if (!index.has(term)) index.set(term, []);
      index.get(term).push([i, idf.get(term) / norm]);
    }
  }
  return title => {
    const scores = new Map();
    let norm = 0;
    for (const term of features(title)) {
      const weight = idf.get(term) ?? 2;
      norm += weight ** 2;
      for (const [i, normalized] of index.get(term) ?? []) {
        scores.set(i, (scores.get(i) ?? 0) + weight * normalized);
      }
    }
    const best = new Map();
    for (const [i, score] of scores) {
      const target = documents[i].target;
      best.set(target, Math.max(best.get(target) ?? 0, score / Math.sqrt(norm)));
    }
    const [first, second] = [...best].sort((a, b) => b[1] - a[1]);
    return first && first[1] >= 0.21 && first[1] - (second?.[1] ?? 0) >= 0.035 ? first[0] : null;
  };
}

export function suggestFolders(entries, data) {
  const paths = folderPaths(data);
  const targets = new Map([...paths].map(([id, name]) => ['id:' + id, name]));
  const roots = new Map();
  for (const f of data.folders) if (f.parentId === null && !roots.has(f.name)) roots.set(f.name, f.id);
  function namedTarget(name) {
    if (roots.has(name)) return 'id:' + roots.get(name);
    const key = 'new:' + name;
    targets.set(key, name + '（新建）');
    return key;
  }
  const samples = [];
  for (const [name, titles] of Object.entries(examples)) {
    const key = namedTarget(name);
    for (const title of [name, ...titles]) samples.push([key, title]);
  }
  for (const folder of data.folders) if (folder.id !== INBOX) samples.push(['id:' + folder.id, folder.name]);
  const byUrl = new Map();
  const byIdentity = new Map();
  for (const bookmark of data.bookmarks) {
    byUrl.set(bookmark.url, bookmark);
    const key = historyIdentity(bookmark.url);
    byIdentity.set(key, byIdentity.has(key) ? null : bookmark);
    if (bookmark.folderId !== INBOX) samples.push(['id:' + bookmark.folderId, [bookmark.title, ...bookmark.tags].join(' ')]);
  }
  const predict = train(samples);
  const match = row => byUrl.get(row.url) ?? byIdentity.get(historyIdentity(row.url));
  const projectTargets = new Map();
  for (const row of entries) {
    if (row.type !== 'project' || !row.pid) continue;
    const saved = match(row);
    const name = saved?.title ?? row.title;
    if (saved && saved.folderId !== INBOX) projectTargets.set(row.pid, 'id:' + saved.folderId);
    else if (name && !name.startsWith('项目 · ')) projectTargets.set(row.pid, predict(name) ?? namedTarget(name));
  }
  const rows = entries.map(row => {
    const saved = match(row);
    const title = saved?.title ?? row.title;
    const kept = saved && saved.folderId !== INBOX;
    const group = projectTargets.get(row.pid);
    const target = kept ? 'id:' + saved.folderId : group ?? predict(title) ?? 'id:' + INBOX;
    const reason = kept ? '沿用已有分类' : group ? (row.type === 'project' ? '按项目名称' : '按所属项目') :
      target === 'id:' + INBOX ? '标题信息不足' : '相似标题推荐';
    const url = saved?.url ?? row.url;
    const scopedChat = /^\/g\/g-p-[^/]+\/c\//u.test(new URL(url).pathname);
    return {...row, url, type: scopedChat ? 'project-conversation' : row.type, title, target,
      previous: saved ? 'id:' + saved.folderId : null, reason};
  });
  return {rows, targets};
}
