# Sites

One folder per site Quiet Feed works on. Adding a site means adding a folder
here; the engine in `shared/` doesn't change.

```
sites/<id>/
  site.js            the site and its filters
  hooks.js           optional: actions the engine doesn't have
  fixtures/mock.html a mock page with the site's structure, for the tests
  site.test.js       checks that run against the mock page
  README.md          what's covered, known gaps, when it was last checked live
```

## Adding a site

1. Copy `sites/x/` to `sites/<id>/` and empty it out. `x` is the smaller of
   the two.
2. In `site.js`, describe the site (`id` must be the folder name) and list
   its filters. Every field is explained at the top of `shared/registry.js`.
   Prefer, in order:
   - `block` rules for whole pages. They survive markup changes.
   - `css` selectors built on `href`, `aria-label` or `data-testid`.
   - `js.selectors` when the target needs a structural decision.
   - `js.textMatchers` with `exact: true` and a `context`, so captions and
     usernames can't trigger them.
3. If a rule needs to do something the engine's actions can't, add the action
   in `hooks.js` and name it in the rule's `action`. Keep hooks small: they
   get the element, the rule and `api.hide`, `api.nthParent` and
   `api.parentContainer`.
4. Build `fixtures/mock.html`: a hand-written page with the same hooks as the
   real one (never a copy of the site's markup, logos or anyone's posts), and
   write `site.test.js` against it.
5. Run `npm run sync`, then `npm test`. Sync joins the folder into the engine
   and adds the site's pages to the extension's manifest. The app's site
   switcher and the popup pick the site up by themselves.
6. Write the folder's `README.md`, including which rules a person has
   confirmed on the live site and when. Until then a selector is a guess.

Not yet per site: a few behaviours still live in the engine because only one
site needs them so far (Instagram's Following-feed redirect and its
suggestion and notes blocks). They move into hooks when a second site needs
something similar.
