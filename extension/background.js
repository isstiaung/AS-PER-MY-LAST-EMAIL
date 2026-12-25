// Keeps the on/off state, and starts the hidden page that listens to the mic.

const showState = (on) => {
  const set = on ? 'on' : 'off'; // red when listening, grey when not
  chrome.action.setIcon({ path: { 16: `icons/${set}-16.png`, 32: `icons/${set}-32.png`, 48: `icons/${set}-48.png` } });
  chrome.action.setTitle({ title: `AS PER MY LAST EMAIL is ${set}. Click to turn it ${on ? 'off' : 'on'}.` });
};
const isOn = async () => (await chrome.storage.local.get({ on: false })).on;

isOn().then(showState);

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.tabs.create({ url: 'mic.html' });
});

chrome.action.onClicked.addListener(async () => {
  chrome.storage.local.set({ on: !(await isOn()) });
});

chrome.storage.onChanged.addListener((changes) => {
  if (!changes.on) return;
  showState(changes.on.newValue);
  if (!changes.on.newValue) chrome.offscreen.closeDocument().catch(() => {}); // mic off right away
});

let starting = null;
async function ensureListener() {
  if (await chrome.offscreen.hasDocument()) return;
  starting ||= chrome.offscreen
    .createDocument({
      url: 'offscreen.html',
      reasons: ['USER_MEDIA'],
      justification: 'Measures how loud each keystroke is from the microphone.',
    })
    .finally(() => { starting = null; });
  await starting;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.to !== 'bg') return;

  if (msg.type === 'key') {
    (async () => {
      if (!(await isOn())) return null;
      await ensureListener();
      return chrome.runtime.sendMessage({ to: 'listener', t: msg.t, code: msg.code });
    })().then(sendResponse, () => sendResponse(null));
    return true; // the answer comes once the sound has been measured
  }

  if (msg.type === 'needMic') {
    chrome.storage.local.set({ on: false });
    chrome.tabs.create({ url: 'mic.html' });
  }
});
