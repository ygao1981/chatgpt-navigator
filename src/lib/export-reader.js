// Project only scalar metadata from the record level. Skipped subtrees are checked
// for valid JSON, but their keys, strings and objects are never assembled.
const fields = new Set([
  'id', 'conversation_id', 'project_id', 'gizmo_id', 'project_name', 'project_title',
  'title', 'name', 'url', 'href', 'create_time', 'update_time', 'created_at', 'updated_at'
]);
const invalid = () => { throw new Error('JSON 格式不完整或无效，请重新解压导出包。'); };

function projector(listName, onRecord) {
  const stack = [];
  let started = false;
  let foundList = false;
  function retainString() {
    const frame = stack.at(-1);
    if (!frame || !['row', 'wrapper'].includes(frame.role)) return false;
    if (frame.state === 'key' || frame.state === 'keyOrEnd') return true;
    return frame.role === 'row' && frame.state === 'value' && fields.has(frame.key);
  }
  function token(type, value) {
    const frame = stack.at(-1);
    if (type === '}' || type === ']') {
      if (!frame || frame.close !== type || !['commaOrEnd', 'keyOrEnd', 'valueOrEnd'].includes(frame.state)) invalid();
      stack.pop();
      if (frame.role === 'row') onRecord(frame.record);
      return;
    }
    if (type === ',') {
      if (frame?.state !== 'commaOrEnd') invalid();
      frame.state = frame.close === '}' ? 'key' : 'value';
      return;
    }
    if (type === ':') {
      if (frame?.state !== 'colon') invalid();
      frame.state = 'value';
      return;
    }
    if (frame?.state === 'key' || frame?.state === 'keyOrEnd') {
      if (type !== 'string') invalid();
      frame.key = value;
      frame.state = 'colon';
      return;
    }
    if (frame ? !['value', 'valueOrEnd'].includes(frame.state) : started) invalid();
    let role = 'skip';
    if (!frame) {
      started = true;
      if (type === '[') role = 'rows';
      else if (type === '{') role = 'wrapper';
      else invalid();
    } else {
      frame.state = 'commaOrEnd';
      if (frame.role === 'wrapper' && frame.key === listName && type === '[') role = 'rows';
      if (frame.role === 'rows') {
        if (type !== '{') invalid();
        role = 'row';
      }
      if (frame.role === 'row' && fields.has(frame.key) && (type === 'string' || type === 'scalar')) {
        frame.record[frame.key] = value;
      }
    }
    if (role === 'rows') {
      if (foundList) invalid();
      foundList = true;
    }
    if (type === '{' || type === '[') stack.push({
      role, close: type === '{' ? '}' : ']', state: type === '{' ? 'keyOrEnd' : 'valueOrEnd',
      record: role === 'row' ? Object.create(null) : null
    });
  }
  return {token, retainString, finish() {
    if (stack.length || !started) invalid();
    if (!foundList) throw new Error('缺少对话或项目列表。请选择 ChatGPT 导出的对话 JSON 或项目清单。');
  }};
}

export async function readExportRecords(file, listName, onRecord, {signal, onProgress} = {}) {
  const parser = projector(listName, onRecord);
  const reader = file.stream().getReader();
  const decoder = new TextDecoder('utf-8', {fatal: true});
  const stringSpecial = /["\\\u0000-\u001f]/gu;
  let inString = false;
  let capture = false;
  let raw = '';
  let escape = false;
  let hexLeft = 0;
  let atom = '';
  function finishAtom() {
    if (!atom) return;
    if (!/^(?:null|true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?)$/u.test(atom)) invalid();
    parser.token('scalar', JSON.parse(atom));
    atom = '';
  }
  function consume(chunk) {
    for (let i = 0; i < chunk.length;) {
      if (inString) {
        if (!escape && !hexLeft) {
          stringSpecial.lastIndex = i;
          const special = stringSpecial.exec(chunk);
          const end = special ? special.index : chunk.length;
          if (capture) raw += chunk.slice(i, end);
          i = end;
          if (i === chunk.length) break;
        }
        const c = chunk[i++];
        if (capture) raw += c;
        if (hexLeft) {
          if (!/^[\da-f]$/iu.test(c)) invalid();
          hexLeft--;
        } else if (escape) {
          if (c === 'u') hexLeft = 4;
          else if (!'"\\/bfnrt'.includes(c)) invalid();
          escape = false;
        } else if (c === '\\') escape = true;
        else if (c === '"') {
          parser.token('string', capture ? JSON.parse(raw) : undefined);
          inString = false;
          raw = '';
        } else invalid();
        continue;
      }
      const c = chunk[i++];
      if ('{}[],:" \t\r\n'.includes(c)) {
        finishAtom();
        if (c === '"') {
          inString = true;
          capture = parser.retainString();
          raw = capture ? '"' : '';
        } else if ('{}[],:'.includes(c)) parser.token(c);
      } else {
        atom += c;
        if (atom.length > 1024) invalid();
      }
    }
  }
  try {
    let read = 0;
    let lastYield = performance.now();
    while (true) {
      signal?.throwIfAborted();
      const {value, done} = await reader.read();
      if (done) break;
      consume(decoder.decode(value, {stream: true}));
      read += value.byteLength;
      if (performance.now() - lastYield > 120) {
        if (file.size) onProgress?.(Math.floor(read * 100 / file.size));
        await new Promise(resolve => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
    }
    consume(decoder.decode());
    if (inString) invalid();
    finishAtom();
    parser.finish();
  } catch (error) {
    await reader.cancel();
    if (error instanceof TypeError) throw new Error('无法读取 UTF-8 导出文件，请重新选择已解压的 JSON。', {cause: error});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
