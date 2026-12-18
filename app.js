import { createStore, splitSentences, buildQueue } from './store.js';
import { createPlayer } from './player.js';

const store = createStore(localStorage);
const synth = window.speechSynthesis;
const $app = document.getElementById('app');
const $bar = document.getElementById('bar');
const $warn = document.getElementById('warn');
const state = { view: 'list', id: null, cursor: 0, now: -1, playing: false };
let settings = store.getSettings();

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const warn = (msg) => { $warn.textContent = msg || ''; $warn.hidden = !msg; };

// ---- 音声 ----
const getVoices = () => (synth ? synth.getVoices().filter((v) => /^en/i.test(v.lang)) : [])
  .sort((a, b) => (b.lang === 'en-US') - (a.lang === 'en-US') || a.name.localeCompare(b.name));
const pickVoice = () => {
  const vs = getVoices();
  return vs.find((v) => v.voiceURI === settings.voiceURI) || vs.find((v) => v.lang === 'en-US') || vs[0] || null;
};
const engine = {
  speak(text, { rate, voice }) {
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = (voice && voice.lang) || 'en-US';
      if (voice) u.voice = voice;
      u.rate = rate;
      let done = false;
      const end = () => { if (!done) { done = true; clearTimeout(wd); resolve(); } };
      u.onend = end; u.onerror = end;
      const wd = setTimeout(end, 5000 + (text.length * 160) / rate); // 終了通知が来ない場合の保険
      setTimeout(() => synth.speak(u), 60);
    });
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  cancel: () => synth && synth.cancel(),
};
const player = createPlayer(engine);
if (synth) synth.onvoiceschanged = () => { if (state.view === 'play') renderPlay(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) player.stop(); });

const saveSettings = (patch) => { settings = { ...settings, ...patch }; if (!store.saveSettings(settings)) warn('保存できません（端末の容量を確認してください）'); };
const current = () => store.getTexts().find((t) => t.id === state.id);

// ---- 一覧 ----
function renderList() {
  player.stop();
  const texts = store.getTexts();
  $bar.hidden = true; document.body.classList.remove('hasbar');
  $app.innerHTML = `
    <h1>英語プレイヤー</h1>
    <button class="btn primary fab" id="new">＋ 新しい英語を入れる</button>
    <div class="tlist">${texts.length ? texts.map((t) => `
      <button class="tcard" data-id="${t.id}">
        <div class="n">${esc(t.title)}</div>
        <div class="p">${esc(t.body.replace(/\s+/g, ' '))}</div>
        <div class="m">${splitSentences(t.body).length}文 ・ ★${t.marks.length}</div>
      </button>`).join('') : '<div class="empty">まだありません。<br>自分で作った英語を貼り付けて、聴いてみましょう。</div>'}</div>
    ${texts.length ? '<p><button class="btn" id="export">データを書き出す（バックアップ）</button></p>' : ''}
    <div class="dateline">データはこの端末の中だけに保存されます。</div>`;
  document.getElementById('new').onclick = () => { state.id = null; state.view = 'edit'; render(); };
  $app.querySelectorAll('.tcard').forEach((b) => { b.onclick = () => { state.id = b.dataset.id; state.cursor = 0; state.view = 'play'; render(); }; });
  const ex = document.getElementById('export');
  if (ex) ex.onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([store.exportJSON()], { type: 'application/json' }));
    a.download = 'englishplayer-backup.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}

