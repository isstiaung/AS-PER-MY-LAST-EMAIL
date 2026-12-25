// The arithmetic behind "how hard was that key hit?". Nothing here touches the
// microphone or the browser, so test/score.test.mjs can run it directly.

export const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[s.length >> 1];
};

// ---- reading the level of one keystroke -------------------------------
// `t` and `e` are the loudness history: the time and the energy of each ~2.7 ms
// block of audio. A keystroke's level is the loudest stretch of SPAN blocks in
// a row (about 11 ms, the body of a key's sound) between `from` and `to`. One
// block on its own reads up to 3 dB differently depending on where the sound
// happens to fall across the block edges; a stretch does not.
export const SPAN = 4;
export function loudest(t, e, from, to) {
  let hi = t.length - 1;
  while (hi >= 0 && t[hi] > to) hi--;
  let lo = hi;
  while (lo >= 0 && t[lo] >= from) lo--;
  lo++;
  if (hi < lo) return null;
  const w = Math.min(SPAN, hi - lo + 1);
  let sum = 0;
  for (let i = lo; i < lo + w; i++) sum += e[i];
  let best = sum, at = lo;
  for (let i = lo + w; i <= hi; i++) {
    sum += e[i] - e[i - w];
    if (sum > best) { best = sum; at = i - w + 1; }
  }
  return { db: 10 * Math.log10(best / w + 1e-12), t: (t[at] + t[at + w - 1]) / 2 };
}

// ---- comparing it with this typist's normal ---------------------------
const WINDOW = 150;  // keystrokes that define "normal"
const PER_KEY = 30;  // remembered per key
const WARMUP = 30;   // the first keystrokes all count, there is nothing to compare with yet
// A hit scoring above LEARN is taken as deliberate and does not move "normal",
// so a hard hit reads the same at the end of an angry paragraph as at its start.
// LEARN is the score at which a word starts to grow (`dead` in content.js; keep
// the two the same). It was lower once, and then the louder of a typist's
// ordinary keys never counted either: "normal" sank towards their quietest
// presses, and ordinary typing read as loud.
// The exception is for when the whole setup really did get louder (laptop moved,
// mic level changed). Then no keystroke is ordinary any more, so after RUN
// keystrokes in a row without one scoring ORDINARY or less, every VALVE-th loud
// hit counts after all, held down to LEARN. Normal catches up within a few
// hundred keystrokes instead of never. A key that is always loud is caught up
// with the same way, from its own hits.
const LEARN = 3.3;
const ORDINARY = 0.5;
const RUN = 8;
const VALVE = 6;
// Keys do differ, the ones by the microphone are louder, but only by a few dB.
// A key is never taken to be further than this from the rest. Without the limit
// a stretch where "normal" was wrong (the first keys ever typed were slammed)
// taught some keys that they were 16 dB quiet, and from then on every ordinary
// press of them read as a slam, which also stopped them from being corrected.
const KEY_MAX = 4;

export function createScorer(saved = {}) {
  const recent = saved.recent || []; // levels of ordinary keystrokes: their middle is "normal"
  const off = saved.off || [];       // how far each of them was from what was expected of its key
  const keys = saved.keys || {};     // per key: how much louder or quieter it is than normal
  let held = 0;
  let run = 0; // keystrokes since an ordinary one
  const heldKey = {};

  // How much ordinary keystrokes vary, in dB, from the quieter half of them.
  // Never taken as less than 3 dB: a very even typist's quieter half sits within
  // a dB or so, but about one of their ordinary keys in five still lands 4 to
  // 6 dB above the middle, and a smaller unit turned those into big words.
  const spread = () => {
    if (off.length < 20) return 3;
    const s = [...off].sort((x, y) => x - y);
    return Math.min(4.5, Math.max(3, (s[s.length >> 1] - s[s.length >> 2]) / 0.674));
  };
  const near = (db) => Math.max(-KEY_MAX, Math.min(KEY_MAX, db));
  const keyOffset = (code) => {
    const r = keys[code];
    return r && r.length ? near(median(r) * r.length / (r.length + 4)) : 0;
  };
  const push = (list, value, max) => { list.push(value); if (list.length > max) list.shift(); };

  return {
    // How far above a normal keystroke a level of `db` on key `code` is, in units
    // of the typist's own usual variation. 0 is a typical key press.
    score(code, db) {
      const offset = keyOffset(code);
      // "Normal" is the middle of the levels as heard, not corrected per key: if it
      // leaned on the per-key numbers and they on it, a change in the room would
      // push the two apart and keys seldom typed would read wrong for a long time.
      const normal = recent.length ? median(recent) : db - offset;
      const unit = spread();
      const score = (db - offset - normal) / unit;
      const k = (keys[code] ||= []);
      run = score <= ORDINARY ? 0 : run + 1;
      if (score <= LEARN || recent.length < WARMUP) {
        push(recent, db, WINDOW);
        push(off, db - offset - normal, WINDOW);
        push(k, near(db - normal), PER_KEY);
      } else {
        if (run >= RUN && ++held % VALVE === 0) push(recent, normal + LEARN * unit, WINDOW);
        heldKey[code] = (heldKey[code] || 0) + 1;
        if (heldKey[code] % VALVE === 0) push(k, near(offset + LEARN * unit), PER_KEY);
      }
      return score;
    },
    state: () => ({ recent, off, keys }),
  };
}
