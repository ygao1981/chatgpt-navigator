import {readData, writeCommand} from '../lib/client.js';
import {$, applyTheme, el, select} from '../lib/ui.js';
import {TYPES} from '../lib/url-parser.js';
import {dateWindow, filterHistory, readHistoryFiles, rowDate} from '../lib/history.js';
import {suggestFolders} from '../lib/classifier.js';

const pageSize = 40;
const formatDate = new Intl.DateTimeFormat('zh-CN', {year: 'numeric', month: '2-digit', day: '2-digit'});
let source, snapshot, plan, loading;
let editing = new Map();
let visible = [];
let page = 0;
let saving = false;

function notice(message, style = '') {
  $('#notice').textContent = message;
  $('#notice').className = style;
}
function destination(row) { return editing.get(row.url) ?? row.target; }
function pending() { return visible.filter(row => destination(row) !== 'skip' && destination(row) !== row.previous); }
function count() {
  const changes = pending().length;
  const missing = plan.rows.filter(row => !rowDate(row, $('#basis').value)).length;
  $('#summary').textContent = `范围内 ${visible.length} 项，待写入 ${changes} 项。来源中有 ${missing} 项缺少所选日期。`;
  $('#apply').disabled = saving || !changes;
  $('#apply').textContent = changes ? `确认归类 ${changes} 项` : '没有待写入的条目';
}
function renderRows() {
  const fragment = document.createDocumentFragment();
  const choices = [['skip', '此次跳过'], ...plan.targets];
  for (const row of visible.slice(page * pageSize, (page + 1) * pageSize)) {
    const item = el('li');
    const label = el('label');
    const date = rowDate(row, $('#basis').value);
    const info = [TYPES[row.type], row.projectName, date ? formatDate.format(new Date(date)) : '日期未知'].filter(Boolean);
    const detail = el('span', 'row-detail');
    const describe = () => {
      const note = destination(row) === row.target ? row.reason : destination(row) === 'skip' ? '此次跳过' : '手动指定';
      detail.textContent = [...info, note].join(' · ');
    };
    describe();
    label.append(el('strong', 'row-title', row.title), detail);
    const picker = select(choices, destination(row));
    picker.id = 'destination-' + (page * pageSize + fragment.childElementCount);
    label.htmlFor = picker.id;
    picker.setAttribute('aria-label', row.title + '的目标文件夹');
    picker.addEventListener('change', () => { editing.set(row.url, picker.value); describe(); count(); });
    item.append(label, picker);
    fragment.append(item);
  }
  $('#rows').replaceChildren(fragment);
  $('#empty').hidden = visible.length !== 0;
  const pages = Math.ceil(visible.length / pageSize);
  $('#pages').hidden = pages <= 1;
  $('#page-info').textContent = `第 ${page + 1} / ${pages} 页`;
  $('#prev').disabled = page === 0;
  $('#next').disabled = page + 1 >= pages;
  count();
}
function filter() {
  const range = $('#period').value;
  for (const field of document.querySelectorAll('.custom-date')) field.hidden = range !== 'custom';
  page = 0;
  visible = [];
  $('#preview').hidden = true;
  $('#apply').disabled = true;
  if (!plan) return;
  try {
    const window = dateWindow(range, $('#from').value, $('#to').value);
    visible = filterHistory(plan.rows, $('#basis').value, window);
    $('#preview').hidden = false;
    renderRows();
  } catch (error) { notice(error.message, 'error'); }
}
function buildPreview(latest, keepChoices = false) {
  snapshot = latest;
  applyTheme(latest.settings.theme);
  plan = suggestFolders(source.entries, latest);
  if (!keepChoices) editing = new Map();
  filter();
}
async function choose(files) {
  if (!files.length || saving) return;
  loading?.abort();
  const operation = new AbortController();
  loading = operation;
  source = plan = null;
  filter();
  notice('');
  try {
    const result = await readHistoryFiles(files, {signal: operation.signal, onFile: (i, n, percent) => {
      if (!operation.signal.aborted) $('#source-result').textContent = `正在本机读取第 ${i} / ${n} 个文件${percent == null ? '…' : '，' + percent + '%'}`;
    }});
    const data = await readData();
    if (operation.signal.aborted) return;
    source = result;
    const notes = [`已读取 ${result.files} 个文件，识别 ${result.chats} 条对话、${result.projects} 个项目。`];
    if (result.duplicates) notes.push(`已合并 ${result.duplicates} 条重复记录。`);
    if (result.skipped) notes.push(`${result.skipped} 条记录缺少可用标识或链接，已跳过。`);
    if (result.unnamed) notes.push(`${result.unnamed} 个项目在来源中缺少名称。`);
    notes.push('项目数量仅含来源中可识别的项目。');
    $('#source-result').textContent = notes.join(' ');
    buildPreview(data);
  } catch (error) {
    if (operation.signal.aborted) return;
    $('#source-result').textContent = '';
    notice(error.message || '读取失败，请重新选择已解压的导出文件。', 'error');
  }
}

for (const [button, picker] of [['#choose-dir', '#directory'], ['#choose-files', '#files']]) {
  $(button).addEventListener('click', () => $(picker).click());
  $(picker).addEventListener('change', event => {
    const files = Array.from(event.target.files);
    event.target.value = '';
    choose(files);
  });
}
for (const id of ['#period', '#basis', '#from', '#to']) $(id).addEventListener('change', () => { notice(''); filter(); });
$('#prev').addEventListener('click', () => { page--; renderRows(); });
$('#next').addEventListener('click', () => { page++; renderRows(); });

$('#apply').addEventListener('click', async () => {
  if (saving || !plan) return;
  const rows = pending().map(row => ({url: row.url, type: row.type, title: row.title, target: destination(row)}));
  if (!rows.length) return;
  saving = true;
  const controls = [...document.querySelectorAll('button:not(:disabled), input, select')];
  for (const control of controls) control.disabled = true;
  let committed = false;
  try {
    const {result} = await writeCommand({kind: 'history.apply', rows, expectedRevision: snapshot.revision});
    committed = true;
    buildPreview(await readData(), true);
    notice(`已归类到 Navigator。新增 ${result.added} 项，移动 ${result.moved} 项。`, 'success');
  } catch (error) {
    if (committed) { plan = null; filter(); notice('已保存分类。请返回收藏管理查看结果。', 'success'); }
    else {
      notice(error.message, 'error');
      try {
        const latest = await readData();
        if (latest.revision !== snapshot.revision) {
          buildPreview(latest);
          notice('收藏已在其他窗口修改。已按最新收藏重新生成预览，请核对后再确认。', 'error');
        }
      } catch { notice('无法读取当前收藏。请返回收藏管理检查本地数据，再重新选择导出目录。', 'error'); }
    }
  } finally {
    saving = false;
    for (const control of controls) control.disabled = false;
    if (plan) renderRows();
    else $('#apply').disabled = true;
  }
});
readData().then(data => applyTheme(data.settings.theme)).catch(error => notice(error.message, 'error'));
