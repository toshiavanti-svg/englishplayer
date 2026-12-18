export const DEFAULT_SETTINGS = { rate: 1, repeat: 1, gap: 1000, loopAll: false, mode: 'all', voiceURI: '', limit: 3 };

const ABBR = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e', 'no', 'inc', 'ltd', 'u.s', 'a.m', 'p.m']);

// 英文を文に分ける。改行は必ず区切り。略語・小数・小文字で続く場合は区切らない
export function splitSentences(text) {
  // 1) 行をつなぐ：文の途中の改行（本やPDFの折り返し）は空白にする。
  //    . ? ! で終わった行のあと、または空行のあとだけを段落の区切りにする
  const paras = [];
  let buf = '';
  for (const raw of String(text).replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) { if (buf) paras.push(buf); buf = ''; continue; }
    buf = buf ? buf + ' ' + line : line;
    if (/[.!?]["')\]”’]*$/.test(buf)) { paras.push(buf); buf = ''; }
  }
  if (buf) paras.push(buf);

  // 2) 段落ごとに文へ分ける。略語・小数・小文字で続く場合は区切らない
  const out = [];
  for (const s of paras) {
    let start = 0;
    for (let i = 0; i < s.length; i++) {
      if (!/[.!?]/.test(s[i])) continue;
      let j = i;
      while (j + 1 < s.length && /[.!?]/.test(s[j + 1])) j++;
      const term = s.slice(i, j + 1);
      let k = j;
      while (k + 1 < s.length && /["')\]”’]/.test(s[k + 1])) k++;
      const next = s[k + 1];
      if (next !== undefined && !/\s/.test(next)) { i = k; continue; } // 3.5 や "..." の途中など
      if (next !== undefined && term === '.') {
        const word = s.slice(start, i).split(/\s+/).pop().toLowerCase();
        if (ABBR.has(word)) { i = k; continue; }
        const after = s.slice(k + 1).trimStart()[0];
        if (after && /[a-z]/.test(after)) { i = k; continue; }
      }
      const piece = s.slice(start, k + 1).trim();
      if (piece) out.push(piece);
      start = k + 1;
      i = k;
    }
    const rest = s.slice(start).trim();
    if (rest) out.push(rest);
  }
  return out;
}

// mode 'all': start から最後まで（各文 repeat 回）。'starred': ★の文だけ（各文 repeat 回）
export function buildQueue({ count, marked, mode, repeat, start }) {
  const idx = mode === 'starred'
    ? [...marked].filter((i) => i >= 0 && i < count).sort((a, b) => a - b)
    : Array.from({ length: Math.max(0, count - start) }, (_, i) => start + i);
  return idx.flatMap((i) => Array(Math.max(1, repeat)).fill(i));
}


// ---- 暗記：採点と隠し表示 ----
const normWord = (w) => w.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']/g, '').replace(/^'+|'+$/g, '');

// 原文と、思い出して書いた答えを単語ごとに比べる（大文字小文字・句読点・引用符の種類は無視）
export function diffWords(original, answer) {
  const O = original.split(/\s+/).filter((w) => normWord(w));
  const A = answer.split(/\s+/).filter((w) => normWord(w));
  const On = O.map(normWord), An = A.map(normWord);
  const n = On.length, m = An.length;
  const L = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    L[i][j] = On[i] === An[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  const pairs = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (On[i] === An[j]) { pairs.push([i, j]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) i++;
    else j++;
  }
  const tokens = [];
  let pi = 0, pj = 0;
  const gap = (ei, ej) => {
    const og = O.slice(pi, ei), ag = A.slice(pj, ej);
    const k = Math.min(og.length, ag.length);
    for (let x = 0; x < k; x++) tokens.push({ type: 'wrong', orig: og[x], ans: ag[x] });
    for (let x = k; x < og.length; x++) tokens.push({ type: 'missing', orig: og[x] });
    for (let x = k; x < ag.length; x++) tokens.push({ type: 'extra', ans: ag[x] });
  };
  for (const [i, j] of pairs) { gap(i, j); tokens.push({ type: 'ok', orig: O[i] }); pi = i + 1; pj = j + 1; }
  gap(n, m);
  const matched = pairs.length;
  const denom = Math.max(n, m);
  return { tokens, accuracy: denom ? Math.round((matched / denom) * 100) : 0, perfect: n > 0 && matched === n && m === n };
}

// level 'initial': 頭文字だけ残す / 'cloze': 3語に1語（3文字以上）を伏せる
export function maskSentence(sentence, level) {
  const hide = (w, keepFirst) => {
    let seen = false;
    return w.replace(/[A-Za-z0-9]/g, (c) => { if (keepFirst && !seen) { seen = true; return c; } seen = true; return '_'; });
  };
  return sentence.split(/\s+/).map((w, i) => {
    if (level === 'initial') return hide(w, true);
    if (level === 'cloze') return i % 3 === 1 && w.replace(/[^A-Za-z0-9]/g, '').length >= 3 ? hide(w, false) : w;
    return w;
  }).join(' ');
}


// ---- 日本語訳・瞬発ドリル ----
// 日本語の行を、英語の文に上から順に当てはめる（空行は飛ばす）
export function jaLinesToMap(sentences, text) {
  const lines = String(text).replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  const out = {};
  sentences.forEach((s, i) => { if (lines[i]) out[s] = lines[i]; });
  return out;
}

export function shuffle(arr, rand = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// results: [{ i, ok, sec }]。limit 秒以内に言えたら「瞬時」。言えたが遅い＝slow、言えなかった＝miss
export function summarizeDrill(results, limit) {
  const said = results.filter((r) => r.ok);
  const fast = said.filter((r) => r.sec <= limit);
  const slow = said.filter((r) => r.sec > limit).map((r) => r.i);
  const miss = results.filter((r) => !r.ok).map((r) => r.i);
  return {
    total: results.length, fast: fast.length,
    pct: results.length ? Math.round((fast.length / results.length) * 100) : 0,
    avg: said.length ? Math.round((said.reduce((a, r) => a + r.sec, 0) / said.length) * 10) / 10 : null,
    slow, miss, retry: [...slow, ...miss].sort((a, b) => a - b),
  };
}

const cleanJa = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'string' && x.trim()).map(([k, x]) => [k, x.trim()])) : {});
const parse = (t, f) => { try { const v = JSON.parse(t); return v ?? f; } catch { return f; } };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export function createStore(storage) {
  const KT = 'ep:texts', KS = 'ep:settings';
  const write = (k, v) => { try { storage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const getTexts = () => {
    const v = parse(storage.getItem(KT), []);
    return Array.isArray(v) ? v.filter((t) => t && typeof t.id === 'string' && typeof t.body === 'string')
      .map((t) => ({ id: t.id, title: typeof t.title === 'string' ? t.title : '', body: t.body, marks: Array.isArray(t.marks) ? t.marks.filter((m) => typeof m === 'string') : [], learned: Array.isArray(t.learned) ? t.learned.filter((m) => typeof m === 'string') : [], ja: cleanJa(t.ja), updatedAt: t.updatedAt || 0 })) : [];
  };
  const getSettings = () => {
    const v = parse(storage.getItem(KS), null);
    return v && typeof v === 'object' ? { ...DEFAULT_SETTINGS, ...v } : { ...DEFAULT_SETTINGS };
  };
  return {
    getTexts, getSettings,
    saveText({ id, title, body, marks }) {
      if (!String(body).trim()) return null;
      const all = getTexts();
      const cur = id && all.find((t) => t.id === id);
      const t = { id: id || newId(), title: String(title).trim() || String(body).trim().slice(0, 24), body: String(body).trim(), marks: marks ?? (cur ? cur.marks : []), learned: cur ? cur.learned : [], ja: cur ? cur.ja : {}, updatedAt: Date.now() };
      return write(KT, cur ? all.map((x) => (x.id === t.id ? t : x)) : [t, ...all]) ? t : null;
    },
    deleteText: (id) => write(KT, getTexts().filter((t) => t.id !== id)),
    toggleMark(id, sentence) {
      const all = getTexts(); const t = all.find((x) => x.id === id); if (!t) return false;
      const has = t.marks.includes(sentence);
      t.marks = has ? t.marks.filter((m) => m !== sentence) : [...t.marks, sentence];
      return write(KT, all) ? !has : has;
    },
    setLearned(id, sentence, on) {
      const all = getTexts(); const t = all.find((x) => x.id === id); if (!t) return false;
      const has = t.learned.includes(sentence);
      if (on === has) return has;
      t.learned = on ? [...t.learned, sentence] : t.learned.filter((m) => m !== sentence);
      return write(KT, all) ? on : has;
    },
    toggleLearned(id, sentence) {
      const t = getTexts().find((x) => x.id === id); if (!t) return false;
      return this.setLearned(id, sentence, !t.learned.includes(sentence));
    },
    setJaMany(id, map) {
      const all = getTexts(); const t = all.find((x) => x.id === id); if (!t) return false;
      const next = { ...t.ja };
      for (const [k, v] of Object.entries(map)) { if (String(v).trim()) next[k] = String(v).trim(); else delete next[k]; }
      t.ja = next;
      return write(KT, all);
    },
    setJa(id, sentence, ja) { return this.setJaMany(id, { [sentence]: ja }); },
    saveSettings: (s) => write(KS, s),
    exportJSON: () => JSON.stringify({ exportedAt: new Date().toISOString(), texts: getTexts(), settings: getSettings() }, null, 2),
  };
}
