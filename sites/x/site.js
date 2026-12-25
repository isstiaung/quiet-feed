/**
 * X (Twitter): what Quiet Feed hides and blocks there.
 *
 * X has two layouts, and each rule below names both where it can.
 *
 * The list layout (seen on x.com in a desktop browser, December 2026) has no
 * data-testid in the timeline. Posts are `main ul > li` items that X places
 * itself, each holding div[role="article"] and an article. A post's parts
 * carry ids ending in -author, -time, -text, -counts; buttons are found by
 * aria-label; the sidebar is an aside of sections.
 *
 * The older layout marks everything with data-testid. Timeline items are
 * div[data-testid="cellInnerDiv"] cells; tweets are article elements.
 *
 * The fields are described at the top of shared/registry.js.
 * After editing, run `npm run sync`.
 */
(function (root) {
  'use strict';

  root.__QUIET_FEED.defineSite({
    id: 'x',
    order: 2,
    label: 'X',
    origin: 'https://x.com',
    // The site itself only. ads., pro., developer. and help.x.com are other
    // products; the timeline's rules and time limit don't belong there.
    hosts: /^((www|mobile)\.)?(x|twitter)\.com$/i,
    matches: [
      '*://x.com/*', '*://www.x.com/*', '*://mobile.x.com/*',
      '*://twitter.com/*', '*://www.twitter.com/*', '*://mobile.twitter.com/*',
    ],
    homePath: '/home',
    messagesPath: '/messages',
    limitExempt: /^\/(messages|settings|login|logout|i\/flow|i\/chat)(\/|$)/,
    // A post, under its author's name or the nameless address X also uses,
    // and with or without a photo or video open.
    linkItems: [/^\/(?:[^/]+|i\/web)\/status\/(\d+)/],
    // Added by the Share button: where and by whom the link was shared.
    linkDrop: /^(s|t|ref_src|ref_url|utm_\w+)$/i,
    filters: [
    {
      id: 'xFollowingTab',
      group: 'feed',
      label: 'Open Following Feed',
      description: 'The Following tab instead of For you, with For you hidden',
      defaultEnabled: true,
      js: {
        selectors: [
          {
            selector: '[role="tablist"]',
            action: 'preferTab',
            selectText: 'Following',
            hideText: 'For you',
            path: /^\/home\/?$/,
            repeat: true,
          },
        ],
      },
    },
    {
      id: 'xAds',
      kind: 'ad',
      label: 'Hide Ads',
      description: 'Promoted posts',
      defaultEnabled: true,
      css: [
        'div[data-testid="cellInnerDiv"]:has([data-testid="placementTracking"])',
        // List layout: every post's label list names an element whose id ends
        // in -promoted; only an ad should have that element. Not yet seen on
        // a real ad.
        'main ul > li:has([id$="-promoted"])',
      ],
      js: {
        textMatchers: [
          { text: ['Ad', 'Promoted'], exact: true, context: 'article', action: 'hideLabelCell' },
        ],
      },
    },
    {
      id: 'xWhoToFollow',
      kind: 'suggested_account',
      label: 'Hide Who to Follow',
      description: 'Follow suggestions in the timeline and sidebar',
      defaultEnabled: true,
      css: [
        'aside[aria-label="Who to follow"]',
        'div[data-testid="cellInnerDiv"]:has(a[href^="/i/connect_people"])',
        // List layout: the sidebar box that ends in a "Show more" link to
        // the suggestions page, and the same in the timeline.
        'aside section:has(a[href*="/i/connect_people"])',
        'main ul > li:has(a[href*="/i/connect_people"])',
      ],
      js: {
        textMatchers: [
          { text: 'Who to follow', exact: true, action: 'hideLabelCell', path: /^\/home\/?$/ },
        ],
        selectors: [
          // Account cards inside the home timeline. Follower lists elsewhere stay.
          { selector: 'div[data-testid="cellInnerDiv"]:has([data-testid="UserCell"])', action: 'hide', path: /^\/home\/?$/ },
          // List layout: a timeline item with a Follow button and no post in it.
          { selector: 'main ul > li:has(button[aria-label^="Follow @"]):not(:has(article))', action: 'hide', path: /^\/home\/?$/ },
        ],
      },
    },
    {
      id: 'xTrends',
      label: 'Hide Trends',
      description: '"What\'s happening" and the Explore feed. Search still works',
      defaultEnabled: true,
      blockedMessage: 'Trends are blocked',
      css: [
        '[data-testid="sidebarColumn"] section:has([data-testid="trend"])',
        '[aria-label="Timeline: Trending now"]',
        // List layout: the sidebar's news box and its trends box.
        'aside section:has(a[href*="/i/trending/"])',
        'aside section:has(a[href*="src=trend_click"])',
      ],
      js: {
        selectors: [
          { selector: '[data-testid="trend"]', action: 'hideCell' },
          // On the Explore page, keep the search box and hide the feed under it.
          { selector: '[data-testid="primaryColumn"] [data-testid="cellInnerDiv"]', action: 'hide', path: /^\/explore\/?$/ },
        ],
      },
      block: [
        { path: /^\/explore\/tabs\// },
        { path: /^\/i\/trends/ },
      ],
    },
    {
      id: 'xGrokPremium',
      label: 'Hide Grok & Premium',
      description: 'Grok buttons and Premium upsells',
      defaultEnabled: true,
      css: [
        'a[href="/i/grok"]',
        'a[href^="/i/premium"]',
        'a[href^="/i/verified"]',
        'button[aria-label="Grok actions"]',
        'aside[aria-label="Subscribe to Premium"]',
        '[data-testid="sidebarColumn"] div:has(> div > aside[aria-label="Subscribe to Premium"])',
        // List layout: the sidebar's Premium box, the Grok panel docked at
        // the bottom, and the Grok button under each post.
        'aside section:has(a[href*="/i/premium"])',
        'button[aria-label="Expand Grok"]',
        '[role="region"][aria-label="Grok"]',
        'button[aria-label="Explain this post"]',
      ],
    },
    {
      id: 'xCounts',
      label: 'Hide Engagement Counts',
      description: 'Reply, repost, like, view and follower counts',
      defaultEnabled: true,
      css: [
        '[role="group"] [data-testid="app-text-transition-container"]',
        '[role="group"] a[href$="/analytics"]',
        // List layout: the number beside each button under a post.
        '[role="group"][id$="-counts"] button > span > span',
      ],
      js: {
        selectors: [
          { selector: 'a[href$="/followers"] span', action: 'hideCountText' },
          { selector: 'a[href$="/verified_followers"] span', action: 'hideCountText' },
          { selector: 'a[href$="/following"] span', action: 'hideCountText' },
        ],
      },
    },
    {
      id: 'xBadges',
      label: 'Hide Notification Badges',
      description: 'Unread counts and the count in the tab title',
      defaultEnabled: true,
      css: [
        'a[href="/notifications"] [aria-label*="unread"]',
        'a[href="/messages"] [aria-label*="unread"]',
        'a[href="/i/chat"] [aria-label*="unread"]',
      ],
      js: {
        selectors: [
          {
            selector: 'a[href="/notifications"], a[href="/messages"], a[href="/i/chat"], ' +
              'a[data-testid="AppTabBar_Notifications_Link"], a[data-testid="AppTabBar_DirectMessage_Link"]',
            action: 'hideBadgesNear',
            repeat: true,
          },
        ],
      },
      features: ['stripTitleCount'],
    },
    {
      id: 'xAutoplay',
      group: 'feed',
      label: 'Stop Autoplay',
      description: 'Videos stay paused until you tap them',
      defaultEnabled: true,
      features: ['pauseAutoplay'],
    },
    {
      id: 'xDailyLimit',
      group: 'time',
      label: 'Daily Time Limit',
      description: 'Show a stop screen once your daily time is up. Messages stay open',
      // Off to start: someone who installs a filter has not asked for a timer.
      defaultEnabled: false,
      features: ['dailyLimit'],
      setting: {
        key: 'xDailyLimitMinutes',
        label: 'Minutes per day',
        choices: [10, 15, 20, 30, 45, 60, 90],
        default: 30,
      },
    },
    {
      id: 'xPagedFeed',
      group: 'feed',
      label: 'One at a Time',
      description: 'Show one post per screen on your home timeline, with Skip, Save and Back buttons',
      defaultEnabled: false,
      // One post in the home timeline. X draws the timeline as a list whose
      // items it places itself, following the height of what is inside each
      // one, so the part inside is what gets stretched (seen on x.com,
      // December 2026). The second form is the older timeline, kept for
      // wherever X still serves it.
      paged: {
        item: ':is(main ul > li:has(article), div[data-testid="cellInnerDiv"]:has(article))',
        stretch: '> *',
        path: /^\/home\/?$/,
        // The bookmark under a post, where X shows one. What it is called
        // once a post is saved is a guess until someone checks it, so the
        // guesses are wide and the same as Rot Report's (its x definition
        // 2026.12.23-1): pressed, or a label that has "Bookmarked" in it
        // ("12 Bookmarks. Bookmarked") or starts with "Remove". The engine
        // looks for a saved one first, so the wider save rule can't unsave.
        save: 'button[aria-label="Bookmark"]:not([aria-pressed="true"]), [data-testid="bookmark"], ' +
          '[data-engagement-action="bookmark"] button',
        saved: 'button[aria-label*="Bookmarked"], button[aria-label^="Remove"][aria-label*="ookmark"], ' +
          'button[aria-label="Bookmark"][aria-pressed="true"], [data-testid="removeBookmark"], ' +
          '[data-engagement-action="bookmark"] button:is([aria-pressed="true"], [aria-label^="Remove"])',
        // The post's own page. The list layout puts a hidden link first in
        // each post; the older layout has the link around the post's time.
        link: ['a[href*="/status/"][aria-hidden="true"]', 'a[href*="/status/"]:has(time)', 'a[href*="/status/"]'],
        linkPath: /^\/[^/]+\/status\/\d+/,
        linkId: /\/status\/(\d+)/,
      },
    },
    ],
  });
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof self !== 'undefined' ? self
  : typeof window !== 'undefined' ? window
  : undefined);
