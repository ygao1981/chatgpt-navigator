import {applyCommand, createDefaultData, migrateData, STATE_KEY, validateData} from './model.js';
import {NavigatorError} from './url-parser.js';

export function createStore(area) {
  let tail = Promise.resolve();
  const serial = work => {
    const next = tail.then(work);
    tail = next.catch(() => {});
    return next;
  };
  async function read() {
    const values = await area.get(STATE_KEY);
    if (!Object.hasOwn(values, STATE_KEY)) return createDefaultData();
    try { return migrateData(values[STATE_KEY]); }
    catch { throw new NavigatorError('本地数据无法读取。原数据已保留，请到管理页导出原始数据，再用有效备份恢复。', 'corrupt'); }
  }
  return {
    read: () => serial(read),
    raw: () => serial(() => area.get(null)),
    write: command => serial(async () => {
      const current = await read();
      const output = applyCommand(current, command);
      await area.set({[STATE_KEY]: output.data});
      return output;
    }),
    recover: data => serial(async () => {
      const valid = validateData(data);
      const raw = await area.get(null);
      let corrupt = false;
      try { if (Object.hasOwn(raw, STATE_KEY)) migrateData(raw[STATE_KEY]); }
      catch { corrupt = true; }
      if (!corrupt) throw new NavigatorError('本地数据已可正常读取，请使用普通导入。');
      // Both values commit together: a failed quota check leaves the original intact.
      await area.set({navigatorRecovery: {savedAt: new Date().toISOString(), original: raw}, [STATE_KEY]: valid});
      return valid;
    })
  };
}
