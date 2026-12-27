// AS PER MY LAST EMAIL. Runs in the page you are typing in and reacts to how
// hard each key was hit (the hidden listener page works that out from the mic).
// Each site has one of three modes, chosen from the toolbar popup:
//
//   size   Each typed letter briefly gets its own <span>. A word takes the size
//          of the hardest hit in it; words typed normally go back to plain
//          text. Real inline formatting, so it is sent with an email. Only for
//          editors that keep formatting. This is the mode for Gmail.
//   caps   A word with a hard hit is retyped in CAPITALS, through the browser's
//          own text-insertion command so that editors which keep their own copy
//          of the document (chat boxes, Slack, Notion) see ordinary typing.
//   bold   The same, and once the word is finished it is also made bold.
//   boldcaps  The same as caps, but in capitals made of bold look-alike letters.
//          They are separate characters, not formatting, so they stay bold
//          wherever text is plain (X, chat boxes without bold).

(() => {
if (globalThis.__apmle) return; // already running here (injected again when a site is switched on)
globalThis.__apmle = true;

// A score is how far above your normal keystroke a hit was, counted in units of
// your own usual keystroke-to-keystroke variation. 0 is a typical key press.
const CFG = {
  dead: 3.3,    // a word whose hardest hit scores up to this stays at the normal size (LEARN in score.js is the same number)
  step: 1.3,    // every this much above `dead` moves the word up one size
  sizes: [1.5, 2.25, 3.4, 5], // the sizes, as multiples of the normal text size
  bold: 2,      // the first size that is also bold
  red: 3,       // the first size that is also red
  shake: 5.9,   // score of a single hit that shakes the box you are typing in (where red starts)
  shout: 4,     // caps and bold modes: score of a hit that puts its word in capitals
};
const MARK = 'data-apmle';
const HOST = location.hostname;

let on = false;
let sites = {};
const mode = () => (on ? sites[HOST] || (HOST === 'mail.google.com' ? 'size' : 'off') : 'off');
chrome.storage.local.get({ on: false, sites: {} }).then((v) => { on = v.on; sites = v.sites; });
chrome.storage.onChanged.addListener((changes) => {
  if (changes.on) on = changes.on.newValue;
  if (changes.sites) sites = changes.sites.newValue || {};
  closeWord();
  dropShout();
});

// How hard was this key hit? Answers 0 when it can't be told.
function ask(key, done) {
  try {
    chrome.runtime.sendMessage({ to: 'bg', type: 'key', t: key.t, code: key.code }, (res) => {
      done(chrome.runtime.lastError || !res || res.score == null ? 0 : res.score);
    });
  } catch {
    on = false; // the extension was reloaded; this tab needs a refresh to reconnect
    done(0);
  }
}

// ---- loudness → letter -------------------------------------------------
const RAGE = 'rgb(217, 43, 28)';
const RAGE_HEX = '#d92b1c'; // the same red, as Chrome writes it in a <font> tag

function paint(el, score) {
  const root = el.closest('[contenteditable="true"]');
  if (!root) return;
  const base = parseFloat(getComputedStyle(root).fontSize) || 13;
  // A few fixed sizes, not a smooth range: two hits that felt the same differ by
  // a couple of dB, and on a smooth curve that showed as two different sizes.
  const size = Math.max(1, Math.min(CFG.sizes.length, Math.ceil((score - CFG.dead) / CFG.step)));
  el.style.fontSize = (base * CFG.sizes[size - 1]).toFixed(1) + 'px';
  el.style.fontWeight = size >= CFG.bold ? 'bold' : 'normal';
  if (size >= CFG.red) el.style.color = RAGE;
}

// Turn a letter's span back into plain text, keeping the caret where it was.
function unwrap(el) {
  if (!el.isConnected) return;
  const sel = getSelection();
  const text = el.firstChild;
  const caretInside = sel.rangeCount && sel.isCollapsed && el.contains(sel.focusNode);
  const at = caretInside && sel.focusNode === text ? sel.focusOffset : text ? text.length : 0;
  el.replaceWith(...el.childNodes);
  if (caretInside && text) sel.collapse(text, at);
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
function shake(target, over) {
  if (calm.matches || !target) return;
  const amp = Math.min(24, 5 + over * 8);
  const jolt = (d) => ((Math.random() * 2 - 1) * d).toFixed(1);
  const frames = [];
  for (let i = 0; i < 7; i++) {
    const d = amp * (1 - i / 7);
    frames.push({ transform: `translate(${jolt(d)}px, ${jolt(d)}px) rotate(${jolt(d / 14)}deg)` });
  }
  frames.push({ transform: 'none' });
  target.animate(frames, { duration: 320 });
}

// ---- the look of deleted text must not come back -------------------------
// When big, bold or red text is deleted, or typed over, Chrome remembers how it
// looked and wraps the next character typed in that look again: <font color>,
// <span style="font-size">, <b>. Everything typed after it, on every later
// line, would then be big and red without a single hard hit. Those wrappers are
// brand new, so they hold nothing but the character just typed. Take off the
// ones that repeat this extension's formatting; anything else is the writer's.
function shed(node, at) {
  const root = node.parentElement && node.parentElement.closest('[contenteditable="true"]');
  if (!root) return;
  const fresh = [];
  for (let up = node.parentElement; up && up !== root && !up.hasAttribute(MARK); up = up.parentElement) {
    if (up.textContent.length !== 1 || getComputedStyle(up).display !== 'inline') break;
    fresh.push(up);
  }
  if (!fresh.length) return;
  const base = parseFloat(getComputedStyle(root).fontSize) || 13;
  const sizeOf = (el) => {
    const px = /px$/.test(el.style.fontSize) ? parseFloat(el.style.fontSize) : NaN;
    return CFG.sizes.findIndex((x) => Math.abs(px - base * x) < 0.06) + 1; // 0: not one of ours
  };
  const red = (el) => el.style.color === RAGE || (el.getAttribute('color') || '').toLowerCase() === RAGE_HEX;
  const biggest = Math.max(...fresh.map(sizeOf));
  const wasRed = fresh.some(red);
  if (!biggest && !wasRed) return; // nothing of ours in there
  const wasBold = wasRed || biggest >= CFG.bold;
  for (const el of fresh) {
    if (red(el)) { el.style.color = ''; el.removeAttribute('color'); }
    if (sizeOf(el)) el.style.fontSize = '';
    if (wasBold && /^(bold|[6-9]00)$/.test(el.style.fontWeight)) el.style.fontWeight = '';
    if (!el.getAttribute('style')) el.removeAttribute('style');
    const bare = !el.attributes.length && /^(SPAN|FONT)$/.test(el.tagName);
    if (bare || (wasBold && /^(B|STRONG)$/.test(el.tagName))) el.replaceWith(...el.childNodes);
  }
  getSelection().collapse(node, at);
}

// Enter at the end of a big word starts the new line inside a copy of that
// letter's span. While it is empty it only makes the blank line tall.
function plainNewLine() {
  const sel = getSelection();
  const at = sel.focusNode;
  const el = at && sel.isCollapsed && (at.nodeType === Node.ELEMENT_NODE ? at : at.parentElement).closest(`[${MARK}]`);
  if (!el || el.textContent) return;
  const line = el.parentNode;
  const index = [...line.childNodes].indexOf(el);
  el.replaceWith(...el.childNodes);
  sel.collapse(line, index);
}

// ---- give the letter that was just typed its own span ------------------
// Rule kept throughout: one of our spans holds exactly one character.
function isolate(ch) {
  const sel = getSelection();
  if (!sel.isCollapsed) return null;
  const node = sel.focusNode;
  const at = sel.focusOffset;
  if (!node || node.nodeType !== Node.TEXT_NODE || at < 1) return null;

  const space = /\s/.test(ch);
  const got = node.data[at - 1];
  if (got !== ch && !(space && /\s/.test(got))) return null;

  shed(node, at);
  const parent = node.parentNode;
  const mine = parent.nodeType === Node.ELEMENT_NODE && parent.hasAttribute(MARK);
  if (space && !mine) return null; // a space in plain text needs nothing
  if (mine && !space && parent.textContent.length === 1) { // a fresh line that inherited our span
    parent.removeAttribute('style');
    return parent;
  }

  // Cut the character into its own text node: [before][chNode][after]
  const chNode = node.splitText(at - 1);
  const after = chNode.splitText(1);

  let el = chNode; // spaces stay plain text, just moved out of the neighbouring span
  if (!space) {
    el = document.createElement('span');
    el.setAttribute(MARK, '');
  }

  if (mine) {
    // The caret was inside a neighbouring letter's span. Move the new character out.
    let tail = null;
    if (after.data || after.nextSibling) {
      tail = parent.cloneNode(false);
      while (chNode.nextSibling) tail.append(chNode.nextSibling);
    }
    parent.after(el);
    if (el !== chNode) el.append(chNode);
    if (tail) { if (tail.textContent) el.after(tail); }
    if (!parent.textContent) parent.remove();
  } else {
    // Chrome types the space before this letter as a non-breaking one. Make it an
    // ordinary space again so the line can still wrap there.
    const d = node.data;
    if (d.endsWith('\u00a0')) {
      const alone = d.length === 1
        ? !!node.previousSibling && node.previousSibling.nodeName !== 'BR'
        : !/\s/.test(d[d.length - 2]);
      if (alone) node.data = d.slice(0, -1) + ' ';
    }
    chNode.replaceWith(el);
    el.append(chNode);
    // After a delete, Chrome can carry one of our spans forward as a wrapper for
    // whatever is typed next. It is no longer a single letter, so un-mark it.
    for (let up = el.parentElement.closest(`[${MARK}]`); up; up = up.parentElement.closest(`[${MARK}]`)) {
      up.removeAttribute(MARK);
      up.removeAttribute('style');
    }
  }
  if (node.isConnected && !node.data) node.remove();
  if (after.isConnected && !after.data) after.remove();

  sel.collapse(chNode, 1);
  return space ? null : el;
}

// ---- size mode: words ----------------------------------------------------
// Letters typed one after another without a space are one word, and the whole
// word takes the size of its hardest hit: one angry key is enough. Moving the
// caret, clicking, pasting or leaving the box also ends the word.
let word = null; // { els, max, waiting, closed }

function settle(w) {
  if (w.max > CFG.dead) {
    for (const el of w.els) if (el.isConnected) paint(el, w.max);
  } else if (w.closed && !w.waiting) {
    for (const el of w.els) unwrap(el); // a normal word goes back to plain text
  }
}

function closeWord() {
  const w = word;
  word = null;
  if (!w) return;
  w.closed = true;
  settle(w);
}

function sizeInput(e, key) {
  const root = e.target.closest ? e.target.closest('[contenteditable="true"]') : null;
  let el = null;
  try { el = isolate(e.data); } catch (err) { console.warn('AS PER MY LAST EMAIL:', err); }

  if (/\s/.test(e.data)) closeWord();
  let w = null;
  if (el) {
    w = word ||= { els: [], max: 0, waiting: 0, closed: false };
    w.els.push(el);
    w.waiting++;
    if (w.max > CFG.dead) paint(el, w.max); // joins an already-loud word at its size
  }

  ask(key, (score) => {
    if (w) {
      w.waiting--;
      if (score > w.max) w.max = score;
      settle(w);
    }
    if (score > CFG.shake && root) shake(root.closest('[role="dialog"]') || root, score - CFG.shake);
  });
}

// Not in size mode (switched off, or changed, mid-email): still stop new text
// from growing inside a big letter that is already there.
function leaveBigLetter(e) {
  const at = getSelection().focusNode;
  if (at && at.parentElement && at.parentElement.hasAttribute(MARK)) {
    try { const el = isolate(e.data); if (el) unwrap(el); } catch {}
  }
}

// ---- caps and bold modes --------------------------------------------------
// The word being typed (`cur`) and the one just finished (`prev`) are tracked
// as text. `prev` is kept only until its last keystroke has been measured;
// `trail` is what has been typed after it since, so it can still be found.
let cur = null;
let prev = null;
let busy = false; // true while this script is editing, so it ignores its own events

const fieldOf = (t) =>
  t instanceof HTMLTextAreaElement ? t
  : t.isContentEditable ? t.closest('[contenteditable]:not([contenteditable="false"])') || t
  : null;

function dropShout() {
  if (cur) cur.dead = true;
  if (prev) prev.dead = true;
  cur = prev = null;
}

// Bold look-alike letters and digits (Unicode's "mathematical sans-serif bold").
// Each is one character to the reader but two units in a JavaScript string.
const HEAVY = { A: 0x1d5d4, a: 0x1d5ee, 0: 0x1d7ec };
const heavy = (s) => s.replace(/[A-Za-z0-9]/g, (c) => {
  const n = c.charCodeAt(0);
  return String.fromCodePoint(n < 58 ? HEAVY[0] + n - 48 : n < 91 ? HEAVY.A + n - 65 : HEAVY.a + n - 97);
});
const light = (s) => s.replace(/[\u{1d5d4}-\u{1d607}\u{1d7ec}-\u{1d7f5}]/gu, (c) => {
  const p = c.codePointAt(0);
  return String.fromCharCode(p >= HEAVY[0] ? 48 + p - HEAVY[0] : p >= HEAVY.a ? 97 + p - HEAVY.a : 65 + p - HEAVY.A);
});
// What a shouted word should read: capitals, in bold letters if the site's mode says so.
const shouted = (text) => {
  const upper = light(text).toUpperCase();
  return mode() === 'boldcaps' ? heavy(upper) : upper;
};

// Select the word that ends `trail` characters before the caret, check it is
// the text we think it is, run `edit` on it, and put the caret back.
function withWord(field, text, trail, edit) {
  const same = (a) => light(a).replace(/\u00a0/g, ' ').toUpperCase() === light(text).toUpperCase();
  busy = true;
  try {
    if (field instanceof HTMLTextAreaElement) {
      if (document.activeElement !== field || field.selectionStart !== field.selectionEnd) return false;
      const end = field.selectionStart - trail;
      const start = end - text.length;
      if (start < 0 || !same(field.value.slice(start, end))) return false;
      field.setSelectionRange(start, end);
      const grew = edit();
      const caret = end + grew + trail;
      field.setSelectionRange(caret, caret);
      return true;
    }
    const sel = getSelection();
    if (!sel.rangeCount || !sel.isCollapsed || !field.contains(sel.focusNode)) return false;
    for (let i = 0; i < trail; i++) sel.modify('move', 'backward', 'character');
    for (let i = [...text].length; i > 0; i--) sel.modify('extend', 'backward', 'character'); // by character, not by string unit
    const ok = same(sel.toString());
    if (ok) edit();
    sel.collapseToEnd();
    for (let i = 0; i < trail; i++) sel.modify('move', 'forward', 'character');
    return ok;
  } finally {
    busy = false;
  }
}

function applyShout(w) {
  if (!w.dead && w.loud) {
    const upper = shouted(w.text);
    if (upper !== w.text) {
      const done = withWord(w.field, w.text, w.trail.length, () => {
        document.execCommand('insertText', false, upper);
        return upper.length - w.text.length;
      });
      if (done) w.text = upper; else w.dead = true; // the text moved under us: leave it alone
    }
  }
  // Bold waits until the word is finished and the next one has been started.
  // By then the caret is outside the bold, so typing carries on as normal, and
  // the space after the word has settled into an ordinary space.
  const toBold = !w.dead && w.loud && w.closed && !w.bolded && w.field.isContentEditable && mode() === 'bold';
  if (toBold && !w.waiting && /\s\S$/.test(w.trail)) {
    w.bolded = true;
    withWord(w.field, w.text, w.trail.length, () => document.execCommand('bold'));
  }
  if (prev === w && (w.dead || (!w.waiting && !(toBold && !w.bolded)))) prev = null;
}
const later = (w) => setTimeout(applyShout, 0, w);

function shoutInput(e, key) {
  const field = fieldOf(e.target);
  if (!field) return;
  const ch = e.data;
  if (prev) {
    if (prev.field === field && prev.trail.length < 24) { prev.trail += ch; later(prev); }
    else { prev.dead = true; prev = null; }
  }
  if (cur && cur.field !== field) { cur.dead = true; cur = null; }

  if (/\s/.test(ch)) { // the word is finished
    if (cur) {
      if (prev) prev.dead = true;
      prev = cur;
      cur = null;
      prev.closed = true;
      prev.trail = ch;
      later(prev);
    }
    ask(key, (score) => { if (score > CFG.shake) shake(field, score - CFG.shake); });
    return;
  }

  const w = cur ||= { field, text: '', trail: '', waiting: 0, loud: false, closed: false, dead: false, bolded: false };
  w.text += ch;
  w.waiting++;
  if (w.loud) later(w); // a letter added to a word that is already shouting
  ask(key, (score) => {
    w.waiting--;
    if (score > CFG.shout) w.loud = true;
    if (score > CFG.shake) shake(field, score - CFG.shake);
    later(w);
  });
}

function shoutDelete() {
  if (prev) { prev.dead = true; prev = null; }
  if (!cur) return;
  cur.text = [...cur.text].slice(0, -1).join(''); // one character, which a bold letter is
  if (!cur.text) { cur.dead = true; cur = null; }
}

// ---- typing ------------------------------------------------------------
const KEEPS_WORD = new Set(['Backspace', 'Shift', 'CapsLock', 'Alt', 'Dead', 'Process']);
const endWords = () => { if (!busy) { closeWord(); dropShout(); } };
addEventListener('mousedown', endWords, true);
addEventListener('focusout', endWords, true);

let pending = null;

addEventListener('keydown', (e) => {
  pending = null;
  if (e.metaKey || e.ctrlKey || (e.key.length !== 1 && !KEEPS_WORD.has(e.key))) endWords();
  if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.key.length !== 1) return;
  // Never single-line inputs: they hold passwords, usernames and codes.
  if (!e.target.isContentEditable && !(e.target instanceof HTMLTextAreaElement)) return;
  // When the key was actually pressed, on the clock the listener shares.
  pending = { t: Date.now() - (performance.now() - e.timeStamp), code: e.code };
}, true);

addEventListener('input', (e) => {
  if (busy) return;
  const key = pending;
  pending = null;
  const typed = e.inputType === 'insertText' && !e.isComposing && !!e.data && e.data.length === 1;
  if (e.inputType === 'deleteContentBackward') shoutDelete();
  else if (!typed) endWords();
  const m = mode();
  if (m === 'size' && e.inputType === 'insertParagraph' && e.target.isContentEditable) plainNewLine();
  if (!key || !typed) return;

  if (m === 'size') {
    if (e.target.isContentEditable) sizeInput(e, key);
    return;
  }
  if (e.target.isContentEditable) leaveBigLetter(e);
  if (m === 'caps' || m === 'bold' || m === 'boldcaps') shoutInput(e, key);
}, true);
})();
