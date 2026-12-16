# Instagram

Covers instagram.com in desktop and phone layouts: reels, ads, Explore,
suggested posts and accounts, the Following feed, stories, notes, shopping,
like counts, app promos, notification badges, autoplay and the daily limit.

- **Last checked on the live site:** 2026-10-25, in the browser extension
  ("works well"). Engine changes since then were tested on the mock page only.
- **One at a Time** (off by default) has never run on the live site. It
  assumes a feed post is `main article` and that the page itself scrolls.
- **Not checked live:** anything behind a login in the Android app.
- **Tests:** this site's checks are in `tests/engine.test.js`, because the
  engine's own tests were written against this mock page. A `site.test.js`
  here would be picked up as well.
- **Still in the engine, not in hooks:** the Following-feed redirect and the
  suggestion-block and notes-row actions.
