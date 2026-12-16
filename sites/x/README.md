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
- **One at a Time** is not offered here yet. X positions its timeline cells
  itself as you scroll, so stretching them with CSS needs trying on the live
  site first.