// ---- 編集 ----
function renderEdit() {
  player.stop();
  const t = state.id ? current() : null;
  $bar.hidden = true; document.body.classList.remove('hasbar');
  $app.innerHTML = `<div class="edit-wrap">
    <div class="top"><button class="btn" id="back">← 戻る</button><div class="t">${t ? '編集' : '新しい英語'}</div></div>
    <div class="card">
      <label for="title" style="margin-top:0">タイトル（なくてもOK）</label>
      <input type="text" id="title" maxlength="60" value="${t ? esc(t.title) : ''}" placeholder="例：自己紹介">
      <label for="body">英語</label>
      <textarea id="body" placeholder="ここに英語を貼り付け。改行や . ? ! で文ごとに分かれます。" autocapitalize="sentences" spellcheck="false">${t ? esc(t.body) : ''}</textarea>
      <div class="dateline" id="cnt"></div>
    </div>
    <button class="btn primary fab" id="save">保存して聴く</button>
    ${t ? '<button class="btn del fab" id="del">この英語を削除</button>' : ''}</div>`;
  const body = document.getElementById('body');
  const count = () => { document.getElementById('cnt').textContent = `${body.value.length}文字 ・ ${splitSentences(body.value).length}文`; };
  body.oninput = count; count();
  document.getElementById('back').onclick = () => { state.view = t ? 'play' : 'list'; render(); };
  document.getElementById('save').onclick = () => {
    const saved = store.saveText({ id: t && t.id, title: document.getElementById('title').value, body: body.value });
    if (!saved) { warn(body.value.trim() ? '保存できません（端末の容量を確認してください）' : '英語を入力してください'); return; }
    warn(''); state.id = saved.id; state.cursor = 0; state.view = 'play'; render();
  };
  const del = document.getElementById('del');
  if (del) del.onclick = () => {
    if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = 'もう一度押すと削除します'; setTimeout(() => { if (del.isConnected) { delete del.dataset.sure; del.textContent = 'この英語を削除'; } }, 3000); return; }
    store.deleteText(t.id); state.view = 'list'; render();
  };
}

// ---- 再生 ----
const SPEEDS = [0.6, 0.8, 1, 1.2];
const REPEATS = [1, 2, 3, 5, 10];
const GAPS = [[0, 'なし'], [1000, '1秒'], [2000, '2秒'], [4000, '4秒']];
const pills = (key, opts, fmt) => `<div class="pills">${opts.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, fmt ? fmt(o) : o]; return `<button data-k="${key}" data-v="${v}" class="${settings[key] === v ? 'on' : ''}">${l}</button>`; }).join('')}</div>`;

function renderPlay() {
  const t = current();
  if (!t) { state.view = 'list'; render(); return; }
  const sents = splitSentences(t.body);
  const marked = new Set(sents.map((s, i) => (t.marks.includes(s) ? i : -1)).filter((i) => i >= 0));
  const voices = getVoices();
  const voice = pickVoice();
  state.cursor = Math.min(state.cursor, Math.max(0, sents.length - 1));
  $app.innerHTML = `
    <div class="top"><button class="btn" id="back">← 一覧</button><div class="t">${esc(t.title)}</div><button class="btn" id="edit">✎ 編集</button></div>
    ${!synth || !voices.length ? '<div class="hint">英語の声が見つかりません。iPhoneの「設定 → アクセシビリティ → 読み上げコンテンツ → 声」で英語の声を追加してください。</div>' : ''}
    <div class="cols"><aside>
    <div class="card">
      <div class="srow"><div class="l">速さ</div>${pills('rate', SPEEDS, (v) => '×' + v)}</div>
      <div class="srow"><div class="l">各文をくり返す回数</div>${pills('repeat', REPEATS, (v) => v + '回')}</div>
      <div class="srow"><div class="l">文のあとの間（自分で言ってみる時間）</div>${pills('gap', GAPS)}</div>
      <div class="srow"><div class="l">最後まで行ったら</div>
        <div class="pills"><button data-k="loopAll" data-v="false" class="${!settings.loopAll ? 'on' : ''}">終わる</button><button data-k="loopAll" data-v="true" class="${settings.loopAll ? 'on' : ''}">くり返す</button></div></div>
      ${voices.length ? `<div class="srow"><div class="l">声</div><select id="voice">${voices.map((v) => `<option value="${esc(v.voiceURI)}" ${voice && v.voiceURI === voice.voiceURI ? 'selected' : ''}>${esc(v.name)}（${esc(v.lang)}）</option>`).join('')}</select></div>` : ''}
    </div>
    <div class="dateline kbd-hint" style="margin:0 2px 8px">キーボード：スペース＝再生/停止　↑↓＝文の移動　Enter＝その文を聴く　S＝★の切り替え</div>
    </aside><section>
    <div class="dateline" style="margin:0 2px 8px">文をタップ＝その文を聴く　★＝くり返したい文（★のみ再生で使えます）</div>
    <div id="sents">${sents.map((s, i) => `
      <div class="sent ${i === state.cursor ? 'cur' : ''} ${i === state.now ? 'now' : ''}" data-i="${i}">
        <button class="star ${marked.has(i) ? 'on' : ''}" aria-label="★" aria-pressed="${marked.has(i)}">${marked.has(i) ? '★' : '☆'}</button>
        <button class="tx">${esc(s)}</button>
      </div>`).join('')}</div></section></div>`;
  renderBar(marked.size);

  document.getElementById('back').onclick = () => { state.view = 'list'; render(); };
  document.getElementById('edit').onclick = () => { state.view = 'edit'; render(); };
  $app.querySelectorAll('[data-k]').forEach((b) => {
    b.onclick = () => { const v = b.dataset.v; saveSettings({ [b.dataset.k]: v === 'true' ? true : v === 'false' ? false : Number(v) }); renderPlay(); };
  });
  const sel = document.getElementById('voice');
  if (sel) sel.onchange = () => saveSettings({ voiceURI: sel.value });

  const play = (queue) => {
    if (!queue.length) { warn('★を付けた文がありません。文の左の☆をタップして選んでください。'); return; }
    warn('');
    player.play({ sentences: sents, queue, loopAll: queue.length > 1 || settings.mode === 'starred' ? settings.loopAll : false, rate: settings.rate, gap: settings.gap, voice: pickVoice() }, {
      onIndex: (i) => setNow(i),
      onState: (p) => { state.playing = p; renderBar(marked.size); },
    });
  };
  $app.querySelectorAll('.sent').forEach((row) => {
    const i = Number(row.dataset.i);
    row.querySelector('.tx').onclick = () => {
      state.cursor = i;
      $app.querySelectorAll('.sent').forEach((r) => r.classList.toggle('cur', r === row));
      play(Array(settings.repeat).fill(i));
    };
    row.querySelector('.star').onclick = () => {
      const on = store.toggleMark(t.id, sents[i]);
      renderPlay();
      void on;
    };
  });
  state.playFn = () => play(buildQueue({ count: sents.length, marked, mode: settings.mode, repeat: settings.repeat, start: state.cursor }));
}

