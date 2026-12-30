# Contributing

Thanks for helping. This project is small on purpose, and a few rules keep it
that way.

## What this project will not take

These are not matters of taste; they are what the project is.

- No rule aimed at an ad, a paid offer (Premium, verification) or a "get the
  app" promotion. A check refuses lines that look like one; it catches the
  obvious, and review catches the rest. An ad inside something a list hides
  (a promoted trend inside the trends box) goes with it; that is accepted.
- Nothing that clicks, types, scrolls or sends anything on a person's behalf.
- No script of ours inside Instagram's or X's pages. The lists are hiding
  rules only: no scriptlets (`##+js`), no network rules, no `:remove()` or
  `:style()`. The helper has no content script and no `scripting`
  permission.
- Nothing that collects or sends data. The helper never talks to a server.
- No new sites for now: Instagram and X only.

## Setting up

```
npm install
npx playwright install chromium firefox webkit
npm test
```

`npm test` never contacts Instagram or X. The tests answer for those
addresses with the invented pages in `samples/`, and the browser that runs
the helper is started so that no other host name resolves at all.

If you have Brave installed, run these when you change a list or the helper.
Both use a new empty profile and no window, and leave your own Brave alone.
Brave fetches its own parts from Brave's servers while they run; Instagram
and X are still answered from this machine.

```
npm run test:brave              # all lists together, through Brave itself
npm run test:brave -- --each    # also each list on its own (several minutes)
BROWSER_PATH="/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" node tests/helper.test.js
```

## The lists

Each file in `lists/` named `instagram-*.txt` or `x-*.txt` is one thing to
hide, and is what people subscribe to. There is no list of everything: a
person adds each thing they want hidden. `npm run build` writes
`helper/lists.js`, the helper popup's list of lists, from them; never edit
that by hand.

People's browsers read the lists from the `live` branch, not from `main`.
A release moves `live`, and the change then reaches everyone who added a
list the next time their browser looks for a new copy, with no action on
their part. Brave on a computer looks every 24 hours. So a list change can
be merged, tried on the real site, and only then released.

### Rule forms

Only these forms are allowed, because each was tried in Brave and worked.
The forms named as not allowed at the end of this section were tried too,
and failed. Anything else has not been tried, and is refused for that
reason. `scripts/lists.js` does the refusing, and `tests/lists.test.js`
keeps a table of lines that must stay refused.

```
site##selector
site##selector:has-text(/^words$/)
site##selector:has-text(/^words$/):upward(2)
site##selector:has-text(/^words$/):upward(article)
site##selector:matches-css(background-color: rgb(255, 48, 64))
```

- `site` is exactly `www.instagram.com` in an `instagram-` list and
  `x.com,twitter.com` in an `x-` list.
- `selector` is ordinary CSS, one selector per line: no comma outside
  brackets (use `:is(a, b)`). Of the pseudo-classes, only `:has()`, `:is()`,
  `:not()`, `:where()`, `:empty` and the child-position ones (`:first-child`,
  `:nth-child()` and so on) are allowed. An attribute test is `[name]` or
  `[name="value"]` (also `*=`, `^=`, `$=`, `~=`, `|=`), with a lower-case
  name and the value in double quotes.
- The words are a pattern between slashes, with an optional `i` after them.
  It must start with `^` and end with `$`, so it can only match a whole
  label, never a sentence that contains it. For the same reason: no `|`
  outside brackets (write `/^(this|that)$/`), no `.` outside `[...]`, and
  nothing that could match an empty text.
- The only header lines are `! Title:`, `! Description:`, `! Homepage:`,
  `! License:` and `! Expires: 1 day`, once each, above the first rule. A
  comment must not look like one (`! Note: ...`), since some such lines
  change what a blocker does.
- No backslashes anywhere. Brave reads `\d` as something else. Write `[0-9]`
  for a digit and `[.]` for a full stop.
- `:upward()` takes 1 to 8 levels, or a plain selector for the nearest block
  above that matches it.
