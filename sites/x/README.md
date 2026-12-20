# X

Covers x.com and twitter.com: the Following tab, ads, Who to follow, trends,
Grok and Premium, engagement counts, notification badges, autoplay and the
daily limit.

- **Last checked on the live site:** never. Every rule here is unverified.
  They rely on X's `data-testid` hooks (`cellInnerDiv`, `placementTracking`,
  `UserCell`, `trend`, `sidebarColumn`) and the tab list's labels.
- **Hooks:** `hideCell` hides a timeline cell, or the post itself outside a
  timeline.
- **Tests:** `site.test.js`, against `fixtures/mock.html`, in Chromium and
  WebKit.
- **One at a Time** (off by default) has never run on the live site, and is
  the least certain rule here. X positions its timeline cells itself as you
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
