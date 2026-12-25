# Contributing

Thanks for helping. Most contributions are one of two things: fixing a filter
that stopped working after an Instagram update, or adding a new filter.

## Setup

```
npm install
(cd mobile && npm install)
npx playwright install chromium webkit
npm test
```

`npm test` checks that generated files are current, runs the Instagram and X
tests in Chromium and WebKit, then loads the real extension in Chromium.
The suites run side by side, one process per browser; `TEST_JOBS=1 npm test`
runs them one after another, which is easier to read when one fails.

## The one rule: edit `shared/` and `sites/`, then sync

The filter engine lives in `shared/`, and each site's filters in its own
folder under `sites/`. The extension and the mobile app get generated copies:

```
npm run sync      # after any change in shared/ or sites/
npm run check     # fails if a generated copy is stale (CI runs this)
```

Never edit `chrome-extension/shared/` or `mobile/src/generated/` by hand.

## Fixing a broken filter

1. On the site, right-click the element that should be hidden and choose
   **Inspect**.
2. Find a stable hook: an `href`, an `aria-label`, an exact short text, or a
   structural pattern. Instagram's class names are generated and change
   often, so never use them.
3. Update the rule in the site's `sites/<id>/site.js`. The comment at the top
   of `shared/registry.js` documents every field.
4. Add the structure to the site's mock page, `sites/<id>/fixtures/mock.html`,
   and a check to its test file, so the fix stays fixed.
5. Run `npm run sync` and `npm test`.

If you can't fix it yourself, open a "Broken filter" issue with the HTML of
the element and the popup's diagnostics. That's usually enough for someone
else to fix it.

To find out why something is hidden that shouldn't be, inspect it: every
element the engine hides carries `data-ind-hidden="<filter id>"`. If that filter
hides a kind of feed item, the element also carries `data-ind-kind="<kind>"`.

## The engine's states

The engine keeps a few small state machines. `inspect()` returns all of them
as plain data. Run it in the page console of the mobile WebView, or in the
extension's content-script console context:

```js
__INSTA_INJECTOR.inspect()
```

