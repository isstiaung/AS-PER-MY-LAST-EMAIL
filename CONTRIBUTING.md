# Contributing

Bug reports and pull requests are welcome.

- **Bugs:** the most useful report says which site and mode you were on, what you typed, how hard, and what came out. A laptop model and whether you were using its own keyboard helps a lot, since every keyboard and mic sounds different.
- **Bigger features:** open an issue first. The aim is a small, silly, private extension, so some good ideas won't fit.

## Working on the code

It's plain JavaScript with no build step. `extension/` is exactly what Chrome loads.

```sh
npm install
npx playwright install chromium
npm test
```

`npm test` first runs the scoring arithmetic in `extension/score.js` on made-up typing, with no browser. Then it loads the extension in headless Chromium, plays a synthetic recording of key clicks into a fake microphone, types into local test pages (a rich-text box, a text area and a Quill editor) and checks the result. It takes about two minutes.

To try a change by hand, load the `extension/` folder at `chrome://extensions` with **Load unpacked**, then reload Gmail, or the site you are trying it on. After each edit, click the reload arrow on the extension's card and refresh the page again.

The test can't reach real Gmail, other real sites or a real microphone. If you change how hard a hit has to be, or how letters are placed in an editor, say in the pull request what you tried by hand, on which site and on what laptop.

If you fix a bug, add a small version of it to `test/score.test.mjs` if it is in the scoring, or to `test/e2e.mjs` if it happens on the page.

## Ground rules

- Audio is reduced to loudness values as it arrives. It is never recorded, stored or sent, and neither is anything you type.
- Nothing leaves the browser: no network requests, analytics or remote code.
- Single-line inputs are never read or changed. They hold passwords, usernames and codes.
- No new permissions and no new built-in sites without discussing it first. Gmail is the only built-in site; every other site is switched on by the person using it.

Contributions are released under the [MIT licence](LICENSE).
