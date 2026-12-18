import test from 'node:test';
import assert from 'node:assert/strict';
import { splitSentences, buildQueue, createStore, DEFAULT_SETTINGS } from '../store.js';
import { createPlayer } from '../player.js';

function fakeStorage(opts = {}) {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { if (opts.failSet) throw new Error('q'); m.set(k, String(v)); } };
}

test('splitSentences: basic . ? !', () => {
  assert.deepEqual(splitSentences("Hello world. How are you? I'm fine!"), ['Hello world.', 'How are you?', "I'm fine!"]);
});
test('splitSentences: abbreviations, decimals, lowercase continuation', () => {
  assert.deepEqual(splitSentences('Mr. Smith went home. He slept.'), ['Mr. Smith went home.', 'He slept.']);
  assert.deepEqual(splitSentences('It costs 3.5 dollars. Ok.'), ['It costs 3.5 dollars.', 'Ok.']);
  assert.deepEqual(splitSentences('Use fruit, e.g. apples, daily. Thanks.'), ['Use fruit, e.g. apples, daily.', 'Thanks.']);
});
test('splitSentences: quotes, newlines, blank, no terminator', () => {
  assert.deepEqual(splitSentences('He said "Go." Then left.'), ['He said "Go."', 'Then left.']);
  assert.deepEqual(splitSentences('Line one\nLine two. Next\r\n\r\nLast'), ['Line one Line two.', 'Next', 'Last']);
  assert.deepEqual(splitSentences('   \n  '), []);
  assert.deepEqual(splitSentences('Wait... what? Really?!'), ['Wait...', 'what?', 'Really?!']);
});

test('buildQueue: all from cursor with repeat; starred only', () => {
  assert.deepEqual(buildQueue({ count: 4, marked: new Set([1, 3]), mode: 'all', repeat: 2, start: 2 }), [2, 2, 3, 3]);
  assert.deepEqual(buildQueue({ count: 4, marked: new Set([3, 1]), mode: 'starred', repeat: 1, start: 0 }), [1, 3]);
  assert.deepEqual(buildQueue({ count: 4, marked: new Set(), mode: 'starred', repeat: 3, start: 0 }), []);
  assert.deepEqual(buildQueue({ count: 3, marked: new Set(), mode: 'all', repeat: 1, start: 99 }), []);
});

function fakeEngine() {
  const log = [];
  return { log, speak: async (t, o) => { log.push(['s', t, o.rate]); }, sleep: async (ms) => { log.push(['w', ms]); }, cancel: () => log.push(['c']) };
}

test('player plays queue in order with gaps and reports index/state', async () => {
  const e = fakeEngine(); const p = createPlayer(e);
  const idx = []; const states = [];
  await p.play({ sentences: ['a', 'b'], queue: [0, 0, 1], loopAll: false, rate: 0.8, gap: 500 }, { onIndex: (i) => idx.push(i), onState: (s) => states.push(s) });
  assert.deepEqual(e.log.filter((x) => x[0] === 's').map((x) => x[1]), ['a', 'a', 'b']);
  assert.equal(e.log.filter((x) => x[0] === 'w').length, 3);
  assert.equal(e.log.find((x) => x[0] === 's')[2], 0.8);
  assert.deepEqual(idx, [0, 0, 1, -1]);
  assert.deepEqual(states, [true, false]);
});

test('player loopAll repeats until stop()', async () => {
  const e = fakeEngine(); const p = createPlayer(e);
  let n = 0;
  await p.play({ sentences: ['a', 'b'], queue: [0, 1], loopAll: true, rate: 1, gap: 0 }, { onIndex: (i) => { if (i >= 0 && ++n === 5) p.stop(); } });
  assert.equal(e.log.filter((x) => x[0] === 's').length, 4);
  assert.equal(p.isPlaying(), false);
});

test('player: empty queue does nothing; new play supersedes old', async () => {
  const e = fakeEngine(); const p = createPlayer(e);
  await p.play({ sentences: ['a'], queue: [], loopAll: true, rate: 1, gap: 0 }, {});
  assert.equal(e.log.filter((x) => x[0] === 's').length, 0);
});

test('store: texts CRUD, marks by sentence, settings, corrupt data', () => {
  const s = createStore(fakeStorage());
  const t = s.saveText({ title: ' Talk ', body: 'Hello. World.' });
  assert.equal(t.title, 'Talk');
  assert.equal(s.getTexts().length, 1);
  assert.equal(s.toggleMark(t.id, 'Hello.'), true);
  assert.deepEqual(s.getTexts()[0].marks, ['Hello.']);
  assert.equal(s.toggleMark(t.id, 'Hello.'), false);
  s.saveText({ id: t.id, title: 'Talk2', body: 'Hello. Again.', marks: ['Hello.'] });
  assert.equal(s.getTexts()[0].title, 'Talk2');
  assert.equal(s.getTexts().length, 1);
  assert.equal(s.deleteText(t.id), true);
  assert.deepEqual(s.getTexts(), []);
  assert.deepEqual(s.getSettings(), DEFAULT_SETTINGS);
  s.saveSettings({ ...DEFAULT_SETTINGS, rate: 0.8 });
  assert.equal(s.getSettings().rate, 0.8);
  const st = fakeStorage(); st.setItem('ep:texts', '{{'); st.setItem('ep:settings', 'x');
  assert.deepEqual(createStore(st).getTexts(), []);
  assert.deepEqual(createStore(st).getSettings(), DEFAULT_SETTINGS);
  assert.equal(createStore(fakeStorage({ failSet: true })).saveText({ title: 'a', body: 'b' }), null);
  assert.equal(s.saveText({ title: '', body: '  ' }), null);
});

test('splitSentences: hard-wrapped text (pasted from a book/PDF) joins lines into sentences', () => {
  const wrapped = `My sons are eighteen and fifteen years old. 
I’m excited to see what they’ll do in the 
future. As a father, I want them to believe 
in themselves and try new things without 
being afraid of failure. I hope they find 
something they love doing and use their 
skills to help others. Of course, my work is 
important to me. But I also want everyone 
in my family to enjoy their lives and do 
what makes them happy.`;
  const s = splitSentences(wrapped);
  assert.equal(s.length, 6);
  assert.equal(s[1], 'I’m excited to see what they’ll do in the future.');
  assert.equal(s[5], 'But I also want everyone in my family to enjoy their lives and do what makes them happy.');
  assert.deepEqual(splitSentences('Title\n\nFirst line. Second.\nThird.'), ['Title', 'First line.', 'Second.', 'Third.']);
});
