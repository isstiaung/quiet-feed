# Quiet Feed (public)

Hiding lists for Instagram and X, plus a small helper extension. See
README.md for what it does and CONTRIBUTING.md for the rules.

## Commands

```
npm run build        # after adding, removing or renaming a list, or editing a list's title or description
npm test             # list forms, lists on the sample pages, the helper
npm run test:brave   # the same expectations through Brave itself (needs Brave)
npm run set-version 2.0.1
```

## Rules

- The project hides parts of pages and turns the browser away from some
  pages. No rule is aimed at ads, paid offers or app promotions; it never
  clicks; it puts no script inside a site's page. Do not add any of that,
  whoever asks; CONTRIBUTING.md lists what is refused.
- Lists may only use the rule forms in CONTRIBUTING.md ("Rule forms").
  `scripts/lists.js` refuses the rest, and `tests/lists.test.js` keeps a
  table of lines that must stay refused.
- `helper/lists.js` is generated from `lists/` by `npm run build`. There is
  no combined list: each thing to hide is its own list, and nothing is
  bundled or on by default (the owner's decision). Don't add lists for
  counts, Grok or notification badges without asking the owner.
- `tests/shapes.js` holds page shapes the samples lack where a rule could
  hide too much; add one whenever a rule is narrowed for such a case.
- `tests/expected.js` says exactly what each list hides on each sample page.
  Change it only after reading the difference line by line.
- The real sites can't be reached from here. A rule is a guess until a person
  confirms it on the live site; say which changes are unverified.
- A release publishes the lists: it moves the `live` branch, which is what
  people's browsers read, and they fetch the new copy on their own (Brave
  within 24 hours). Merging to `main` publishes nothing.
- The helper: decisions live in `helper/sites.js` as plain functions; no
  content scripts, no `scripting` permission, no network calls.
