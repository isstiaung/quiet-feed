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

## The one rule: edit `shared/`, then sync

The filter engine lives in `shared/` and nowhere else. The extension and the
mobile app get generated copies:

```
npm run sync      # after any change in shared/
npm run check     # fails if a generated copy is stale (CI runs this)
```

Never edit `chrome-extension/shared/` or `mobile/src/generated/` by hand.

## Fixing a broken filter

1. On the site, right-click the element that should be hidden and choose
   **Inspect**.
2. Find a stable hook: an `href`, an `aria-label`, an exact short text, or a
   structural pattern. Instagram's class names are generated and change
   often, so never use them.
3. Update the rule in `shared/filters.js`. The comment at the top of that file
   documents every field.
4. Add the structure to the site's mock page in `tests/` and a check to its
   test file, so the fix stays fixed.
5. Run `npm run sync` and `npm test`.

If you can't fix it yourself, open a "Broken filter" issue with the HTML of
the element and the popup's diagnostics. That's usually enough for someone
else to fix it.

To find out why something is hidden that shouldn't be, inspect it: every
element the engine hides carries `data-ind-hidden="<filter id>"`.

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
| `limit.state` | `off`, `exempt`, `counting`, `paused` (tab hidden, or covered in the app), `reached` | `trackUsage`, `showLimit`, `hideLimit`, `setForeground` |
| `redirects.following`, `redirects.search` | `on`, `tripped` (loop guard gave up for this tab), `unavailable` (no session storage) | `redirectAllowed` |
| `layout` | `narrow`, `wide` | `onResize` |
| `filters[id]` | `enabled`, and `hidden`, the number of things it hides right now | `updateFilters`, every pass |

The popup's status line, its per-filter counts and its "Copy diagnostics"
button all read this snapshot, and so do the tests. When you add behaviour
with a new state, add it to `inspect()` and assert on it, instead of leaving
it as a flag only the engine can see.

## Adding a filter

Add an entry to `FILTERS` in `shared/filters.js`. Prefer, in order:

- `block` rules for whole pages. They survive markup changes.
- `css` selectors built on `href` or `aria-label`.
- `js.selectors` when the target needs a structural decision.
- `js.textMatchers` with `exact: true` and a `context`, so captions and
  usernames can't trigger them.

Set `site` on the filter to the site it belongs to. Use `path` on a rule
when it should only act on some pages, such as the home timeline.

New behaviour that isn't hiding or blocking goes in `shared/injector.js` as a
named feature.

## Adding a site

1. Add the site to `SITES` in `shared/filters.js`: its hostnames, origin,
   home path, messages path and the paths the time limit ignores.
2. Add its filters with `site` set to the new id.
3. Add the hostnames to `content_scripts.matches` in
   `chrome-extension/manifest.json`.
4. Add a mock page to `tests/` and a test file like `tests/x.test.js`.
5. The mobile app picks the site up automatically in its site switcher.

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
npm run set-version 1.3.0     # writes the version to every file that has one
# commit that, and merge it to main
git tag v1.3.0 && git push origin v1.3.0
```

The workflow refuses a tag that doesn't match the version in the files.
The Android build only runs for a tag. Pull requests and merges run the
ordinary tests and nothing else. To try the release build without
publishing, for example after changing the workflow, run it by hand from
the Actions tab or with `gh workflow run release.yml --ref <your-branch>`.

Once per repository, the Android signing key has to be created and stored
in the repository's secrets:

```
bash scripts/setup-android-signing.sh
```

Keep the keystore file and its password. Android only updates an app with
one signed by the same key, so losing them means everyone has to uninstall
and install again.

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
accounts, scrape data or work around Instagram's privacy settings. Pull
requests in that direction won't be accepted.
