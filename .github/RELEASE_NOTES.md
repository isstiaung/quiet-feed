# Quiet Feed 2.0.0

The first release of the new Quiet Feed: hiding lists you add to your
browser by link, and a small optional helper extension for computers.

## The lists

Eight lists, one for each thing to hide: on Instagram, Reels, Stories,
Suggested posts, Notes, the Shop link and the Explore link; on X, Trends and
Who to follow. Nothing is hidden until you add a list, and each can be
switched off by itself. Some rules look for English words, so with a site
in another language those lists miss things; words for other languages are
welcome (see CONTRIBUTING.md).

Nothing to download. Add them by link, as the
[README](https://github.com/isstiaung/quiet-feed#quick-start) shows, or
with the **Add** buttons in the helper's popup. Your browser fetches new
versions by itself after each release.

## The helper

It can block Instagram's Reels and Explore pages and the trending tabs of
X's Explore, and keep a daily time limit. Everything in it is off until you
switch it on in its popup. Computers only, in Brave and other Chromium
browsers.

1. Download `quiet-feed-helper.zip` below and unzip it somewhere you will
   keep it. (`quiet-feed-helper.zip.sha256` holds the zip's checksum.)
2. Open `brave://extensions` (or `chrome://extensions`) and turn on
   **Developer mode**.
3. Press **Load unpacked** and choose the unzipped folder.

It is loaded by hand because it is not in any extension store, and it does
not update itself: for a new version, replace the folder's contents and
press the reload arrow on its card.

## How far it has been tested

On sample pages we made up: in Brave on a Mac, and in Chromium with uBlock
Origin Lite and with AdGuard. On the real sites: tried briefly by the
author, in Brave on a Mac; not checked rule by rule. Not tested: phones, Firefox, Safari. The
[README](https://github.com/isstiaung/quiet-feed#how-far-it-has-been-checked)
has the details.
