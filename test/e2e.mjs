// End-to-end check. Loads the extension in headless Chromium, plays a synthetic
// recording of key clicks into a fake microphone, types into an editable test
// page, and checks what the extension did to the text.
//
// The recording is a quiet room with a click every 20 ms, so that whenever a
// key is pressed there is a click close enough to count as its sound (the test
// cannot line clicks up with key presses). For 5.5 seconds the clicks are at a
// normal level, then for 2.5 seconds they are much louder, and it repeats. So words typed during a loud stretch must come out big (or in
// capitals, depending on the site's mode), and the rest must be left alone.
//
// Two addresses for the same local server stand in for two sites with
// different modes: localhost is in "size" mode, 127.0.0.1 in "caps" or "bold".
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = await mkdtemp(path.join(tmpdir(), 'apmle-'));
const BASE_PX = 13; // the test page's text size

// ---- the fake microphone ------------------------------------------------
function clicksWav() {
  const rate = 48000, seconds = 8, n = rate * seconds;
  let seed = 7;
  const rand = () => { // small deterministic generator, 0..1
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = (rand() + rand() + rand() - 1.5) * 0.0005; // room noise
  for (let c = 0; c < n; c += rate / 50) {
    const loud = c / rate >= 5.5;
    const amp = 3 * 10 ** ((-36 + (rand() * 4 - 2) + (loud ? 17 : 0)) / 20);
    for (let i = 0; i < rate * 0.005 && c + i < n; i++) {
      x[c + i] += amp * (rand() * 2 - 1) * Math.exp(-i / (rate * 0.001));
    }
  }
  const wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  return wav;
}

// ---- set-up -------------------------------------------------------------
// A copy of the extension that is also allowed to run on the local test page.
const ext = path.join(tmp, 'extension');
await cp(path.join(root, 'extension'), ext, { recursive: true });
const manifest = JSON.parse(await readFile(path.join(ext, 'manifest.json'), 'utf8'));
manifest.content_scripts[0].matches.push('http://localhost/*', 'http://127.0.0.1/*');
await writeFile(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
await writeFile(path.join(tmp, 'clicks.wav'), clicksWav());

const PAGE = `<!doctype html><meta charset="utf-8"><title>test</title>
<div id="ed" contenteditable="true" role="textbox" style="font:${BASE_PX}px Arial;padding:20px;min-height:200px;width:700px"><div><br></div></div>`;
const BOXES = `<!doctype html><meta charset="utf-8"><title>boxes</title>
<textarea id="ta" rows="4" cols="70"></textarea>
<input id="in" type="text">
<div id="ce" contenteditable="true" style="font:${BASE_PX}px Arial;padding:20px;min-height:80px;width:700px"><div><br></div></div>`;
const QUILL = `<!doctype html><meta charset="utf-8"><title>quill</title>
<link rel="stylesheet" href="/quill.css"><div id="q"></div>
<script src="/quill.js"></script><script>window.quill = new Quill('#q', { theme: 'snow' });</script>`;
const quillDist = path.join(root, 'node_modules', 'quill', 'dist');
const routes = {
  '/': ['text/html', PAGE],
  '/boxes': ['text/html', BOXES],
  '/quill': ['text/html', QUILL],
  '/quill.js': ['text/javascript', await readFile(path.join(quillDist, 'quill.js'))],
  '/quill.css': ['text/css', await readFile(path.join(quillDist, 'quill.snow.css'))],
};
const server = createServer((req, res) => {
  const [type, body] = routes[req.url] || ['text/plain', ''];
  res.writeHead(routes[req.url] ? 200 : 404, { 'content-type': type });
  res.end(body);
});
await new Promise((done) => server.listen(0, done)); // every local address

const context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
  channel: 'chromium',
  headless: true,
  args: [
    `--disable-extensions-except=${ext}`,
    `--load-extension=${ext}`,
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-audio-capture=${path.join(tmp, 'clicks.wav')}`,
  ],
});

const report = () => page.evaluate((base) => {
  const ed = document.getElementById('ed');
  const spans = [...ed.querySelectorAll('span[data-apmle]')];
  const words = [];
  let run = null;
  for (const s of spans) {
    if (run && run.at(-1).nextSibling === s) run.push(s); else words.push(run = [s]);
  }
  return {
    text: ed.innerText,
    nbsp: (ed.innerHTML.match(/&nbsp;/g) || []).length,
    letters: ed.innerText.replace(/\s/g, '').length,
    spans: spans.length,
    notOneLetter: spans.filter((s) => s.textContent.length !== 1).length,
    nested: ed.querySelectorAll('span[data-apmle] span[data-apmle]').length,
    unsized: spans.filter((s) => !s.style.fontSize).length,
    belowBase: spans.filter((s) => parseFloat(s.style.fontSize) < base).length,
    offStep: spans.filter((s) => ![1.5, 2.25, 3.4, 5].some((x) => Math.abs(parseFloat(s.style.fontSize) - base * x) < 0.06)).length,
    words: words.map((w) => ({
      text: w.map((s) => s.textContent).join(''),
      sizes: [...new Set(w.map((s) => s.style.fontSize))],
    })),
  };
}, BASE_PX);

let page;
try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');

  // 1. Installing opens the microphone page; allowing the mic turns the extension on.
  const mic = context.pages().find((p) => p.url().endsWith('mic.html')) || await context.waitForEvent('page');
  await mic.waitForLoadState();
  await mic.click('#go');
  await mic.waitForFunction(() => document.getElementById('msg').textContent !== '');
  assert.match(await mic.textContent('#msg'), /^It is on/, 'the microphone page reports success');
  assert.deepEqual(await worker.evaluate(() => chrome.storage.local.get('on')), { on: true });
  await worker.evaluate(() => chrome.storage.local.set({ sites: { localhost: 'size', '127.0.0.1': 'caps' } }));

  // 2. Type for long enough to cross two loud stretches of the recording.
  page = await context.newPage();
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.click('#ed');
  const typed = 'this is typed at an even pace so that some of these words land in the loud part and most do not land there';
  for (const ch of typed) {
    await page.keyboard.press(ch === ' ' ? 'Space' : ch);
    await page.waitForTimeout(250);
  }
  await page.keyboard.press('ArrowRight'); // moving the caret ends the last word
  await page.waitForTimeout(400);
  assert.equal(await worker.evaluate(() => chrome.offscreen.hasDocument()), true, 'the listener is running');

  let r = await report();
  console.log('big words:', r.words.map((w) => `${w.text} @ ${w.sizes.join('/')}`).join(', ') || 'none');
  assert.equal(r.text, typed, 'the text is exactly what was typed');
  assert.equal(r.nbsp, 0, 'spaces are ordinary spaces');
  assert.equal(r.notOneLetter, 0, 'each marked span holds one letter');
  assert.equal(r.nested, 0, 'marked spans are never nested');
  assert.equal(r.unsized, 0, 'no leftover unstyled spans once a word has ended');
  assert.equal(r.belowBase, 0, 'nothing is smaller than the normal text size');
  assert.equal(r.offStep, 0, 'every sized letter is at one of the four sizes');
  assert.ok(r.words.length >= 1, 'at least one word was typed in a loud stretch and came out big');
  assert.ok(r.words.every((w) => w.sizes.length === 1), 'every letter of a big word has the same size');
  assert.ok(r.spans < r.letters * 0.6, `most letters stay plain text (${r.spans} of ${r.letters} were sized)`);

  // 3. Editing: new line, delete and retype, then type in the middle of a word.
  await page.keyboard.press('Enter');
  await page.keyboard.type('new line', { delay: 120 });
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('ne', { delay: 120 });
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('X', { delay: 120 });
  await page.keyboard.press('End');
  await page.waitForTimeout(400);
  r = await report();
  assert.equal(r.text, `${typed}\nnew Xline`, 'editing keeps the text and the caret in the right place');
  assert.equal(r.notOneLetter + r.nested + r.unsized + r.belowBase + r.nbsp, 0, 'the markup is still clean after editing');

  // 3b. Deleting big red text, or typing over it, must not bring its look back.
  //     Chrome remembers how deleted text looked and wraps what is typed next in
  //     it (<font color>, <span style="font-size">, <b>); that wrapper is not a
  //     marked span, and every later line would inherit it. Each case starts
  //     from a line as a hard word leaves it, and none may end with a wrapper.
  const edit = await context.newPage();
  await edit.goto(`http://localhost:${server.address().port}/`);
  const RED = `font-size: ${BASE_PX * 5}px; font-weight: bold; color: rgb(217, 43, 28);`;
  const FIRM = `font-size: ${(BASE_PX * 2.25).toFixed(1)}px; font-weight: bold;`;
  const big = (word, look = RED) => [...word].map((c) => `<span data-apmle="" style="${look}">${c}</span>`).join('');
  const start = (html) => edit.evaluate((html) => {
    const ed = document.getElementById('ed');
    ed.innerHTML = html;
    ed.focus();
    let last = ed;
    while (last.lastChild) last = last.lastChild;
    getSelection().collapse(last, last.length); // the caret at the very end
  }, html);
  const press = async (...keys) => { for (const k of keys) { await edit.keyboard.press(k); await edit.waitForTimeout(110); } };
  const say3b = async (text) => { for (const ch of text) await press(ch === ' ' ? 'Space' : ch === '\n' ? 'Enter' : ch); await edit.waitForTimeout(400); };
  const left = () => edit.evaluate(() => {
    const ed = document.getElementById('ed');
    return {
      text: ed.innerText,
      wrappers: ed.querySelectorAll('font, b, strong, span:not([data-apmle])').length,
      empty: [...ed.querySelectorAll('[data-apmle]')].filter((s) => s.textContent.length !== 1).length,
      html: ed.innerHTML,
    };
  });
  const selectWord = ['Shift+ArrowLeft', 'Shift+ArrowLeft', 'Shift+ArrowLeft'];
  for (const [name, html, keys, text, want] of [
    ['select all and delete', `<div>${big('mad')}</div><div>${big('angry')}</div>`, ['ControlOrMeta+a', 'Backspace'], 'ab cd\nef gh', 'ab cd\nef gh'],
    ['select all and delete, then a space first', `<div>${big('mad')}</div>`, ['ControlOrMeta+a', 'Backspace'], ' ab cd', ' ab cd'],
    ['backspace a whole red word away', `<div>${big('mad')}</div>`, ['Backspace', 'Backspace', 'Backspace'], 'ab cd', 'ab cd'],
    ['select a red word and delete it', `<div>hi ${big('mad')}</div>`, [...selectWord, 'Backspace'], 'ab cd', 'hi ab cd'],
    ['type over a red word', `<div>hi ${big('mad')}</div>`, selectWord, 'ab cd', 'hi ab cd'],
    ['type over everything', `<div>${big('mad')}</div><div>${big('angry')}</div>`, ['ControlOrMeta+a'], 'ab cd\nef', 'ab cd\nef'],
    ['a bold word that is not red', `<div>${big('firm', FIRM)}</div>`, ['ControlOrMeta+a', 'Backspace'], 'ab cd', 'ab cd'],
    ['Enter twice after a red word', `<div>hi ${big('mad')}</div>`, [], '\n\nab cd', 'hi mad\n\n\nab cd'], // a blank line reads back as two line ends
  ]) {
    await start(html);
    await press(...keys);
    await say3b(text);
    const got = await left();
    assert.equal(got.text.replace(/\u00a0/g, ' ').trimEnd(), want, `${name}: the text is what was typed`);
    assert.equal(got.wrappers, 0, `${name}: the deleted text's look does not come back (${got.html})`);
    assert.equal(got.empty, 0, `${name}: no empty marked span is left on a blank line (${got.html})`);
  }
  // The writer's own bold and colour is theirs: deleting and retyping keeps it.
  await start('<div><b><font color="#ff0000">mine</font></b></div>');
  await press('Backspace', 'Backspace', 'Backspace', 'Backspace');
  await say3b('ab cd');
  assert.equal(await edit.locator('#ed b').count() + await edit.locator('#ed font[color="#ff0000"]').count(), 2, 'formatting the writer chose is left alone');
  await edit.close();

  // 4. Switched off: the mic is released, and typing right after a big letter stays normal.
  await worker.evaluate(() => chrome.storage.local.set({ on: false }));
  await page.waitForTimeout(300);
  assert.equal(await worker.evaluate(() => chrome.offscreen.hasDocument()), false, 'turning it off closes the listener');
  const before = r.spans;
  await page.evaluate(() => {
    const z = document.createElement('span');
    z.setAttribute('data-apmle', '');
    z.style.fontSize = '65px';
    z.id = 'z';
    z.textContent = 'Z';
    document.getElementById('ed').lastElementChild.append(z);
    getSelection().collapse(z.firstChild, 1);
  });
  await page.keyboard.type('ab c', { delay: 80 });
  await page.waitForTimeout(200);
  r = await report();
  assert.ok(r.text.endsWith('Zab c'), 'typing still works when off');
  assert.equal(await page.textContent('#z'), 'Z', 'text typed after a big letter does not join it');
  assert.equal(r.spans, before + 1, 'nothing new is sized while off');

  // 5. Capitals mode, on the "other site". Words typed in a loud stretch are
  //    retyped in capitals; every word is wholly one case; nothing else changes.
  await worker.evaluate(() => chrome.storage.local.set({ on: true }));
  const other = `http://127.0.0.1:${server.address().port}`;
  const say = 'one two three four five six seven eight nine ten eleven twelve ok';
  const typeInto = async (selector) => {
    await page.click(selector);
    for (const ch of say) {
      await page.keyboard.press(ch === ' ' ? 'Space' : ch);
      await page.waitForTimeout(200);
    }
    await page.waitForTimeout(400);
  };
  const checkCaps = (got, where) => {
    const words = got.trim().split(/\s+/);
    const shouted = words.filter((w) => w === w.toUpperCase());
    console.log(`${where}:`, got.trim());
    assert.equal(got.trim().toLowerCase(), say, `${where}: the words are the ones typed`);
    assert.ok(words.every((w) => w === w.toUpperCase() || w === w.toLowerCase()), `${where}: no word is half in capitals`);
    assert.ok(shouted.length >= 1, `${where}: a word typed in a loud stretch is in capitals`);
    assert.ok(shouted.length < words.length, `${where}: words typed normally are left alone`);
    return shouted;
  };

  await page.goto(`${other}/boxes`);
  await typeInto('#ta');
  checkCaps(await page.inputValue('#ta'), 'text area');

  await typeInto('#in');
  assert.equal(await page.inputValue('#in'), say, 'single-line inputs are never touched');

  await typeInto('#ce');
  checkCaps(await page.innerText('#ce'), 'editable box');
  assert.equal(await page.locator('#ce b, #ce strong, #ce span[data-apmle]').count(), 0, 'capitals mode adds no formatting');

  await page.goto(`${other}/quill`);
  await typeInto('.ql-editor');
  checkCaps(await page.evaluate(() => window.quill.getText()), 'Quill');

  // 6. Bold mode: the same, and finished loud words are bold. Typing after
  //    them is not.
  await worker.evaluate(() => chrome.storage.local.set({ sites: { localhost: 'size', '127.0.0.1': 'bold' } }));
  const checkBold = (shouted, bolded, where) => {
    console.log(`${where}, bold:`, bolded.join(' | '));
    assert.ok(bolded.length >= 1, `${where}: a loud word was made bold`);
    assert.ok(bolded.every((b) => b.trim() && b.trim() === b.trim().toUpperCase() && shouted.includes(b.trim())),
      `${where}: only whole words in capitals are bold`);
  };

  await page.goto(`${other}/boxes`);
  await typeInto('#ce');
  let shouted = checkCaps(await page.innerText('#ce'), 'editable box (bold mode)');
  checkBold(shouted, await page.locator('#ce b, #ce strong').allInnerTexts(), 'editable box');

  await page.goto(`${other}/quill`);
  await typeInto('.ql-editor');
  shouted = checkCaps(await page.evaluate(() => window.quill.getText()), 'Quill (bold mode)');
  checkBold(shouted, await page.evaluate(() =>
    window.quill.getContents().ops.filter((op) => op.attributes && op.attributes.bold).map((op) => op.insert)), 'Quill');

  // 6b. Bold-looking capitals: a loud word is retyped in capitals made of bold
  //     look-alike letters (separate characters, each two units long in a
  //     string). Every word is wholly plain or wholly in them, the words are
  //     still the ones typed, and no formatting is added.
  await worker.evaluate(() => chrome.storage.local.set({ sites: { localhost: 'size', '127.0.0.1': 'boldcaps' } }));
  const unbold = (t) => t.replace(/[\u{1d5d4}-\u{1d5ed}]/gu, (c) => String.fromCharCode(97 + c.codePointAt(0) - 0x1d5d4));
  const checkBoldCaps = (got, where) => {
    const words = got.trim().split(/\s+/);
    const heavy = words.filter((w) => /^[\u{1d5d4}-\u{1d5ed}]+$/u.test(w));
    console.log(`${where}:`, got.trim());
    assert.equal(unbold(got.trim()), say, `${where}: the words are the ones typed`);
    assert.ok(words.every((w) => heavy.includes(w) || /^[a-z]+$/.test(w)), `${where}: every word is wholly plain or wholly in bold capitals`);
    assert.ok(heavy.length >= 1, `${where}: a word typed in a loud stretch is in bold capitals`);
    assert.ok(heavy.length < words.length, `${where}: words typed normally are left alone`);
  };
  await page.goto(`${other}/boxes`);
  await typeInto('#ta');
  checkBoldCaps(await page.inputValue('#ta'), 'text area (bold capitals)');
  await typeInto('#in');
  assert.equal(await page.inputValue('#in'), say, 'single-line inputs are never touched in this mode either');
  await typeInto('#ce');
  checkBoldCaps(await page.innerText('#ce'), 'editable box (bold capitals)');
  assert.equal(await page.locator('#ce b, #ce strong, #ce span[data-apmle]').count(), 0, 'bold capitals mode adds no formatting');
  await page.goto(`${other}/quill`);
  await typeInto('.ql-editor');
  checkBoldCaps(await page.evaluate(() => window.quill.getText()), 'Quill (bold capitals)');

  // 7. The popup opens without errors and its master switch works.
  const popup = await context.newPage();
  const popupErrors = [];
  popup.on('pageerror', (err) => popupErrors.push(err.message));
  await popup.goto(mic.url().replace('mic.html', 'popup.html'));
  await popup.waitForSelector('#host:not(:empty)');
  await popup.click('.switch');
  assert.deepEqual(await worker.evaluate(() => chrome.storage.local.get('on')), { on: false }, 'the popup switch turns it off');
  assert.deepEqual(popupErrors, [], 'the popup has no script errors');

  console.log('ok');
} finally {
  await context.close();
  server.close();
  await rm(tmp, { recursive: true, force: true });
}