- Nothing may follow a text test except `:upward()`, and nothing may follow
  `:upward()`. In Brave, `span:has-text(/x/):upward(1) ~ div` hid an entire
  feed.
- Not allowed: `:not(:has(...))` before a test. AdGuard reads it
  differently and hid a whole page. Put such a condition inside
  `:upward(...)` instead, as `lists/instagram-notes.txt` does.
- Not allowed, because Brave ignores them: a text test inside `:has()`,
  `:matches-path()`, `:matches-media()`, `:xpath()`.
- Plain ASCII only.

A list cannot tell one page of a site from another, so a rule must be safe
on every page: in messages, on profiles, on a post's own page. When a rule
looks for words, ask what happens when a friend sends exactly those words,
and put that case in the sample page. Where no safe rule could be found, the
wrong hide is listed in `KNOWN_WRONG` in `tests/expected.js` and in the
README, not left out.

### Other languages

Some rules find a thing by its English words or by a button's English
spoken name, so they miss when the site is shown in another language. The
README's table says which lists. If you use Instagram or X in another
language, the most useful thing you can send is the exact words your
language shows in place of each English label in those lists ("Suggested
for you", "Suggestions for you", "Who to follow" and so on).

- The quick way: [open an issue](https://github.com/isstiaung/quiet-feed/issues/new/choose)
  with the language, each English label, and the words you see in its place,
  copied letter for letter.
- Or send a pull request that adds a line for your language beside the
  English one, as in [Changing a rule](#changing-a-rule), and say you saw it
  work on the real site.

One limit to know: the rule forms are plain ASCII only for now, because
letters outside it have not been tried in Brave. If your language needs
them, open the issue anyway; trying them is the next step.

### Changing a rule

1. Add the page structure to the sample page (`samples/instagram.html` or
   `samples/x.html`). Use invented names and words. If you worked from the
   real site, copy the shape, not the content.
2. Add the things that must stay visible too, with an `id`.
3. Change the list.
   If the worry is a page built differently from the sample (the block
   sharing a box with the feed, say), add that shape to `tests/shapes.js`
   with the ids that must stay.
4. Run `node tests/print-reference.js`, read the difference, and update
   `tests/expected.js`. That file lists, for every list and page, exactly
   what is hidden. Add what must never be hidden to `NEVER`.
5. `npm run build`, `npm test`, and `npm run test:brave` if you have Brave.
6. In the pull request, say whether you saw the rule work on the real site,
   and in which browser. A rule nobody has seen work there is a guess, and
   the README says so.

Pages saved from your own logged-in feed hold other people's posts and names.
Keep them in `samples/local/`, which git ignores, and never attach them to an
issue or a pull request.

## The helper

`helper/sites.js` holds every decision as a plain function of an address,
the settings and the clock. `helper/background.js` connects those to the
browser. Add a check to `tests/helper.test.js` for every change in
behaviour.

The helper has two ways to act, and they must agree:

- for a page load, the browser's own rules (`pageLoadRules`), which use the
  browser's pattern language (no lookahead);
- for a move inside a site that loads no page, `decide`, which uses
  JavaScript patterns.

When you add an address to one, add it to the other, and add it to the
tests both as a page load and as a move inside the sample page. Capital
letters make no difference in either.

## Releasing

One release covers the lists and the helper:

```
npm run set-version 2.0.1
```

Write what changed in `.github/RELEASE_NOTES.md` under a first line
`# Quiet Feed 2.0.1`, then a pull request, and once it is merged and its
`test` check is green, `git tag v2.0.1 && git push origin v2.0.1`.

The tag must be a commit on `main` whose `test` check passed. It runs the
tests again, checks that it matches the helper's version, publishes
`quiet-feed-helper.zip` with a `.sha256` file beside it, and moves the
`live` branch to the tag, which is what puts the lists in front of people.
The zip is the `helper/` folder and the licence; there is no signing key.
The job that publishes runs none of the project's code.
