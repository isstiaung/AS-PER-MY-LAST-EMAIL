// Keeps the on/off state, runs the page script on the sites the user has
// switched on, and starts the hidden page that listens to the mic.

const showState = (on) => {
  const set = on ? 'on' : 'off'; // red when listening, grey when not
  chrome.action.setIcon({ path: { 16: `icons/${set}-16.png`, 32: `icons/${set}-32.png`, 48: `icons/${set}-48.png` } });
  chrome.action.setTitle({ title: `AS PER MY LAST EMAIL is ${set}` });
};
const isOn = async () => (await chrome.storage.local.get({ on: false })).on;

isOn().then(showState);

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.tabs.create({ url: 'mic.html' });
  syncSites();
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.sites) syncSites();
  if (!changes.on) return;
  showState(changes.on.newValue);
  if (!changes.on.newValue) chrome.offscreen.closeDocument().catch(() => {}); // mic off right away
});

// ---- sites --------------------------------------------------------------
// Gmail is built in (manifest.json). Any other site runs the page script only
// after the user picks a mode for it in the popup and allows access to it.
// Switching a site off removes the script and gives the access back.
const GMAIL = 'mail.google.com';
const patterns = (host) => [`https://${host}/*`, `http://${host}/*`];

let syncing = Promise.resolve();
function syncSites() {
  syncing = syncing.then(doSync).catch((err) => console.warn('sites:', err));
  return syncing;
}

async function doSync() {
  const { sites } = await chrome.storage.local.get({ sites: {} });
  const want = new Map();
  for (const [host, mode] of Object.entries(sites)) {
    if (host === GMAIL) continue;
    const allowed = [];
    for (const origin of patterns(host)) {
      if (await chrome.permissions.contains({ origins: [origin] })) allowed.push(origin);
    }
    if (mode === 'off') {
      if (allowed.length) await chrome.permissions.remove({ origins: allowed });
    } else if (allowed.length) {
      want.set(`site:${host}`, allowed);
    }
  }

  const have = new Set((await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id));
  const gone = [...have].filter((id) => !want.has(id));
  if (gone.length) await chrome.scripting.unregisterContentScripts({ ids: gone });

  for (const [id, matches] of want) {
    if (have.has(id)) continue;
    await chrome.scripting.registerContentScripts([{
      id, matches, js: ['content.js'], css: ['content.css'], allFrames: true, runAt: 'document_idle',
    }]);
    // Pages of that site that are already open get it now, without a reload.
    for (const tab of await chrome.tabs.query({ url: matches })) {
      const target = { tabId: tab.id, allFrames: true };
      chrome.scripting.insertCSS({ target, files: ['content.css'] }).catch(() => {});
      chrome.scripting.executeScript({ target, files: ['content.js'] }).catch(() => {});
    }
  }
}

chrome.permissions.onAdded.addListener(syncSites);
chrome.runtime.onStartup.addListener(syncSites);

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
