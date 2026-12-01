# Quiet Feed

A filter engine for Instagram and X, shipped as a Chrome extension and an
Expo app. See README.md for what it does and CONTRIBUTING.md for how to
change it.

## Commands

```
npm run sync                      # after ANY edit in shared/
npm test                          # sync check, engine + X + extension tests
(cd mobile && npm run typecheck)  # after editing mobile/
npm run set-version 1.3.0         # the only way to change the version
```

## Rules

- Edit the engine only in `shared/`. `chrome-extension/shared/` and
  `mobile/src/generated/` are generated copies; `npm test` fails if stale.
- The real sites can't be reached from here. Tests run against the mock pages
  `tests/fixture.html` and `tests/fixture-x.html`. A selector rule is a guess
  until a person confirms it on the live site, so say which changes are
  unverified.
- Every behaviour change needs a check in `tests/`, with the page structure
  added to the mock page.
- State lives in named states reported by `__INSTA_INJECTOR.inspect()`
  (table in CONTRIBUTING.md). Assert on that snapshot in tests, and add new
  states to it.
- When a filter misbehaves on the live site, ask for the element's outerHTML
  and the popup's "Copy diagnostics" output. `data-ind-hidden` on an element
  names the filter that hid it.
- Releases are tags (`v1.3.0`); see "Releasing" in CONTRIBUTING.md. Never
  change `key` in `chrome-extension/manifest.json`, and never handle the
  Android signing key or its password: the user runs
  `scripts/setup-android-signing.sh` themselves.
- The mobile app can't be run here. Keep logic in `mobile/src/utils/`, which
  `tests/compile-mobile.js` compiles so the tests can cover it.