function setNow(i) {
  state.now = i;
  $app.querySelectorAll('.sent').forEach((r) => r.classList.toggle('now', Number(r.dataset.i) === i));
  const row = $app.querySelector(`.sent[data-i="${i}"]`);
  if (row && i >= 0) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function renderBar(markedCount) {
  $bar.hidden = false; document.body.classList.add('hasbar');
  $bar.innerHTML = `<div class="in">
    <div class="seg"><button data-m="all" class="${settings.mode === 'all' ? 'on' : ''}">全部</button><button data-m="starred" class="${settings.mode === 'starred' ? 'on' : ''}">★のみ(${markedCount})</button></div>
    <button class="play ${state.playing ? 'stop' : ''}" id="play">${state.playing ? '■ 停止' : '▶ 再生'}</button></div>`;
  $bar.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => { saveSettings({ mode: b.dataset.m }); renderBar(markedCount); }; });
  document.getElementById('play').onclick = () => { if (player.isPlaying()) player.stop(); else state.playFn(); };
}

// ---- キーボード（PC用）----
function moveCursor(d) {
  const rows = [...$app.querySelectorAll('.sent')];
  if (!rows.length) return;
  state.cursor = Math.max(0, Math.min(rows.length - 1, state.cursor + d));
  rows.forEach((r, i) => r.classList.toggle('cur', i === state.cursor));
  rows[state.cursor].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
document.addEventListener('keydown', (e) => {
  if (state.view !== 'play' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  const row = () => $app.querySelector(`.sent[data-i="${state.cursor}"]`);
  if (e.key === ' ') { e.preventDefault(); if (e.repeat) return; if (player.isPlaying()) player.stop(); else state.playFn(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); moveCursor(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); moveCursor(-1); }
  else if (e.key === 'Enter') { e.preventDefault(); const r = row(); if (r) r.querySelector('.tx').click(); }
  else if (e.key === 's' || e.key === 'S') { e.preventDefault(); const r = row(); if (r) r.querySelector('.star').click(); }
});
document.addEventListener('keyup', (e) => {
  if (state.view === 'play' && e.key === ' ' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) e.preventDefault();
});

function render() {
  ({ list: renderList, edit: renderEdit, play: renderPlay })[state.view]();
  window.scrollTo(0, 0);
}
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
