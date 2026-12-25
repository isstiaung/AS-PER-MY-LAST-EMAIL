# AS PER MY LAST EMAIL

A Chrome extension for Gmail. Hit the keys harder and your words get bigger.

![A draft email where "friday." is huge and red, "again" is large, and the rest is normal text](docs/demo.png)

*An illustration with invented text, drawn with the same sizes and colours the extension applies.*

> **It uses your microphone, and only to measure how loud each keystroke is.**
> No audio and no text is recorded, stored or sent anywhere. The extension
> makes no network requests. The mic switches off a minute after you stop
> typing, and immediately when you turn the extension off.

## What it does

- Type normally and nothing happens. The email stays plain text.
- Hit a key hard and the whole word grows, up to five times the normal size. Harder still and it turns bold, then red.
- A very hard hit shakes the compose box.
- Nothing ever gets smaller than normal.

The sizes are ordinary formatting in the email, so **the person you send it to sees them.** Turn the extension off for anything serious, or select the text and use Gmail's "Remove formatting".

## Install

It is not on the Chrome Web Store. To load it yourself:

1. Download this repository (Code → Download ZIP) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `extension` folder.
4. On the page that opens, click **Allow the microphone**.
5. Reload Gmail, start an email, and hit a key hard.

The toolbar icon turns it on and off. It is red when listening and grey when not.

## Good to know

- **It learns as you go.** The first few dozen keystrokes teach it what your normal typing sounds like, how loud each key is on your laptop, and how long the sound takes to arrive. It remembers these between sessions.
- **It uses the laptop's own mic,** even when headphones are connected, because that is the one next to the keys.
- **Loud rooms flatten it.** If talking or music is as loud as your typing, it can't tell how hard a key was hit, so words stay normal.
- **Undo can act oddly.** The extension rearranges letters behind Gmail's back, so Cmd+Z may skip a step.
- **Only tried on a MacBook Pro.** Other laptops and external keyboards may need the numbers below adjusted. On macOS, set the mic mode for Chrome to Standard; Voice Isolation may filter out key sounds.
- **Gmail only**, and only the message body. Smart Compose and autocorrect have not been tested alongside it.

## Tuning

The numbers are at the top of [`extension/content.js`](extension/content.js). A score is how far above your normal keystroke a hit was, measured in units of your own usual variation, so 0 is a typical key press.

| Name | What it sets |
| --- | --- |
| `dead` | A word whose hardest hit scores up to this stays normal. Raise it if normal typing looks jumpy. |
| `double` | How much harder a hit must be to double the word again. Lower it if you have to hit too hard. |
| `max` | The largest size, as a multiple of normal text. |
| `bold`, `red` | The scores where a word turns bold and starts turning red. |
| `shake` | The score of a single hit that shakes the compose box. |

After changing them, click the reload arrow on the extension's card at `chrome://extensions` and refresh Gmail.

## How it works

1. A script in the Gmail tab notes the moment each key goes down and gives the new letter its own `<span>`.
2. A hidden extension page listens to the mic and keeps the last couple of seconds of loudness, one value every 3 ms or so.
3. For each keystroke it takes the loudest moment around when that key's sound arrives, and compares it with how loud that key usually is and how you usually type.
4. A word takes the size of its hardest hit. Words typed normally are turned back into plain text.

Noise suppression, echo cancellation and automatic gain are switched off for the mic, since all three hide exactly the difference being measured.

## Privacy

- Runs only on `mail.google.com`. Asks for two permissions: `offscreen` (the hidden page that listens) and `storage` (whether it is on).
- Audio never leaves the hidden page. It is reduced to loudness values as it arrives and never kept.
- What it stores, on your computer only: whether it is on, how loud each key usually is, recent loudness values, and the sound delay. No text.
- No network requests, analytics or remote code.

## Development

Plain JavaScript with no build step. `extension/` is exactly what Chrome loads.

```sh
npm install
npx playwright install chromium
npm test
```

`npm test` loads the extension in headless Chromium, plays a synthetic recording of key clicks into a fake microphone, types into a test page and checks the result.

## Licence

[MIT](LICENSE). Not affiliated with Google.