| Field | States | Changed by |
|---|---|---|
| `engine` | `idle`, `waiting` (no `<body>` yet), `running` | `initFilters`, `start`, `destroyFilters` |
| `page` | `allowed`, `blocked` (hidden and leaving), `redirecting` | `guardUrl` only |
| `limit.state` | `off`, `exempt`, `counting`, `paused` (tab hidden, or covered in the app), `reached`, `passed` (used up, but the page showing is the one a link opened; its time still counts) | `trackUsage`, `showLimit`, `hideLimit`, `setForeground`, `setPass` |
| `pass` | `none`, `here` (the app opened this page from a link someone sent, and it is let through a filter that blocks its kind and through a used-up limit), `elsewhere` (there is such a page, and this isn't it). Two addresses are the same page when `passKey` in `shared/registry.js` says so: the same item id where the site's `linkItems` names one, else the same path | `setPass` only (the app calls it; see `mobile/src/utils/incomingLink.ts` for what it accepts as a link) |
| `redirects.following`, `redirects.search` | `on`, `tripped` (loop guard gave up for this tab), `unavailable` (no session storage) | `redirectAllowed` |
| `redirectedFrom` | `null`, or the path the engine moved you from (`/reels/`), or `tab:<name>` for a tab it switched away from. Also on the page as `<html data-ind-redirected-from>` | `noteRedirect`, `applyRedirectMark`, `preferTab` |
| `usageKept` | `host` when the host gave the engine its own place for today's count (`setUsageStore`; the extension does, so the site can't read or change it), else `page` (the site's localStorage; the app, where the site could read or change it) | `setUsageStore` |
| `saveTo` | `host` when the host gave a function that keeps saved posts (`setSaver`; the extension's hands them to Rot Report's extension, the app's to the collector's `recordSave`), else `site`. With `host`, Save offers the post's address and id (both `null` for a post with no page of its own, such as an ad) and its element to that function and presses the site's bookmark only if it answers anything but `true`, fails, or takes over three seconds. A host that is keeping saves but couldn't take this one answers `'declined'`, and then a message says the save went to the site. Nothing about a save is written on the page beyond `data-ind-action="save"` | `saveItem`, `setSaver` |
| `lastSave` | `null` until Save is pressed, then `{ host, site, undo }` for the last press. `undo`: `not-offered`, `offered` (the message is showing an Undo button, for about five seconds), `expired`, `done`, `failed` (the host or the site's control couldn't take the save back; the post stays marked saved). Undo is offered for a save the host kept only if the host gave `setSaver` a second function that takes a save back (the extension asks Rot Report's extension with `unsave`; the app uses the collector's `recordUnsave`, from 0.1.9), and for a save that pressed the site's control only where the site names its `saved` control. `host`: `none` (no host function), `no-address` (the post had no address or id, and the host didn't keep it), `asked` or `asked-no-address` (waiting for the answer), `kept`, `declined`, `absent` (any other answer), `failed`, `timeout`, `not-asked`. `site`, what was done with the site's own control: `not-tried`, `pressed`, `already-saved`, `no-control`, `post-gone`, `no-post` (nothing on screen to save). Every press also ends in something you can see: the feed moves on, or a message says why not | `saveItem` |
| `feedMode` | `normal`, `paged` (one item per screen). Also on the page as `<html data-ind-feed-mode="paged">`; an item you act on gets `data-ind-action="skip"`, `"save"` or `"open"` | `updateFeedMode`, `skipItem`, `saveItem`, `onClick` |
| `feedEnd` | `open`, `checking` (Skip or Save found nothing after the item on screen and scrolled on so the site loads more), `reached` (nothing came in about two seconds; a message says "No more posts for now"). Back to `open` when a later item appears or the feed stops being paged | `moveOn` |
| `backTo` | Where the Back button of a paged feed goes from the item on screen: `post` (the item before it; a skip on that item is taken back), `top` (up to what the site shows above its first loaded item), `none` (nothing to go back to, and the button is not shown). |
| `feedPlace` | Whether a paged feed knows the post to come back to: `none`, `kept` (the post on screen, or the one you opened, is remembered by its id, in memory only), `returning` (the paged feed came back on the same path, after a visit to a post's own page say; the engine looks for that post for up to five seconds, then holds the page on it for a second and a half while the site settles; your own touch, wheel or key ends this), `returned`, `lost` (the site no longer had the post). Needed because a site puts the page back by a distance it measured while its items were not a screen tall. |
| `uiTone` | `dark` or `light`: how the engine's own buttons and messages are drawn, following the page (its body's background colour, or the device's light or dark setting where that says nothing). Also on those elements as `data-ind-tone`. |
| `layout` | `narrow`, `wide` | `onResize` |
| `filters[id]` | `enabled`, and `hidden`, the number of things it hides right now | `updateFilters`, every pass |

The popup's status line, its per-filter counts and its "Copy diagnostics"
button all read this snapshot, and so do the tests. When you add behaviour
with a new state, add it to `inspect()` and assert on it, instead of leaving
it as a flag only the engine can see.

## Adding a filter

Add an entry to `filters` in the site's `sites/<id>/site.js`. Prefer, in order:

- `block` rules for whole pages. They survive markup changes.
- `css` selectors built on `href` or `aria-label`.
- `js.selectors` when the target needs a structural decision.
- `js.textMatchers` with `exact: true` and a `context`, so captions and
  usernames can't trigger them.

A filter belongs to the site whose folder it is in. Use `path` on a rule
when it should only act on some pages, such as the home timeline.

An action only one site needs goes in that site's `hooks.js`. New behaviour
that isn't hiding or blocking goes in `shared/injector.js` as a named feature.

## Adding a site

Add a folder to `sites/`. [sites/README.md](sites/README.md) walks through
it. Nothing in `shared/`, the extension or the app needs editing: `npm run
sync` joins the folder into the engine and adds the site's pages to the
extension's manifest, and `npm test` runs its `site.test.js`.

## Reporting to Rot Report (Android app)

Off by default; what it does and sends is in the README under "Privacy".

- The logic is in `mobile/src/utils/report/` and is tested without a phone
  (`tests/report.test.js`, with a pretend server). `mobile/src/report.ts`
  joins it to the phone's storage, and `mobile/src/backgroundSend.ts` to
  Android's background scheduler.
- The collector that runs inside the pages is Rot Report's, not ours. It is
  copied into `mobile/vendor/rot-report/` with
  `node scripts/update-rot-report.js <path to the Rot Report repo>`, then
  `npm run sync`. Read the diff before committing: it runs in the sites'
  pages. `tests/collector.test.js` runs it beside the filters on the mock
  pages.
- Three things must stay true, and each has a check: the page never gets the
  token; nothing is collected or sent while reporting is off; a site
  definition from the server is used only if its signature and hash check out
  and it keeps every private page the shipped one lists.

## Icons

The icon is drawn in the SVG files in `chrome-extension/icons`. Every PNG,
for the extension and the app, is rendered from them:

```
npm run icons
```

The Android icon's background colour is `adaptiveIcon.backgroundColor` in
`mobile/app.json`; keep it the same as the SVG's background.

## Releasing

A release is a git tag. Pushing it makes GitHub build the extension zip and
a signed Android APK and publish them
(`.github/workflows/release.yml`).

```
npm run set-version 1.3.1     # writes the version to every file that has one
# commit that, and merge it to main
git tag v1.3.1 && git push origin v1.3.1
```

The workflow refuses a tag that doesn't match the version in the files.
The Android build only runs for a tag. Pull requests and merges run the
ordinary tests and nothing else. To try the release build without
publishing, for example after changing the workflow, run it by hand from
the Actions tab or with `gh workflow run release.yml --ref <your-branch>`.

The Android build keeps Gradle's files between runs, which roughly halves
it. A tag's build can only read a cache saved on `main`, and GitHub deletes
a cache nobody has used for a week, so before a release that follows a quiet
spell or a change to the app's packages, run the workflow by hand on `main`
once (`gh workflow run release.yml --ref main`) if you want the fast build.

Once per repository, the Android signing key has to exist and GitHub needs
a copy:

```
AWS_PROFILE=<profile> AWS_REGION=<region> bash scripts/setup-android-signing.sh
```

Run it in your own terminal. It makes the key with a random password that
nobody types or sees, keeps both in `~/.config/quiet-feed/signing/` (outside
the repository), backs them up to a private, versioned, encrypted S3 bucket,
checks the backup opens and matches, and only then gives GitHub its copy.
It never makes a second key and never overwrites a backup that differs.

- On a public repository GitHub's copy goes in a `release` environment that
  only version tags can use. On a private one (free accounts have no
  environments there) it is a repository secret; after making the repository
  public, run the script again with `--secrets-only` to move it.
- `--secrets-only` also refills GitHub from the files on this machine, for
  example after restoring from the backup. `--verify-only` re-checks the
  backup.
- GitHub's copy can't be read back. The folder and the bucket are the only
  readable copies. Android only updates an app with one signed by the same
  key, so losing both means everyone has to uninstall and install again.

The extension's `key` in `manifest.json` is a public key that fixes its id.
Don't change it: a new id makes browsers treat it as a different extension
and drop everyone's settings.

## Pull requests

- Keep each pull request to one fix or feature.
- Include tests for the behaviour you changed.
- Make sure `npm test` and `npm run check` pass, and
  `npm run typecheck` in `mobile/` if you touched the app.
- Describe what you checked on the real Instagram site. The tests use a mock
  page, so a live check is the only way to confirm a selector.

## Scope

This project removes distractions. It doesn't download content, automate
accounts, scrape other people's data or work around Instagram's privacy
settings. The one thing that leaves the app, and only when the user switches
it on, is a record of their own reading, sent to their own server. Pull
requests in that direction won't be accepted.
