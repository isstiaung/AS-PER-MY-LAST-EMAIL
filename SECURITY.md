# Security

AS PER MY LAST EMAIL listens to your microphone and runs inside Gmail, and
any other site you switch it on for, while you are signed in. A flaw here
matters.

## Reporting a problem

Please don't open a public issue for a security problem. Use GitHub's
private report instead: on this repository, open **Security**, then
**Report a vulnerability**. Say what you found, how to reproduce it, and
which version you were on (shown on the extension's card at
`chrome://extensions`).

This is a personal project with no fixed response time. Reports are read,
and a fix is released as a new version when one is needed.

## What the extension has access to

- It runs on `mail.google.com`. It runs on another site only after you pick
  a mode for that site in the toolbar panel and accept Chrome's prompt.
  Picking Off removes it from that site and gives the access back.
- It asks for four permissions: `offscreen` (the hidden page that listens),
  `storage` (the switch and each site's mode), `activeTab` (so the panel
  knows which site it was opened on) and `scripting` (to run on the sites
  you switch on).
- It never reads or changes single-line inputs, which is where passwords,
  usernames and codes are typed.
- The microphone is opened by a hidden extension page, only while you are
  typing on a site where it is switched on, and is released a minute after
  the last keystroke or as soon as the extension is turned off. Audio is
  reduced to loudness values as it arrives. No audio is kept.
- The script on the page sees which key was pressed and when, and passes
  that to the hidden page so it can find the matching sound. In the capitals
  modes it also holds the word being typed, in memory, until the word ends.
  It keeps no record of what you type.
- It stores, on your computer only: whether it is on, each site's mode, how
  loud each key usually is, recent loudness values, and the sound delay.
- It makes no network requests and no web page may message it.

Things worth reporting in particular: any way audio or typed text could be
kept or leave the browser, any way a web page could switch the microphone on
or read its measurements, any way it could run on a site you did not switch
it on for or touch a single-line input, and any way it could change your
text other than the size, capitals or bold of words as they are typed.

A change that widens any of these is a security change and will be called
out in the release notes.

## Supported versions

Only the latest version gets fixes.
