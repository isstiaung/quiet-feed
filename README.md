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
> It only changes what your own screen shows. It doesn't scrape, post, like,
> follow, message or collect anything, and it never reads your password: you
> log in on the site's own page.

## What it does

Every filter can be switched on or off. All of them start on, except One at a
Time.

### Instagram

| Filter | Effect |
|---|---|
| Reels | Blocks Reels pages, hides reels in the feed and on profiles. Reels opened from DMs send you back to the chat. |
| Ads | Hides sponsored posts. The "Sponsored" label is matched in a dozen languages. |
| Explore | Blocks the Explore grid, hashtag and location pages, and keyword result grids. Account search still works. |
| Suggested Posts | Hides "Suggested for you" posts in the feed and the endless suggestions after it. |
| Following Feed | Opens Instagram's chronological feed of accounts you follow instead of For You. |
| Stories | Hides the stories tray and story rings, and blocks the story viewer. |
| Notes | Hides the Notes bubbles above your chats. |
| Shopping | Hides the Shop tab. |
| Like Counts | Hides like, follower, view and comment counts. |
| Suggested Accounts | Hides "Suggested for you" account cards. |
| App Promos | Hides Threads promotions and "open the app" banners. |
| Notification Badges | Hides red dots, unread counts and the count in the tab title. |
| Autoplay | Keeps videos paused until you tap them. |
| Daily Time Limit | Shows a stop screen after your chosen minutes per day. Messages stay open, and you can take 5 more minutes. |
| One at a Time | Off to start. Shows one post per screen on your home feed, so each swipe moves one post, with a Skip button. |

### X

| Filter | Effect |
|---|---|
| Following Feed | Opens the Following tab instead of For you, and hides For you. |
| Ads | Hides promoted posts. |
| Who to Follow | Hides follow suggestions in the home timeline and sidebar. |
| Trends | Hides "What's happening" and the Explore feed, and blocks trending pages. Search still works. |
| Grok & Premium | Hides Grok buttons and Premium upsells. |
| Engagement Counts | Hides reply, repost, like, view and follower counts. |
| Notification Badges | Hides unread counts and the count in the tab title. |
| Autoplay | Keeps videos paused until you tap them. |
| Daily Time Limit | A separate daily limit for X, with its own minutes. |
| One at a Time | Off to start. Shows one post per screen on your home timeline, with a Skip button. |

The extension's popup shows what is happening on the open tab: how many
things each filter is hiding, and how much of today's time is used.

Blocked pages are stopped by URL, so they keep working when a site changes
its page layout. Everything else hides page elements, which can break when a
site ships new markup. See [Limitations](#limitations).

## Install

### Browser extension

Works in Chrome, Brave, Edge, Arc and other Chromium browsers.

1. Download `quiet-feed-extension-<version>.zip` from the latest
   [release](https://github.com/isstiaung/quiet-feed/releases) and unzip it
   somewhere it can stay. Or clone this repository; the folder is then
   `chrome-extension`. There is no build step.
2. Open `chrome://extensions` (`brave://extensions` in Brave) and turn on
   **Developer mode**.
3. Click **Load unpacked** and choose the unzipped `quiet-feed-extension`
   folder.
4. Open instagram.com or x.com. Use the toolbar icon to change filters.

To update, replace the folder's contents with the new release (or
`git pull`), then press the reload arrow on the extension's card. Your
filter choices are kept, and they survive moving the folder.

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

Log in with a username and password inside the app. "Sign in with Google" and
"Sign in with Apple" don't work inside an embedded web view.

### Building the app yourself (Android and iOS)

The app is built with Expo and React Native. You need Node 20 or newer, and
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

Nothing is collected or sent anywhere. The project has no servers, analytics
or network requests of its own.

- The extension asks only for the `storage` permission and runs only on
  instagram.com, x.com and twitter.com. Your filter choices sync through your
  browser account.
- The app stores your choices on the device.
- Daily usage is kept in each site's own local storage on your device, so the
  time limit works without any extra permissions.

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
