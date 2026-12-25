# X

Covers x.com and twitter.com: the Following tab, ads, Who to follow, trends,
Grok and Premium, engagement counts, notification badges, autoplay and the
daily limit.

- **Last checked on the live site:** 2026-12-19, in the Android app (1.3.3):
  the feed is filtered. The rules were not checked one by one. They rely on
  X's `data-testid` hooks (`cellInnerDiv`, `placementTracking`, `UserCell`,
  `trend`, `sidebarColumn`), the tab list's labels and, for the list layout
  (seen on x.com, December 2026), ids and `aria-label`s.
- **Hooks:** `hideCell` hides a timeline cell, or the post itself outside a
  timeline. `hideLabelCell` does so for the label "Ad" or "Promoted", unless the
  word is in what the person wrote (`tweetText`, an id ending in `-text`, or
  an element with a `lang`). That the label itself is never in one of those
  is a guess: if ads come back, look there first.
- **Tests:** `site.test.js`, against `fixtures/mock.html`, in Chromium and
  WebKit.
- **Links opened in the app** (`linkItems`, `linkDrop`): not yet seen on the
  live site. A post is `/<name>/status/<id>` or `/i/web/status/<id>`, with
  anything after the id (a photo, a video) still the same post; `s` and `t`
  are taken to be what the Share button adds.
- **One at a Time** (off by default): seen working in the Android app on
  2026-12-20 (Skip, Back, Save to Rot Report, Undo). The keys and the light
  look are not yet seen on the live site. X positions its timeline cells itself as you
  scroll; the mode stretches each cell that holds a post to a full screen and
  relies on X measuring the cell again. If the timeline overlaps or jumps,
  that assumption is wrong.
  Save presses `[data-testid="bookmark"]` inside the post. X doesn't always
  show a bookmark under a post (on a phone it can sit in the share menu);
  then Save says it couldn't find one and stays on the post.
  Open a post and come back, and X puts the timeline back some posts further
  on (seen in the app on a phone, 2026-12-20). The engine returns to the post
  you opened (`feedPlace` in CONTRIBUTING.md).
  While X's bar is showing (at the top, or just after coming back), Skip
  stopped between two posts: the bar hides as the page moves (seen in the
  app, same day). The engine now checks the page came to rest on the post it
  was sent to, and puts it there if not.
