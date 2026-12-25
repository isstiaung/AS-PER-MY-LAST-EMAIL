// Checks of the scoring arithmetic in extension/score.js, with made-up typing:
// ordinary keystrokes scatter around a normal level, deliberate ones are 15 dB
// louder. No browser and no microphone; it runs in a moment.

import assert from 'node:assert/strict';
import { createScorer, loudest, median } from '../extension/score.js';

let seed = 7;
const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const bell = () => { let u = 0; for (let i = 0; i < 12; i++) u += rand(); return u - 6; };
const LETTERS = 'etaoinshrdlucmfwypvbgk';
const letter = () => LETTERS[Math.floor(rand() ** 1.7 * LETTERS.length)]; // common letters more often
const SCATTER = 3, HARD = 15;
const DEAD = 3.3; // content.js: a word starts to grow above this score
const calm = (s, n, shift = 0) => { for (let i = 0; i < n; i++) s.score(letter(), shift + bell() * SCATTER); };
const angry = (s, n, share) => { for (let i = 0; i < n; i++) s.score(letter(), bell() * SCATTER + (rand() < share ? HARD : 0)); };
// What a level would score right now, without the question itself teaching anything.
const probe = (s, code, db) => createScorer(structuredClone(s.state())).score(code, db);
const typical = (runs, fn) => median(Array.from({ length: runs }, fn));

// 1. A hard hit reads the same before, during and after an angry stretch.
for (const [keys, share] of [[60, 0.7], [120, 0.7], [60, 1]]) {
  const drift = typical(100, () => {
    const s = createScorer(); calm(s, 300);
    const before = probe(s, 'KeyX', HARD);
    angry(s, keys, share);
    return before - probe(s, 'KeyX', HARD);
  });
  assert.ok(Math.abs(drift) < 0.45, `the same hard hit scores the same after ${keys} keys with ${share * 100}% hard hits (moved ${drift.toFixed(2)})`);
}

// 2. Hitting one key hard again and again does not teach it that the key is loud.
{
  const drop = typical(100, () => {
    const s = createScorer(); calm(s, 300);
    const first = s.score('KeyQ', HARD);
    let last = first;
    for (let h = 0; h < 11; h++) { calm(s, 8); last = s.score('KeyQ', HARD); }
    return first - last;
  });
  assert.ok(drop < 0.6, `the twelfth hard hit on one key scores like the first (dropped ${drop.toFixed(2)})`);
}

// 3. A key that really is louder than the rest is still learned from ordinary typing.
{
  const left = typical(100, () => {
    const s = createScorer(); calm(s, 300);
    for (let i = 0; i < 40; i++) { s.score('Space', 5 + bell() * SCATTER); calm(s, 5); }
    return probe(s, 'Space', 5);
  });
  assert.ok(Math.abs(left) < 0.9, `an ordinary press of a key that is 5 dB louder scores near 0 once learned (${left.toFixed(2)})`);
}

// 4. The whole setup gets louder (laptop moved, mic level raised): normal catches up.
{
  const after = typical(50, () => {
    const s = createScorer(); calm(s, 300);
    calm(s, 500, 7);
    return probe(s, 'KeyX', 7);
  });
  assert.ok(after < 1, `ordinary typing reads as ordinary again within 500 keys of a 7 dB jump (${after.toFixed(2)})`);
}

// 5. The whole setup gets quieter: hard hits are found again.
{
  const after = typical(50, () => {
    const s = createScorer(); calm(s, 300);
    calm(s, 225, -7);
    return Math.min(probe(s, 'KeyX', HARD - 7), probe(s, 'e', HARD - 7));
  });
  assert.ok(after > 4, `a hard hit is big again within 225 keys of a 7 dB drop, on a common key and on one not typed since (${after.toFixed(2)})`);
}

// 6. Starting out angry does not leave it stuck: calm typing settles at 0.
{
  const after = typical(50, () => {
    const s = createScorer(); angry(s, 30, 1); calm(s, 200);
    const unseen = probe(s, 'KeyX', 0), common = probe(s, 'e', 0);
    return Math.abs(unseen) > Math.abs(common) ? unseen : common;
  });
  assert.ok(Math.abs(after) < 0.6, `calm typing scores about 0 within 200 keys of an angry first 30 (${after.toFixed(2)})`);
}

