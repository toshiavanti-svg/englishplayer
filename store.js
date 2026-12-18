export const DEFAULT_SETTINGS = { rate: 1, repeat: 1, gap: 1000, loopAll: false, mode: 'all', voiceURI: '' };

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

const parse = (t, f) => { try { const v = JSON.parse(t); return v ?? f; } catch { return f; } };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export function createStore(storage) {
  const KT = 'ep:texts', KS = 'ep:settings';
  const write = (k, v) => { try { storage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const getTexts = () => {
    const v = parse(storage.getItem(KT), []);
    return Array.isArray(v) ? v.filter((t) => t && typeof t.id === 'string' && typeof t.body === 'string')
      .map((t) => ({ id: t.id, title: typeof t.title === 'string' ? t.title : '', body: t.body, marks: Array.isArray(t.marks) ? t.marks.filter((m) => typeof m === 'string') : [], updatedAt: t.updatedAt || 0 })) : [];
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
      const t = { id: id || newId(), title: String(title).trim() || String(body).trim().slice(0, 24), body: String(body).trim(), marks: marks ?? (cur ? cur.marks : []), updatedAt: Date.now() };
      return write(KT, cur ? all.map((x) => (x.id === t.id ? t : x)) : [t, ...all]) ? t : null;
    },
    deleteText: (id) => write(KT, getTexts().filter((t) => t.id !== id)),
    toggleMark(id, sentence) {
      const all = getTexts(); const t = all.find((x) => x.id === id); if (!t) return false;
      const has = t.marks.includes(sentence);
      t.marks = has ? t.marks.filter((m) => m !== sentence) : [...t.marks, sentence];
      return write(KT, all) ? !has : has;
    },
    saveSettings: (s) => write(KS, s),
    exportJSON: () => JSON.stringify({ exportedAt: new Date().toISOString(), texts: getTexts(), settings: getSettings() }, null, 2),
  };
}
