// 再生制御。engine = { speak(text, {rate, voice}) → Promise, sleep(ms) → Promise, cancel() }
export function createPlayer(engine) {
  let token = 0;
  let playing = false;
  let hooks = {};
  const finish = () => { playing = false; hooks.onState?.(false); hooks.onIndex?.(-1); };
  return {
    isPlaying: () => playing,
    stop() { if (!playing) { engine.cancel(); return; } token++; engine.cancel(); finish(); },
    async play({ sentences, queue, loopAll, rate, gap, voice }, h = {}) {
      const my = ++token;
      engine.cancel();
      if (!queue.length) return;
      hooks = h; playing = true; h.onState?.(true);
      try {
        do {
          for (const idx of queue) {
            if (my !== token) return;
            h.onIndex?.(idx);
            if (my !== token) return;
            await engine.speak(sentences[idx], { rate, voice });
            if (my !== token) return;
            if (gap > 0) await engine.sleep(gap);
            if (my !== token) return;
          }
        } while (loopAll && my === token);
      } finally {
        if (my === token) finish();
      }
    },
  };
}
