# Instagram

Covers instagram.com in desktop and phone layouts: reels, ads, Explore,
suggested posts and accounts, the Following feed, stories, notes, shopping,
like counts, app promos, notification badges, autoplay and the daily limit.

- **Last checked on the live site:** 2026-10-25, in the browser extension
  ("works well"). Engine changes since then were tested on the mock page only.
- **One at a Time** (off by default) has never run on the live site. It
  assumes a feed post is `main article` and that the page itself scrolls.
  Save assumes the bookmark under a post is an `svg` labelled "Save", which
  becomes "Remove" once saved.
- **Not checked live:** anything behind a login in the Android app.
- **Hooks:** `hideSuggestionBlock` finds the block around a "Suggested for
  you" heading; `hideNotesRow` finds the row of Notes bubbles above the chats.
- **Following feed:** `preferredFeed` in `site.js` says where it lives.
- **Tests:** `site.test.js`, against `fixtures/mock.html`, in Chromium and
  WebKit.
