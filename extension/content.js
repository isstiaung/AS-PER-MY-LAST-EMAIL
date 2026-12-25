// AS PER MY LAST EMAIL. Runs inside Gmail. Each typed letter briefly gets its
// own <span> while the listener works out how hard the key was hit. A word takes
// the size of the hardest hit in it. Words typed normally are turned back into
// plain text, so ordinary typing leaves the email untouched. The sizes are
// ordinary inline formatting and are sent with the email.

// A score is how far above your normal keystroke a hit was, counted in units of
// your own usual keystroke-to-keystroke variation. 0 is a typical key press.
const CFG = {
  dead: 1.8,    // a word whose hardest hit scores up to this stays at the normal size
  double: 1.2,  // every this much above `dead` doubles the word
  max: 5,       // largest word, as a multiple of the normal text size
  bold: 3,      // score where a word turns bold
  red: 3.6,     // score where a word starts turning red (fully red 1.5 later)
  shake: 4,     // score of a single hit that shakes the compose box
};
const MARK = 'data-eq';

let on = false;
chrome.storage.local.get({ on: false }).then((v) => { on = v.on; });
chrome.storage.onChanged.addListener((changes) => { if (changes.on) on = changes.on.newValue; });

// ---- loudness → letter -------------------------------------------------
const INK = [34, 34, 34], RAGE = [217, 43, 28];

function paint(el, score) {
  const root = el.closest('[contenteditable="true"]');
  if (!root) return;
  const base = parseFloat(getComputedStyle(root).fontSize) || 13;
  const scale = Math.min(CFG.max, 2 ** ((score - CFG.dead) / CFG.double));
  el.style.fontSize = (base * scale).toFixed(1) + 'px';
  el.style.fontWeight = score > CFG.bold ? 'bold' : 'normal';
  if (score > CFG.red) {
    const k = Math.min(1, (score - CFG.red) / 1.5);
    el.style.color = `rgb(${INK.map((v, i) => Math.round(v + (RAGE[i] - v) * k))})`;
  }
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

// ---- words -------------------------------------------------------------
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

const KEEPS_WORD = new Set(['Backspace', 'Shift', 'CapsLock', 'Alt', 'Dead', 'Process']);
addEventListener('mousedown', closeWord, true);
addEventListener('focusout', closeWord, true);

// ---- typing ------------------------------------------------------------
let pending = null;

addEventListener('keydown', (e) => {
  pending = null;
  if (e.metaKey || e.ctrlKey || (e.key.length !== 1 && !KEEPS_WORD.has(e.key))) closeWord();
  if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.key.length !== 1) return;
  if (!e.target.isContentEditable) return;
  // When the key was actually pressed, on the clock the listener shares.
  pending = { t: Date.now() - (performance.now() - e.timeStamp), code: e.code };
}, true);

addEventListener('input', (e) => {
  const key = pending;
  pending = null;
  if (e.inputType !== 'insertText' && e.inputType !== 'deleteContentBackward') closeWord();
  if (!key || e.isComposing || e.inputType !== 'insertText' || !e.data || e.data.length !== 1) return;

  if (!on) {
    // Switched off mid-email: still stop new text from growing inside a big letter.
    const at = getSelection().focusNode;
    if (at && at.parentElement && at.parentElement.hasAttribute(MARK)) {
      try { const el = isolate(e.data); if (el) unwrap(el); } catch {}
    }
    return;
  }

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

  try {
    chrome.runtime.sendMessage({ to: 'bg', type: 'key', t: key.t, code: key.code }, (res) => {
      const score = chrome.runtime.lastError || !res || res.score == null ? 0 : res.score;
      if (w) {
        w.waiting--;
        if (score > w.max) w.max = score;
        settle(w);
      }
      if (score > CFG.shake && root) shake(root.closest('[role="dialog"]') || root, score - CFG.shake);
    });
  } catch {
    on = false; // the extension was reloaded; this tab needs a refresh to reconnect
    if (w) w.waiting--;
    closeWord();
  }
}, true);
