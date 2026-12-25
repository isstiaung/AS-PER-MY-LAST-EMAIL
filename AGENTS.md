# AS PER MY LAST EMAIL

A Chrome extension: it listens to the laptop mic while you type and makes
the words you hit hard bigger in Gmail, or puts them in capitals or bold on
other sites the user switches on. See README.md for what it does and
CONTRIBUTING.md for how to change it.

## Commands

```
npm install && npx playwright install chromium   # once
npm test                                         # the scoring checks, then the end-to-end check; about 2 minutes
```

## Rules

- `extension/` is exactly what Chrome loads. Plain JavaScript, no build step,
  no dependencies. The repository's only dependencies are Playwright and
  Quill, both for the test. Quill is pinned to an exact version.
- Audio is reduced to loudness values as it arrives and is never recorded,
  stored or sent. Typed text is never stored or sent. No network requests,
  analytics or remote code.
- No new permissions and no new built-in sites in `manifest.json` without
  the owner agreeing first. Gmail is the only built-in site. Every other
  site is switched on by the user in the toolbar panel, through Chrome's own
  permission prompt.
- Never read or change a single-line `<input>`. They hold passwords,
  usernames and codes. The test checks this.
- Real Gmail, other real sites and a real microphone can't be reached from
  here. `npm test` uses a synthetic recording and local test pages. A change
  to how hard a hit must be, or to how letters are placed in a real editor,
  is a guess until a person tries it on a real keyboard, so say which
  changes are unverified.
- Every behaviour change needs a check: in `test/score.test.mjs` for the
  scoring arithmetic, in `test/e2e.mjs` for anything that happens on the page.
- The scoring arithmetic lives in `extension/score.js` and touches neither the
  microphone nor the browser, so the checks can run it directly. Keep it that
  way. Hits scored as deliberate must not move the baseline or a key's own
  level; the checks cover this.
- `extension/offscreen.js` is a hidden page, where timers are slowed down. It
  must not use `setTimeout`; the stream of audio messages is its clock.
- In bigger-letters mode, a marked span (`data-apmle`) holds exactly one
  letter, words typed normally go back to plain text, and a sized word is at
  one of the four fixed sizes. The test checks all three.
- In the capitals modes, the word is retyped through the browser's own
  text-insertion command, so the editor sees ordinary typing. Don't write to
  an editor's DOM directly in those modes.
- The README's "What is known to work" table says how each site was checked.
  Don't list a site as working unless it was tried by hand or is covered by
  the test.
- The tuning numbers at the top of `extension/content.js` are documented in
  the README's "Tuning" table. Change both together.
- `main` changes only through a pull request with the `test` check passing.
  Releases are made by hand by the owner. Don't add a release workflow or
  publish to the Chrome Web Store.
