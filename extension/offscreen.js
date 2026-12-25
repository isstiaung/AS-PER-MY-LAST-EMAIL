// Hidden page: listens to the mic and answers "how hard was the key pressed at time t?"
// All times are Date.now() milliseconds so they line up with the Gmail tab's clock.
// Nothing here uses setTimeout: hidden pages get their timers slowed down, so the
// steady stream of audio messages is the clock instead.

const HALF = 22;          // ms either side of the expected impact to search for the peak
const HIGHPASS = 120;     // Hz, cuts hum and desk rumble
const IDLE_MS = 60_000;   // release the mic this long after the last keystroke

// ---- what has been learned about this machine --------------------------
let saved = {};
try { saved = JSON.parse(localStorage.getItem('apmle') || localStorage.getItem('eq')) || {}; } catch {} // 'eq': the key's first name
const recent = saved.recent || []; // levels of recent keystrokes → what "normal" is
const keys = saved.keys || {};     // per key: how much louder/quieter it is than normal
const lags = saved.lags || [];     // ms between keydown and its sound showing up
const save = () => {
  try { localStorage.setItem('apmle', JSON.stringify({ recent, keys, lags })); localStorage.removeItem('eq'); } catch {}
};

const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[s.length >> 1];
};
// How much your ordinary keystrokes vary, in dB. Taken from the quieter half of
// recent keystrokes so that deliberate hard hits do not stretch it.
const spread = () => {
  if (recent.length < 20) return 3;
  const s = [...recent].sort((x, y) => x - y);
  return Math.min(4.5, Math.max(1.5, (s[s.length >> 1] - s[s.length >> 2]) / 0.674));
};
const keyOffset = (code) => {
  const r = keys[code];
  return r && r.length ? median(r) * r.length / (r.length + 4) : 0;
};

// ---- loudness history ---------------------------------------------------
const ring = { t: [], db: [] };
let clockOff = Infinity; // audio clock → Date.now()
let heard = 0;           // time of the newest audio in the ring
let lastKey = Date.now();
const born = lastKey;
let count = 0;

function peak(from, to) {
  let best = null;
  for (let i = ring.t.length - 1; i >= 0 && ring.t[i] >= from; i--) {
    if (ring.t[i] <= to && (!best || ring.db[i] > best.db)) best = { db: ring.db[i], t: ring.t[i] };
  }
  return best;
}

// Typical level in the 120 ms leading up to `to`: the room, not the keystroke.
function ambient(to) {
  const v = [];
  for (let i = ring.t.length - 1; i >= 0 && ring.t[i] >= to - 120; i--) {
    if (ring.t[i] < to) v.push(ring.db[i]);
  }
  return v.length ? median(v) : -120;
}

// Returns how far above a normal keystroke this one was, in units of the
// typist's own usual variation. 0 is a typical key press.
function measure(code, t) {
  const lag = median(lags);
  const known = lags.length >= 5;
  const from = known ? t + lag - HALF : t - 50; // lag not known yet → look wide
  const m = peak(from, known ? t + lag + HALF : t + 100);
  if (!m) return null;
  // Talking or music as loud as the keystroke: cannot tell, so call it normal
  // and learn nothing from it.
  if (m.db - ambient(from) < 3) return 0;

  const offset = keyOffset(code);
  const normal = recent.length ? median(recent) : m.db - offset;
  const score = (m.db - offset - normal) / spread();

  recent.push(m.db - offset);
  if (recent.length > 150) recent.shift();
  const k = (keys[code] ||= []);
  k.push(m.db - normal);
  if (k.length > 30) k.shift();
  if (++count % 25 === 0) save();
  return score;
}

// A keystroke with no neighbours tells us how late its sound arrives.
const downs = [];
function learnLag(t) {
  if (downs.some((d) => d !== t && Math.abs(d - t) < 170)) return;
  const m = peak(t - 50, t + 100);
  if (!m || m.db < median(ring.db) + 12) return;
  lags.push(m.t - t);
  if (lags.length > 25) lags.shift();
}

// ---- keystrokes waiting for their sound to arrive ----------------------
let waiting = [];  // { t, code, until, reply }
let learning = []; // { t, until }

function onAudio({ data }) {
  const n = data.e.length;
  const arrived = Date.now();
  // The fastest-delivered message defines the mapping; the slow leak follows clock drift.
  clockOff = Math.min(clockOff + 0.002, arrived - (data.t + n * data.dt) * 1000);
  for (let i = 0; i < n; i++) {
    ring.t.push((data.t + (i + 0.5) * data.dt) * 1000 + clockOff);
    ring.db.push(10 * Math.log10(data.e[i] + 1e-12));
  }
  if (ring.t.length > 1200) { ring.t.splice(0, 400); ring.db.splice(0, 400); }
  heard = ring.t[ring.t.length - 1];

  if (waiting.length) {
    waiting = waiting.filter((w) => {
      if (heard < w.until) return true;
      w.reply({ score: measure(w.code, w.t) });
      return false;
    });
  }
  if (learning.length) {
    learning = learning.filter((l) => {
      if (arrived < l.until) return true;
      learnLag(l.t);
      return false;
    });
  }
  if (arrived - lastKey > IDLE_MS) { save(); close(); }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.to !== 'listener') return;
  const { t, code } = msg;
  lastKey = Date.now();
  if (lastKey - heard > 500) { // mic not running (yet)
    sendResponse(null);
    // Still silent well after it should have started, or it went quiet: the mic
    // is gone (unplugged, taken away). Close so the next keystroke starts fresh.
    if (lastKey - (heard || born) > 5000) { save(); close(); }
    return;
  }

  downs.push(t);
  if (downs.length > 20) downs.shift();
  const until = lags.length >= 5 ? t + median(lags) + HALF + 6 : t + 106;
  waiting.push({ t, code, until, reply: sendResponse });
  learning.push({ t, until: t + 230 });
  return true;
});

// ---- microphone ---------------------------------------------------------
// Always the laptop's own mic, even when headphones are the default input: it is
// the one next to the keys, and opening a Bluetooth mic would wreck its music.
async function openMic() {
  const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
  const builtIn = (await navigator.mediaDevices.enumerateDevices()).find((d) =>
    d.kind === 'audioinput' && /built-in/i.test(d.label) && d.deviceId !== 'default' && d.deviceId !== 'communications');
  if (builtIn) {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: { exact: builtIn.deviceId } } });
    } catch {}
  }
  return navigator.mediaDevices.getUserMedia({ audio });
}

(async () => {
  try {
    const stream = await openMic();
    const track = stream.getAudioTracks()[0];
    track.addEventListener('ended', () => { save(); close(); });
    const set = track.getSettings();
    const stillOn = ['echoCancellation', 'noiseSuppression', 'autoGainControl'].filter((k) => set[k] === true);
    if (stillOn.length) console.warn('Browser left these on, sizes will be flatter:', stillOn.join(', '));

    const ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule('worklet.js');
    const env = new AudioWorkletNode(ctx, 'env');
    env.port.onmessage = onAudio;
    ctx.createMediaStreamSource(stream)
      .connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: HIGHPASS }))
      .connect(env)
      .connect(new GainNode(ctx, { gain: 0 })) // silent, only there to keep the graph running
      .connect(ctx.destination);
    if (ctx.state !== 'running') await ctx.resume();
  } catch (err) {
    console.error(err);
    chrome.runtime.sendMessage({ to: 'bg', type: 'needMic' });
  }
})();
