# AS PER MY LAST EMAIL

A Chrome extension. Hit the keys harder and your words get bigger in Gmail, or go into CAPITALS almost anywhere else.

Jerry Seinfeld's complaint about the cordless phone was that [you can't slam it down](https://www.youtube.com/watch?v=caDNtCG1WsE). Email has had the same problem ever since. This is the fix.

https://github.com/user-attachments/assets/afcf8e2e-6ae3-4e51-a481-ad6cc624d385

*The extension at work on a made-up mail page: an email typed with harder and harder hits, where the words come out bigger, then bold, then red, and the window shakes. Then a chat box, where a hard hit puts a word in bold capitals. The names and addresses are invented. 48 seconds, no sound.*

> **It uses your microphone, and only to measure how loud each keystroke is.**
> No audio and no text is recorded, stored or sent anywhere. The extension
> makes no network requests. The mic switches off a minute after you stop
> typing, and immediately when you turn the extension off.

## What it does

In Gmail:

- Type normally and nothing happens. The email stays plain text.
- Hit a key hard and the whole word grows, up to five times the normal size. Harder still and it turns bold, then red.
- A very hard hit shakes the compose box.
- Nothing ever gets smaller than normal.

The sizes are ordinary formatting in the email, so **the person you send it to sees them.** Turn the extension off for anything serious, or select the text and use Gmail's "Remove formatting".

On other sites, once you switch one on:

- A word you hit hard is retyped in CAPITALS as you type it.
- Optionally the finished word is also made bold, where the editor has bold.
- Or the word is retyped in bold-looking capitals. These are special characters, not formatting, so they stay bold wherever text is plain. The cost: screen readers read them badly or not at all, search does not find the word, and X counts each letter as two towards its limit.

## Install

It is not on the Chrome Web Store. To load it yourself:

1. Download `as-per-my-last-email-<version>.zip` from the [latest release](https://github.com/isstiaung/AS-PER-MY-LAST-EMAIL/releases/latest).
2. Unzip it in a folder you will keep, such as `~/Extensions`, not Downloads. Chrome loads the extension from that folder every time it starts.
3. Open `chrome://extensions` and turn on **Developer mode**.
4. Click **Load unpacked** and pick the unzipped `as-per-my-last-email` folder.
5. On the page that opens, click **Allow the microphone**.
6. Reload Gmail, start an email, and hit a key hard.

Keep the folder where it is. If you move or rename it, Chrome treats it as a new extension: the sites you switched on and what it has learned about your typing start again. Deleting the folder removes the extension.

To update, unzip the newer release over the same folder, then press the reload arrow on the extension's card in `chrome://extensions`.

To run the code as it is on `main` instead, download this repository (Code → Download ZIP), unzip it, and pick its `extension` folder in step 4.

The toolbar icon opens a small panel with the main switch. The icon is red when the extension is on and grey when it is off.

## Other sites

Gmail works out of the box. For any other site, open it, click the toolbar icon and pick a mode. Chrome asks you to allow the extension on that site; picking **Off** later gives that access back.

| Mode | What a hard hit does | Use it for |
| --- | --- | --- |
| CAPITALS | The word is retyped in capitals | Message boxes and comment fields |
| CAPITALS, then bold | The same, then the finished word is made bold | Editors that have bold |
| Bold-looking CAPITALS | The word is retyped in capitals made of bold look-alike letters, like 𝗙𝗥𝗜𝗗𝗔𝗬 | Sites with no bold of their own, such as X |
| Bigger letters | Real font sizes, bold and red | Editors that keep formatting, like email |

What is known to work:

| Where | Result | How it was checked |
| --- | --- | --- |
| Gmail message body | Bigger letters | Tried by hand |
| Multi-line text boxes (`<textarea>`) | CAPITALS | Automated test |
| Simple rich-text boxes | CAPITALS, bold, bigger letters | Automated test |
| Editors built on Quill | CAPITALS, bold | Automated test against Quill 2 |
| Google Chat in its own tab (`chat.google.com`) | CAPITALS, then bold | Tried by hand |
| Notion | CAPITALS, bold. Bigger letters does not stick: a letter flashes big and Notion puts it back, because Notion redraws its own text and has no font sizes | Tried by hand |
| X (`x.com`), the post box | CAPITALS, Bold-looking CAPITALS | Tried by hand |
| Slack and others | Not tried yet. CAPITALS is the mode most likely to work | |
| Google Docs | Does not work. Docs draws its own text instead of using the page, so there is nothing to retype or resize | |
| Single-line inputs | Never touched, on purpose: they hold passwords, usernames and codes | Automated test |

If a mode misbehaves on a site, switch that site to **Off** and please [open an issue](../../issues) saying which site and mode.

## Good to know

- **It learns as you go.** The first few dozen keystrokes teach it what your normal typing sounds like, how loud each key is on your laptop, and how long the sound takes to arrive. It remembers these between sessions.
- **Hard hits don't move its idea of normal.** It learns from your ordinary typing, so a hard hit reads the same at the end of an angry paragraph as at the start. If you hammer every key for several paragraphs, that slowly becomes your normal. If everything comes out big after you move the laptop or change the mic level, keep typing: it catches up within a few hundred keystrokes.
- **It uses the laptop's own mic,** even when headphones are connected, because that is the one next to the keys.
- **Loud rooms flatten it.** If talking or music is as loud as your typing, it can't tell how hard a key was hit, so words stay normal.
- **Undo can act oddly.** The extension rearranges letters behind Gmail's back, so Cmd+Z may skip a step.
- **Only tried on a MacBook Pro.** Other laptops and external keyboards may need the numbers below adjusted. On macOS, set the mic mode for Chrome to Standard; Voice Isolation may filter out key sounds.
- **In Gmail, only the message body.** Smart Compose and autocorrect have not been tested alongside it.
- **The last word of a message is never made bold,** because bold is applied once the next word has been started.

## Tuning

The numbers are at the top of [`extension/content.js`](extension/content.js). A score is how far above your normal keystroke a hit was, measured in units of your own usual variation, so 0 is a typical key press. One unit is never less than 3 dB, so with the numbers as they are a word starts to grow when its hardest key is at least 10 dB louder than your normal, and each further size needs at least 4 dB more. If your own typing varies more than that, both numbers grow with it.

| Name | What it sets |
| --- | --- |
| `dead` | A word whose hardest hit scores up to this stays normal. Raise it if normal typing looks jumpy. |
| `step` | How much harder a hit must be to move the word up one size. Lower it if you have to hit too hard. |
| `sizes` | The sizes a word can take, as multiples of normal text. There are four, not a smooth range, so that two hits that felt the same come out the same. |
| `bold`, `red` | The first size that is also bold, and the first that is also red. |
| `shake` | The score of a single hit that shakes the compose box. |
| `shout` | On other sites, the score of a hit that puts its word in capitals. |

After changing them, click the reload arrow on the extension's card at `chrome://extensions` and refresh Gmail.

## How it works

1. A script in the Gmail tab notes the moment each key goes down and gives the new letter its own `<span>`.
2. A hidden extension page listens to the mic and keeps the last couple of seconds of loudness, one value every 3 ms or so.
3. For each keystroke it takes the loudest hundredth of a second around when that key's sound arrives, and compares it with how loud that key usually is and how you usually type.
4. A word takes the size of its hardest hit. Words typed normally are turned back into plain text.

In the capitals modes, step 1 only keeps track of the word being typed. When a hit is hard enough, the extension selects that word and types it again in capitals through the browser's own text-insertion command, so the editor sees ordinary typing.

Noise suppression, echo cancellation and automatic gain are switched off for the mic, since all three hide exactly the difference being measured.

## Privacy

- Runs on `mail.google.com`, and on any other site only after you pick a mode for it and accept Chrome's prompt. Picking Off removes it from that site and gives the access back.
- Permissions: `offscreen` (the hidden page that listens), `storage` (the switch and each site's mode), `activeTab` (so the panel knows which site it is being opened on) and `scripting` (to run on the sites you switch on).
- The script on the page tells the listener which key was pressed and when, so it can find the matching sound. Neither keeps what you type.
- Audio never leaves the hidden page. It is reduced to loudness values as it arrives and never kept.
- What it stores, on your computer only: whether it is on, each site's mode, how loud each key usually is, recent loudness values, and the sound delay. No text.
- No network requests, analytics or remote code.

## Development

Plain JavaScript with no build step. `extension/` is exactly what Chrome loads.

```sh
npm install
npx playwright install chromium
npm test
```

`npm test` loads the extension in headless Chromium, plays a synthetic recording of key clicks into a fake microphone, types into local test pages (a rich-text box, a text area and a Quill editor) and checks the result. Before that it runs the scoring arithmetic in [`extension/score.js`](extension/score.js) on made-up typing, with no browser. It takes about two minutes.

## Licence

[MIT](LICENSE). Not affiliated with Google.
