import test from 'node:test';
import assert from 'node:assert/strict';
import { diffWords, maskSentence, createStore } from '../store.js';

function fakeStorage() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; }
const S = 'I’m excited to see what they’ll do in the future.';

test('diffWords: ignores case, punctuation and curly vs straight quotes', () => {
  const r = diffWords(S, "i'm EXCITED to see what they'll do in the future");
  assert.equal(r.perfect, true); assert.equal(r.accuracy, 100);
  assert.ok(r.tokens.every((t) => t.type === 'ok'));
});

test('diffWords: wrong word, missing word, extra word', () => {
  const wrong = diffWords(S, "I'm exited to see what they'll do in the future");
  assert.equal(wrong.perfect, false);
  assert.deepEqual(wrong.tokens.filter((t) => t.type !== 'ok'), [{ type: 'wrong', orig: 'excited', ans: 'exited' }]);
  const missing = diffWords(S, "I'm excited to see what they'll do in future");
  assert.deepEqual(missing.tokens.filter((t) => t.type !== 'ok'), [{ type: 'missing', orig: 'the' }]);
  const extra = diffWords(S, "I'm very excited to see what they'll do in the future");
  assert.deepEqual(extra.tokens.filter((t) => t.type !== 'ok'), [{ type: 'extra', ans: 'very' }]);
  assert.equal(extra.perfect, false);
});

test('diffWords: accuracy, empty answer, completely different', () => {
  assert.equal(diffWords('a b c d', 'a b').accuracy, 50);
  const e = diffWords(S, '   ');
  assert.equal(e.accuracy, 0); assert.equal(e.perfect, false);
  assert.ok(e.tokens.every((t) => t.type === 'missing'));
  assert.equal(diffWords('Hello world', 'xyz qrs').accuracy, 0);
});

test('maskSentence: initial keeps first letters and punctuation', () => {
  assert.equal(maskSentence('I’m excited to see.', 'initial'), 'I’_ e______ t_ s__.');
});

test('maskSentence: cloze hides some words only and keeps punctuation', () => {
  const m = maskSentence('My sons are eighteen and fifteen years old.', 'cloze');
  const out = m.split(' ');
  assert.equal(out.length, 8);
  assert.ok(out.some((w) => /^_+\.?$/.test(w)));
  assert.ok(out.some((w) => /[a-z]/i.test(w)));
  assert.ok(m.endsWith('.'));
});

test('learned: toggle per sentence, kept across edit, normalized from corrupt data', () => {
  const s = createStore(fakeStorage());
  const t = s.saveText({ title: 'x', body: 'One. Two.' });
  assert.equal(s.toggleLearned(t.id, 'One.'), true);
  assert.deepEqual(s.getTexts()[0].learned, ['One.']);
  s.saveText({ id: t.id, title: 'x', body: 'One. Two. Three.' });
  assert.deepEqual(s.getTexts()[0].learned, ['One.']);
  assert.equal(s.setLearned(t.id, 'One.', false), false);
  assert.equal(s.setLearned(t.id, 'Two.', true), true);
  assert.equal(s.setLearned(t.id, 'Two.', true), true);
  assert.deepEqual(s.getTexts()[0].learned, ['Two.']);
  const st = fakeStorage(); st.setItem('ep:texts', JSON.stringify([{ id: 'a', body: 'Hi.', learned: 'oops' }]));
  assert.deepEqual(createStore(st).getTexts()[0].learned, []);
});
