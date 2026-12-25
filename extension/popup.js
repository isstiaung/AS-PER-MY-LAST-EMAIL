// The toolbar popup: the master switch, and which mode this site uses.
const GMAIL = 'mail.google.com';
const form = document.getElementById('modes');
const note = document.getElementById('note');
const master = document.getElementById('on');

const say = (text, warn = false) => { note.textContent = text; note.className = warn ? 'warn' : ''; };

(async () => {
  const state = await chrome.storage.local.get({ on: false, sites: {} });
  master.checked = state.on;
  document.body.classList.toggle('off', !state.on);
  master.addEventListener('change', () => {
    chrome.storage.local.set({ on: master.checked });
    document.body.classList.toggle('off', !master.checked);
  });

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let url = null;
  try { url = new URL(tab.url); } catch {}
  if (!url || !/^https?:$/.test(url.protocol)) {
    form.classList.add('unavailable');
    document.getElementById('host').textContent = 'This page';
    say('It can only run on ordinary web pages.');
    return;
  }

  const host = url.hostname;
  document.getElementById('host').textContent = `On ${host}`;
  if (host === 'docs.google.com') {
    form.classList.add('unavailable');
    say('Google Docs draws its own text instead of using the page, so there is nothing here to resize or retype.');
    return;
  }

  const origin = `${url.protocol}//${host}/*`;
  const current = state.sites[host] || (host === GMAIL ? 'size' : 'off');
  form.elements.mode.value = current;
  if (current !== 'off' && host !== GMAIL && !(await chrome.permissions.contains({ origins: [origin] }))) {
    say('Not allowed on this site yet. Pick the mode again to allow it.', true);
  }

  form.addEventListener('change', async () => {
    const mode = form.elements.mode.value;
    const sites = (await chrome.storage.local.get({ sites: {} })).sites;
    sites[host] = mode;
    // Saved first: Chrome may close this popup to show its permission prompt,
    // and the background script finishes the job when access is granted.
    await chrome.storage.local.set({ sites });
    if (mode === 'off' || host === GMAIL) { say(''); return; }
    const allowed = await chrome.permissions.request({ origins: [origin] });
    say(allowed ? 'On. Hit a key hard.' : 'Chrome did not allow this site, so nothing will happen here.', !allowed);
  });
})();
