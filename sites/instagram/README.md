# Instagram

Covers instagram.com in desktop and phone layouts: reels, ads, Explore,
suggested posts and accounts, the Following feed, stories, notes, shopping,
like counts, app promos, notification badges, autoplay and the daily limit.

- **Last checked on the live site:** 2026-10-25, in the browser extension
  ("works well"). Engine changes since then were tested on the mock page only.
- **One at a Time** (off by default): seen working in the browser extension
  and in the Android app in December 2026 (Skip, and Save both to the site's
  bookmark and to Rot Report). It assumes a feed post is `main article` and
  that the page itself scrolls. Save assumes the bookmark under a post is an
  `svg` labelled "Save", which becomes "Remove" once saved.
  Not yet seen on the live site: Back (how Instagram puts earlier posts
  back when you scroll up is a guess), the keys, Undo (it presses the
  "Remove" bookmark, or asks Rot Report to take the save back), and the
  light look on a light page.
- **Ads on the phone layout** are labelled "Ad", not "Sponsored" (seen in
  the Android app, 2026-12-20). The rule for that label is a guess from the
  outside: the page's markup could not be read there, only the label and
  the fact that such a post gave Save no `/p/` or `/reel/` link. Seen
  hiding them in the Android app on 2026-12-20 (Settings counted 4 hidden,
  and none were left in the feed).
- **Hooks:** `hideSuggestionBlock` finds the block around a "Suggested for
  you" heading; `hideNotesRow` finds the row of Notes bubbles above the chats; `hideAdPost`
  hides a post labelled "Ad" that has no page of its own.
- **Following feed:** `preferredFeed` in `site.js` says where it lives.
- **Links opened in the app** (`linkItems`, `linkDrop`): not yet seen on the
  live site. Guesses: a reel's own page is `/reel/<id>/` or `/reels/<id>/`
  and nothing on it is an `article` holding a link to another reel (the
  rule that hides reels in a feed is off on those pages); moving to the next
  reel changes the address, which is what sends you back; `igsh` and
  `igshid` are the only parts of a shared address that name the sharer.
- **Tests:** `site.test.js`, against `fixtures/mock.html`, in Chromium and
  WebKit.