// 7. The same sound reads the same wherever it falls across the audio blocks.
{
  const rate = 48000, block = 128;
  const scatter = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
  for (const decayMs of [1, 3, 6, 12]) {
    const levels = [];
    for (let run = 0; run < 600; run++) {
      const x = new Float32Array(rate * 0.12);
      const start = Math.floor(rate * 0.04 + rand() * block * 4), tone = 1800 + rand() * 400, phase = rand() * 6.28;
      for (let i = 0; start + i < x.length; i++) x[start + i] = Math.sin(phase + 6.283 * tone * i / rate) * Math.exp(-i / (rate * decayMs / 1000));
      const t = [], e = [];
      for (let b = 0; b + block <= x.length; b += block) {
        let sum = 0;
        for (let i = 0; i < block; i++) sum += x[b + i] ** 2;
        t.push((b + block / 2) / rate * 1000); e.push(sum / block);
      }
      levels.push(loudest(t, e, 20, 100).db);
    }
    assert.ok(scatter(levels) < 0.3, `a ${decayMs} ms click reads within 0.3 dB wherever it lands (${scatter(levels).toFixed(2)})`);
  }
  assert.equal(loudest([1, 2, 3], [1, 1, 1], 10, 20), null, 'no audio in the window gives no reading');
  assert.equal(loudest([1, 2, 3], [0.1, 0.1, 0.1], 2, 2).db.toFixed(1), '-10.0', 'a window shorter than the stretch still reads');
}

// 8. A very even typist. Most keys sit within a dB of each other, but one in
//    five lands 4 to 6 dB above the middle without being meant. Those must not
//    count as hard (content.js starts sizing above a score of 2.2), and a hit
//    that is meant, 12 dB up, still must.
{
  const even = (s, n) => { for (let i = 0; i < n; i++) s.score(letter(), bell() * 0.9 + (rand() < 0.2 ? 4 + rand() * 2 : 0)); };
  const [stray, meant] = [6, 12].map((db) => typical(100, () => { const s = createScorer(); even(s, 300); return probe(s, 'KeyX', db); }));
  assert.ok(stray < DEAD, `an even typist's stray 6 dB key is not a hard hit (scored ${stray.toFixed(2)})`);
  assert.ok(meant > DEAD, `their deliberate 12 dB hit still is (scored ${meant.toFixed(2)})`);
}

// 9. Trying it out by slamming the very first keys. "Normal" starts far too high
//    and comes back down, and no key may be left believing it is a quiet one:
//    an ordinary press of every letter scores as ordinary, and a slam as a slam.
{
  const worst = typical(50, () => {
    const s = createScorer();
    for (let i = 0; i < 32; i++) s.score(letter(), 28 + bell() * 4);
    calm(s, 400);
    return Math.max(...[...LETTERS].map((c) => probe(s, c, 0)));
  });
  assert.ok(worst < 1.5, `after slamming the first 32 keys, an ordinary press of any letter is ordinary again (worst ${worst.toFixed(2)})`);
}

// 10. A typist whose ordinary keys vary a lot, with a tail of louder ones (as
//     measured on a real keyboard: up to 9 dB above the middle in plain typing).
//     "Normal" must stay at the middle of their typing, not sink towards the
//     quiet presses, and plain typing must almost never start a word growing.
{
  const wide = () => bell() * 2.7 + (rand() < 0.3 ? rand() * 9 : 0);
  const [middle, grown] = [0, 1].map((which) => typical(50, () => {
    const s = createScorer();
    const levels = Array.from({ length: 900 }, wide);
    const scores = levels.map((db) => s.score(letter(), db));
    return which ? scores.slice(300).filter((x) => x > DEAD).length / 600 : probe(s, 'KeyX', median(levels));
  }));
  assert.ok(Math.abs(middle) < 0.4, `the middle of a varied typist's keys scores about 0 (${middle.toFixed(2)})`);
  assert.ok(grown < 0.02, `fewer than 1 in 50 of their plain keys would start a word growing (${(grown * 100).toFixed(1)}%)`);
}

console.log('scoring ok');
