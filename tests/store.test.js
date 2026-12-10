import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../src/lib/store.js';
import {STATE_KEY, createDefaultData} from '../src/lib/model.js';
import {fixture} from './fixtures.js';

function memoryArea(initial = {}) {
  let raw = structuredClone(initial); let fail = false;
  return {get: async key => { await new Promise(resolve => setTimeout(resolve, 1)); return structuredClone(key === null ? raw : Object.hasOwn(raw, key) ? {[key]: raw[key]} : {}); }, set: async patch => { await new Promise(resolve => setTimeout(resolve, 1)); if (fail) throw new Error('QUOTA_BYTES exceeded'); Object.assign(raw, structuredClone(patch)); }, snapshot: () => structuredClone(raw), fail: value => { fail = value; }};
}
const save = i => ({kind: 'bookmark.save', bookmark: {title: `收藏${i}`, url: `https://chatgpt.com/c/${i}`, type: 'conversation', folderId: 'inbox', tags: [], starred: false}});

test('missing state initializes only on first successful write', async () => {
  const area = memoryArea(); const store = createStore(area); assert.deepEqual(await store.read(), createDefaultData()); assert.deepEqual(area.snapshot(), {});
  await store.write(save(1)); assert.equal((await store.read()).bookmarks.length, 1);
});
test('100 overlapping commands from simulated pages are serialized without loss', async () => {
  const store = createStore(memoryArea()); await Promise.all(Array.from({length: 100}, (_, i) => store.write(save(i))));
  const data = await store.read(); assert.equal(data.bookmarks.length, 100); assert.equal(data.revision, 100);
  assert.equal(new Set(data.bookmarks.map(b => b.url)).size, 100);
});
test('failed command does not poison the queue or clobber successful edits', async () => {
  const store = createStore(memoryArea()); const results = await Promise.allSettled([store.write(save(1)), store.write(save(1)), store.write(save(2))]);
  assert.deepEqual(results.map(r => r.status), ['fulfilled', 'rejected', 'fulfilled']); assert.equal((await store.read()).bookmarks.length, 2);
});
test('storage failure rejects success and preserves previous committed data', async () => {
  const area = memoryArea({[STATE_KEY]: fixture()}); const store = createStore(area); const before = area.snapshot();
  area.fail(true); await assert.rejects(store.write(save(2)), /QUOTA/); assert.deepEqual(area.snapshot(), before);
  area.fail(false); await store.write(save(2)); assert.equal((await store.read()).bookmarks.length, 2);
});
test('worker recreation reads persisted data and never uses an old memory snapshot', async () => {
  const area = memoryArea(); await createStore(area).write(save(1)); const next = createStore(area); await next.write(save(2)); assert.equal((await next.read()).bookmarks.length, 2);
});
test('invalid and future-version storage are retained, writes are blocked, raw export remains possible', async () => {
  for (const raw of [{schemaVersion: 99}, null, {schemaVersion: 1, folders: []}]) {
    const area = memoryArea({[STATE_KEY]: raw}); const store = createStore(area);
    await assert.rejects(store.read(), error => error.code === 'corrupt'); await assert.rejects(store.write(save(1)));
    assert.deepEqual((await store.raw())[STATE_KEY], raw); assert.deepEqual(area.snapshot()[STATE_KEY], raw);
  }
});
test('recovery preserves all original values and fails atomically on quota', async () => {
  const original = {[STATE_KEY]: {bad: true}, navigatorRecovery: {earlier: true}}; const area = memoryArea(original); const store = createStore(area);
  area.fail(true); await assert.rejects(store.recover(fixture()), /QUOTA/); assert.deepEqual(area.snapshot(), original);
  area.fail(false); await store.recover(fixture()); assert.deepEqual(area.snapshot().navigatorRecovery.original, original);
  assert.equal((await store.read()).bookmarks.length, 1); await assert.rejects(store.recover(createDefaultData()), /普通导入/);
});
test('queued independent settings patches and bookmark commands preserve every field', async () => {
  const store = createStore(memoryArea()); await Promise.all([store.write(save(1)), store.write({kind: 'settings.patch', patch: {theme: 'dark'}}), store.write({kind: 'settings.patch', patch: {openMode: 'new-tab'}})]);
  const data = await store.read(); assert.equal(data.bookmarks.length, 1); assert.equal(data.settings.theme, 'dark'); assert.equal(data.settings.openMode, 'new-tab');
});
