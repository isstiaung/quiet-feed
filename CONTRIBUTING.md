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

`npm test` checks that generated files are current, runs the engine tests in
Chromium and WebKit, then loads the real extension in Chromium.

## The one rule: edit `shared/`, then sync

The filter engine lives in `shared/` and nowhere else. The extension and the
mobile app get generated copies:

```
npm run sync      # after any change in shared/
npm run check     # fails if a generated copy is stale (CI runs this)
```

Never edit `chrome-extension/shared/` or `mobile/src/generated/` by hand.

## Fixing a broken filter

1. On instagram.com, right-click the element that should be hidden and choose
   **Inspect**.
2. Find a stable hook: an `href`, an `aria-label`, an exact short text, or a
   structural pattern. Instagram's class names are generated and change
   often, so never use them.
3. Update the rule in `shared/filters.js`. The comment at the top of that file
   documents every field.
4. Add the structure to `tests/fixture.html` and a check to
   `tests/engine.test.js`, so the fix stays fixed.
5. Run `npm run sync` and `npm test`.

If you can't fix it yourself, open a "Broken filter" issue with the HTML of
the element. That's usually enough for someone else to fix it.

## Adding a filter

Add an entry to `FILTERS` in `shared/filters.js`. Prefer, in order:

- `block` rules for whole pages. They survive markup changes.
- `css` selectors built on `href` or `aria-label`.
- `js.selectors` when the target needs a structural decision.
- `js.textMatchers` with `exact: true` and a `context`, so captions and
  usernames can't trigger them.

New behaviour that isn't hiding or blocking goes in `shared/injector.js` as a
named feature.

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
