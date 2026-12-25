const msg = document.getElementById('msg');
document.getElementById('go').addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    await chrome.storage.local.set({ on: true });
    msg.textContent = 'It is on. Reload Gmail, start an email, and hit a key hard.';
  } catch (err) {
    msg.textContent = 'The microphone was blocked. Allow it from the address bar, then try again.';
  }
});
