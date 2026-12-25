# Quiet Feed

Use Instagram and X for the people you follow and your messages, without the
parts built to keep you scrolling. It comes as a Chrome extension and as an
Android and iOS app that wraps both sites' mobile websites.

This is a do-it-yourself project. There are no store listings. Each
[release](https://github.com/isstiaung/quiet-feed/releases) has the extension
as a zip and the Android app as an APK, or you can build both yourself.

> Quiet Feed is an independent personal project. It is not affiliated with,
> endorsed by or connected to Instagram, Meta, X or X Corp. Instagram is a
> trademark of Meta Platforms, Inc. X is a trademark of X Corp. Quiet Feed
> uses the names only to say which sites it works with.
>
> It only changes what your own screen shows. It doesn't post, like, follow or
> message (its one button that acts on your account is Save, which presses
> the site's own bookmark when you tap it), and it never reads your password: you log in on the site's own
> page. It collects nothing unless you switch on reporting to a server you run
> yourself (Android app only, off by default; see [Privacy](#privacy)).

## What it does

Every filter can be switched on or off. All of them start on, except Daily
Time Limit and One at a Time.

<p>
  <img src="docs/popup-instagram.png" width="300" alt="The extension's popup on Instagram: 18 things hidden on this page, with a switch for each filter">
  <img src="docs/popup-x.png" width="300" alt="The extension's popup on X, with a switch for each filter">
</p>

The extension's popup, here on the invented pages the tests use.

### Instagram

| Filter | Effect |
|---|---|
| Hide Reels | Blocks Reels pages, hides reels in the feed and on profiles. Reels opened from DMs send you back to the chat. |
| Hide Ads | Hides sponsored posts. The "Sponsored" label is matched in a dozen languages. |
| Block Explore | Blocks the Explore grid, hashtag and location pages, and keyword result grids. Account search still works. |
| Hide Suggested Posts | Hides "Suggested for you" posts in the feed and the endless suggestions after it. |
| Open Following Feed | Opens Instagram's chronological feed of accounts you follow instead of For You. |
| Hide Stories | Hides the stories tray and story rings, and blocks the story viewer. |
| Hide Notes | Hides the Notes bubbles above your chats. |
| Hide Shopping | Hides the Shop tab. |
| Hide Like Counts | Hides like, follower, view and comment counts. |
| Hide Suggested Accounts | Hides "Suggested for you" account cards. |
| Hide App Promos | Hides Threads promotions and "open the app" banners. |
| Hide Notification Badges | Hides red dots, unread counts and the count in the tab title. |
| Stop Autoplay | Keeps videos paused until you tap them. |
| Daily Time Limit | Off to start. Shows a stop screen after your chosen minutes per day. Messages stay open, and you can take 5 more minutes. |
| One at a Time | Off to start. Shows one post per screen on your home feed, so each swipe moves one post. Skip moves on and Back returns to the post before (taking a skip back); Save presses Instagram's own bookmark on the post (or keeps the post in Rot Report instead, when Rot Report is recording the page: its extension in the browser, or reporting switched on in the app), then moves on, with an Undo button in the message for about five seconds. Open a post and come back, and you return to that post. On a keyboard: → or J skips, ← or K goes back, S saves, U undoes. The buttons are light on a light page and dark on a dark one. |

### X

| Filter | Effect |
|---|---|
| Open Following Feed | Opens the Following tab instead of For you, and hides For you. |
| Hide Ads | Hides promoted posts. |
| Hide Who to Follow | Hides follow suggestions in the home timeline and sidebar. |
| Hide Trends | Hides "What's happening" and the Explore feed, and blocks trending pages. Search still works. |
| Hide Grok & Premium | Hides Grok buttons and Premium upsells. |
| Hide Engagement Counts | Hides reply, repost, like, view and follower counts. |
| Hide Notification Badges | Hides unread counts and the count in the tab title. |
| Stop Autoplay | Keeps videos paused until you tap them. |
| Daily Time Limit | Off to start. A separate daily limit for X, with its own minutes. |
| One at a Time | Off to start. Shows one post per screen on your home timeline. Skip moves on and Back returns to the post before (taking a skip back); Save presses the post's own bookmark where X shows one (or keeps the post in Rot Report instead, when Rot Report is recording the page: its extension in the browser, or reporting switched on in the app), then moves on, with an Undo button in the message for about five seconds. Open a post and come back, and you return to that post. On a keyboard: → or J skips, ← or K goes back, S saves, U undoes. The buttons are light on a light page and dark on a dark one. |

The extension's popup shows the settings for the site you are on (a switch
at the top changes site), how many things each filter is hiding on the open
tab, and how much of today's time is used. "Turn all off" and "Back to
defaults" change only the site that is showing. If a tab was open before the
extension was installed or updated, the popup says to reload it.

The app's Settings screen (the gear at the top right) works the same way: it
opens on the site you were looking at, with the same sections, the count of
things hidden on the open page, and today's time. "Share diagnostics" hands
what Quiet Feed is doing on that page to whichever app you pick, for
reporting a problem. That includes the page's path (which profile or post
is open), so read it before you send it. With reporting on, it adds whether
reporting is running on that page, how many posts it sees and how the last
Save went, and never anything from the posts themselves.

Blocked pages are stopped by URL, so they keep working when a site changes
its page layout. Everything else hides page elements, which can break when a
site ships new markup. See [Limitations](#limitations).

## Install

### Browser extension

Works in Chrome, Brave, Edge, Arc and other Chromium browsers.

1. Download `quiet-feed-extension-<version>.zip` from the latest
   [release](https://github.com/isstiaung/quiet-feed/releases) and unzip it
   inside a folder you keep for extensions, such as `~/Extensions`, not
   Downloads. The browser loads the extension from that folder every time
   it starts, so moving or deleting the folder removes the extension. Or
   clone this repository; the folder is then `chrome-extension`. There is
   no build step.
2. Open `chrome://extensions` (`brave://extensions` in Brave) and turn on
   **Developer mode**.
3. Click **Load unpacked** and choose the unzipped `quiet-feed-extension`
   folder.
4. Open instagram.com or x.com. Use the toolbar icon to change filters.

To update, unzip the new release over the same folder (or `git pull`),
then press the reload arrow on the extension's card. Your filter choices
are kept. If the folder does get moved, load it again from its new place
and your choices come back.

Browsers only install packaged extensions from a store, so loading the
folder by hand is the one way to install without a listing.

### Android app

On the phone, open the latest
[release](https://github.com/isstiaung/quiet-feed/releases), download
`quiet-feed-<version>.apk` and open it. Android asks you to allow installs
from your browser the first time.

To be told about new versions, add this repository's URL to
[Obtainium](https://obtainium.imranr.dev), which watches the releases and
installs each new APK over the old one.

Every release is signed with the same key. To check a download, run
`apksigner verify --print-certs quiet-feed-<version>.apk` (it comes with the
Android SDK's build tools); the certificate's SHA-256 digest should be:

```
fda8a432585156b9d702501ddd7950f6cf719c469ced995a440758afe08b9153
```

Log in with a username and password inside the app. "Sign in with Google" and
"Sign in with Apple" don't work inside an embedded web view.

#### Opening links in the app

A link someone sends you would otherwise open in your browser or in the
site's own app, with nothing filtered. There are two ways to open it in
Quiet Feed instead:

- **Share.** Long-press the link (or use the other app's Share button) and
  pick Quiet Feed. This works everywhere, with nothing to set up.
- **Tap.** Android only hands a site's links to an app when you say so. In
  Android's Settings, open Apps, Quiet Feed, **Open by default**, **Add
  link**, and tick the addresses you want (instagram.com, x.com,
  twitter.com). If the site's own app is installed, switch its "Open
  supported links" off in the same place. Short links such as `t.co` are not
  the sites' own addresses and keep opening in the browser.

The one page the link names is let through: a single reel plays even with
Hide Reels on, and a post shows even when today's limit is used up (its time
still counts). Everything it leads on to is filtered as usual, so the next
reel is still blocked and the limit still stops you. Tap the site's name at
the top to leave the link behind. A link to a blocked section, such as
Explore or a hashtag page, stays blocked.

### Building the app yourself (Android and iOS)

The app is built with Expo and React Native. You need Node 22 or newer, and
the Android SDK with JDK 17 or Xcode.

```
cd mobile
npm install
npm run android   # or: npm run ios
```

That builds a development version, installs it on a connected phone or
emulator, and serves its code from your computer. Switch between Instagram
and X with the toggle at the top. Each site keeps its own login. Changing
filters doesn't reload the sites, so you keep your place.

There is no release build for iOS; building it yourself is the only way.

To build a standalone Android APK instead:

```
cd mobile
npx expo prebuild --platform android
cd android
./gradlew assembleRelease
# APK: mobile/android/app/build/outputs/apk/release/app-release.apk
```

The APK is signed with the default debug key, which is fine for your own
devices. It is a different key from the one releases are signed with, and
Android won't install one over the other: uninstall first when switching
between a release and your own build. Install it on a phone with
`adb install -r app-release.apk`, or copy it over and allow installs from
unknown sources.

## Privacy

Out of the box nothing is collected or sent anywhere. The project has no
servers and no analytics, and the extension makes no network requests of its
own.

- The extension asks for two permissions: `storage`, for your choices, and
  `activeTab`, which tells the popup the address of the tab you opened it on
  (so it can show that site's settings) and nothing about any other tab. It
  runs only on instagram.com, x.com and twitter.com. Your filter choices sync through your
  browser account.
- When you press Save in One at a Time, the extension offers that post's
  address to the [Rot Report](https://github.com/isstiaung/rot-report)
  extension, if you have it installed. That is a
  message between the two extensions on your computer; the website can't see
  it, and nothing is sent if Rot Report isn't there. The other way round,
  Rot Report can tell Quiet Feed that it kept a post you bookmarked with the
  site's own button, and Quiet Feed shows "Saved to Rot Report".
- The app stores your choices on the device.
- When you share something to the app, or tap a link it opens, the app looks
  through that text for the first `https` address on instagram.com, x.com or
  twitter.com and opens it, leaving off the parts of the address that only
  say who shared it (`igsh`, `utm_…`, and X's `s` and `t`). The rest of the
  text is dropped, and nothing is kept or sent anywhere.
- Today's count for the daily limit stays on your device. The extension
  keeps it in its own storage, where the site can't read or change it. The
  app keeps it in the site's local storage inside the app, where the site
  could read or change it.
- In the app, Quiet Feed's code runs inside the site's page, so the site
  could see that it is there and what it has hidden. In the extension the
  two are kept apart by the browser.

### Reporting to your own Rot Report server (Android app, off by default)

[Rot Report](https://github.com/isstiaung/rot-report) is a separate project,
also open source: a server you run yourself that shows you what you actually
read. The Android app can
send to it. This is the one way anything leaves the app, and it stays off
until you do both of these in Settings: switch on "Send to my Rot Report
server", and pair the phone with a code from your server's dashboard.

With it on, the app sends to the address you typed, and nowhere else:

- the pages you open on Instagram and X: address, title, how long you
  spent (time counts while you are doing something on the page, or watching
  a video with its sound on). The address is sent without its query, except on search pages,
  where what you searched for is kept (and on Instagram's home, which feed);
- the posts you see: who posted, the text (shortened by your server's
  settings), how long each was on screen, and whether you skipped, opened or
  saved it. A post you save with One at a Time is sent with its address and
  the time you saved it, and the site's own bookmark is left alone. Pressing
  the site's own bookmark button, in any mode, is sent as a save too, and
  pressing it again as taking the save back. "Saved to Rot Report" shows
  when one was kept;
- what Quiet Feed hid: which filter, what kind of thing, the post's id and
  author. Never its text.

It never sends messages: Instagram's and X's message pages are not read at
all, and nor are login, account and settings pages. It never sends your password or
cookies, and nothing you type except a search.

The code that reads the page for this is Rot Report's collector, copied into
the app as built (`mobile/vendor/rot-report/`, with the commit it came from
and each file's checksum in `SOURCE.json`). Its source is in Rot Report's
repository, which also lists
[what is recorded](https://github.com/isstiaung/rot-report/blob/main/docs/WHAT-IS-RECORDED.md)
from the server's side.

How it is kept safe:

- The token that lets the phone send is kept in the phone's encrypted
  storage. It can send, and it can fetch your server's settings for this
  phone and the rules for reading a site's layout. It can't read back
  anything you have sent. The code that runs inside the sites' pages is
  never given it.
- That code runs only on the two sites' own pages. What it hands the app is
  kept only if it is about the site the page is on and not about a page the
  rules treat as private.
- Only https addresses are accepted.
- Records are sent every five minutes while the app is open (a post you
  save is sent at once), and by a background job about
  every 30 minutes while there is something to do. The job exists only while
  reporting is on and paired.
- Switching off deletes whatever was still waiting to be sent. Disconnect
  also removes the pairing.
- Your server can update the rules for reading a site's layout. The app only
  accepts an update that is signed with one of the two keys built into the
  app (the one in use and a standby), and never
  one that would start reading a page the built-in rules treat as private,
  or a site other than these two.

The browser extension has none of this. It asks only for `storage` and
`activeTab` and talks to no server; a saved post goes to the Rot Report
extension, if you have it, as described above.

## How it works

```
sites/                  one folder per site: its filters, mock page and tests
shared/                 the filter engine
  registry.js           how sites register, and the on/off defaults
  injector.js           the engine that applies the filters to the page
scripts/sync-shared.js  joins sites/ and shared/ into both apps
chrome-extension/       Manifest V3 extension (shared/ is a generated copy)
mobile/                 Expo app; a WebView with the engine injected
  src/generated/        generated from shared/ and sites/, do not edit
tests/                  engine and extension tests against the sites' mock pages
```

The engine runs on the site's page and picks the filters for that site. It
hides elements by selector, by exact text inside the right part of the page,
and by structure. It blocks pages by URL, both on full page loads and on the
site's in-app navigation, and stops blocked links before the site's router
sees the click. A mutation observer filters new content as it loads. Each
hidden element is tagged with the filter that hid it, and the engine can
report its whole state on request, which is what the popup displays.

## Limitations

- Neither site's markup is a stable API. Hiding rules can stop matching after
  an update. URL blocking and the time limit don't depend on markup.
  X's filters rely on its `data-testid` attributes, which change less often
  than Instagram's markup.
- Text rules are English, except Instagram's "Sponsored" label.
- On phones, the search button leads to `/explore/search/`. If Instagram drops
  that page, Explore falls back to being blocked.
- The time limit is a speed bump, not parental control. It can be switched off.
- Opening links in the app is new and has not been seen on the live sites.
  It assumes a reel's address is `/reel/<id>/` or `/reels/<id>/`, and that
  moving to the next reel changes the address.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md). In short:

```
npm install               # test tooling
(cd mobile && npm install)
npx playwright install chromium webkit
npm run sync              # after editing shared/
npm test                  # engine tests in Chromium and WebKit, then the extension
```

## License

[MIT](LICENSE)
