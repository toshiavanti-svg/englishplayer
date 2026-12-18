import test from 'node:test';
import assert from 'node:assert/strict';
import { jaLinesToMap, shuffle, summarizeDrill, createStore, DEFAULT_SETTINGS } from '../store.js';

function fakeStorage() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; }

test('jaLinesToMap: lines map to sentences in order, blanks skipped, extras ignored', () => {
  assert.deepEqual(jaLinesToMap(['A.', 'B.', 'C.'], 'あ\n\nい\r\nう'), { 'A.': 'あ', 'B.': 'い', 'C.': 'う' });
  assert.deepEqual(jaLinesToMap(['A.', 'B.'], 'あ\nい\nう\nえ'), { 'A.': 'あ', 'B.': 'い' });
  assert.deepEqual(jaLinesToMap(['A.', 'B.'], 'あ'), { 'A.': 'あ' });
  assert.deepEqual(jaLinesToMap(['A.'], '  \n '), {});
});

test('shuffle: same elements, does not mutate, deterministic with rand', () => {
  const src = [1, 2, 3, 4, 5];
  const out = shuffle(src, () => 0);
  assert.deepEqual([...out].sort(), [1, 2, 3, 4, 5]);
  assert.deepEqual(src, [1, 2, 3, 4, 5]);
  assert.deepEqual(shuffle(src, () => 0), out);
  assert.deepEqual(shuffle([], Math.random), []);
});

test('summarizeDrill: fast / slow / miss, average of said, retry list', () => {
  const r = summarizeDrill([{ i: 0, ok: true, sec: 1.5 }, { i: 1, ok: true, sec: 4 }, { i: 2, ok: false, sec: 6 }], 3);
  assert.equal(r.total, 3); assert.equal(r.fast, 1); assert.equal(r.pct, 33);
  assert.deepEqual(r.slow, [1]); assert.deepEqual(r.miss, [2]);
  assert.equal(r.avg, 2.8);
  assert.deepEqual(r.retry, [1, 2]);
});

test('summarizeDrill: empty, none said, boundary equals limit counts as fast', () => {
  assert.deepEqual(summarizeDrill([], 3), { total: 0, fast: 0, pct: 0, avg: null, slow: [], miss: [], retry: [] });
  assert.equal(summarizeDrill([{ i: 0, ok: false, sec: 2 }], 3).avg, null);
  assert.equal(summarizeDrill([{ i: 0, ok: true, sec: 3 }], 3).fast, 1);
});

test('translations: set, clear with empty, keep across edit, normalize corrupt, default limit', () => {
  const s = createStore(fakeStorage());
  const t = s.saveText({ title: 'x', body: 'One. Two.' });
  assert.equal(s.setJa(t.id, 'One.', ' ひとつ '), true);
  assert.deepEqual(s.getTexts()[0].ja, { 'One.': 'ひとつ' });
  s.saveText({ id: t.id, title: 'x', body: 'One. Two. Three.' });
  assert.deepEqual(s.getTexts()[0].ja, { 'One.': 'ひとつ' });
  assert.equal(s.setJaMany(t.id, { 'Two.': 'ふたつ', 'Three.': '' }), true);
  assert.deepEqual(s.getTexts()[0].ja, { 'One.': 'ひとつ', 'Two.': 'ふたつ' });
  s.setJa(t.id, 'One.', '');
  assert.deepEqual(s.getTexts()[0].ja, { 'Two.': 'ふたつ' });
  const st = fakeStorage(); st.setItem('ep:texts', JSON.stringify([{ id: 'a', body: 'Hi.', ja: ['bad'] }, { id: 'b', body: 'Yo.', ja: { 'Yo.': 5, 'Hi.': 'やあ' } }]));
  const ts = createStore(st).getTexts();
  assert.deepEqual(ts[0].ja, {}); assert.deepEqual(ts[1].ja, { 'Hi.': 'やあ' });
  assert.equal(DEFAULT_SETTINGS.limit, 3);
});
