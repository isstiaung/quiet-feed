# Quiet Feed

A filter engine for Instagram and X, shipped as a Chrome extension and an
Expo app. See README.md for what it does and CONTRIBUTING.md for how to
change it.

## Commands

```
npm run sync                      # after ANY edit in shared/ or sites/
npm test                          # sync check, registry, engine, each site, extension
(cd mobile && npm run typecheck)  # after editing mobile/
npm run set-version 1.3.0         # the only way to change the version
```

## Rules

- Edit the engine only in `shared/`, and a site's filters only in
  `sites/<id>/` (layout in sites/README.md). `chrome-extension/shared/` and
  `mobile/src/generated/` are generated copies; `npm test` fails if stale.
  Sync also writes the extension manifest's list of pages from the sites.
- The engine names no site (a test checks this). A site-specific action goes
  in that site's `hooks.js`, a site-specific address or setting in `site.js`.
- The real sites can't be reached from here. Tests run against the mock pages
  `sites/<id>/fixtures/mock.html`. A selector rule is a guess
  until a person confirms it on the live site, so say which changes are
  unverified.
- Every behaviour change needs a check (in the site's `site.test.js`, or
  `tests/` for the engine), with the page structure added to the mock page.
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
- Reporting to Rot Report (Android, off by default) must keep its three
  promises, listed in CONTRIBUTING.md: no token in the page, nothing collected
  or sent while off, only signed site definitions. `mobile/vendor/rot-report/`
  is copied from another project by `scripts/update-rot-report.js`; never
  edit it by hand.
- The mobile app can't be run here. Keep logic in `mobile/src/utils/`, which
  `tests/compile-mobile.js` compiles so the tests can cover it.
