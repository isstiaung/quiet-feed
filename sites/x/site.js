/**
 * X (Twitter): what Quiet Feed hides and blocks there.
 *
 * X marks its interface with data-testid attributes, which change far less
 * often than Instagram's markup. Timeline items are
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
    hosts: /(^|\.)(x|twitter)\.com$/i,
    matches: ['*://*.x.com/*', '*://*.twitter.com/*'],
    homePath: '/home',
    messagesPath: '/messages',
    limitExempt: /^\/(messages|settings|login|logout|i\/flow|i\/chat)(\/|$)/,
    filters: [
    {
      id: 'xFollowingTab',
      label: 'Following Feed',
      description: 'Open the Following tab instead of For you, and hide For you',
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
      label: 'Ads',
      description: 'Hide promoted posts',
      defaultEnabled: true,
      css: [
        'div[data-testid="cellInnerDiv"]:has([data-testid="placementTracking"])',
      ],
      js: {
        textMatchers: [
          { text: ['Ad', 'Promoted'], exact: true, context: 'article', action: 'hideCell' },
        ],
      },
    },
    {
      id: 'xWhoToFollow',
      kind: 'suggested_account',
      label: 'Who to Follow',
      description: 'Hide follow suggestions in the timeline and sidebar',
      defaultEnabled: true,
      css: [
        'aside[aria-label="Who to follow"]',
        'div[data-testid="cellInnerDiv"]:has(a[href^="/i/connect_people"])',
      ],
      js: {
        textMatchers: [
          { text: 'Who to follow', exact: true, action: 'hideCell', path: /^\/home\/?$/ },
        ],
        selectors: [
          // Account cards inside the home timeline. Follower lists elsewhere stay.
          { selector: 'div[data-testid="cellInnerDiv"]:has([data-testid="UserCell"])', action: 'hide', path: /^\/home\/?$/ },
        ],
      },
    },
    {
      id: 'xTrends',
      label: 'Trends',
      description: 'Hide "What\'s happening" and the Explore feed. Search still works',
      defaultEnabled: true,
      blockedMessage: 'Trends are blocked',
      css: [
        '[data-testid="sidebarColumn"] section:has([data-testid="trend"])',
        '[aria-label="Timeline: Trending now"]',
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
      label: 'Grok & Premium',
      description: 'Hide Grok buttons and Premium upsells',
      defaultEnabled: true,
      css: [
        'a[href="/i/grok"]',
        'a[href^="/i/premium"]',
        'a[href^="/i/verified"]',
        'button[aria-label="Grok actions"]',
        'aside[aria-label="Subscribe to Premium"]',
        '[data-testid="sidebarColumn"] div:has(> div > aside[aria-label="Subscribe to Premium"])',
      ],
    },
    {
      id: 'xCounts',
      label: 'Engagement Counts',
      description: 'Hide reply, repost, like, view and follower counts',
      defaultEnabled: true,
      css: [
        '[role="group"] [data-testid="app-text-transition-container"]',
        '[role="group"] a[href$="/analytics"]',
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
      label: 'Notification Badges',
      description: 'Hide unread counts and the count in the tab title',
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
      label: 'Autoplay',
      description: 'Stop videos from playing until you tap them',
      defaultEnabled: true,
      features: ['pauseAutoplay'],
    },
    {
      id: 'xDailyLimit',
      label: 'Daily Time Limit',
      description: 'Show a stop screen once your daily time is up. Messages stay open',
      defaultEnabled: true,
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
      label: 'One at a Time',
      description: 'Show one post per screen on your home timeline, with Skip and Save buttons',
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
        // once a post is saved is a guess until someone checks it.
        save: 'button[aria-label="Bookmark"]:not([aria-pressed="true"]), [data-testid="bookmark"]',
        saved: 'button[aria-label="Remove bookmark"], button[aria-label="Bookmarked"], ' +
          'button[aria-label="Bookmark"][aria-pressed="true"], [data-testid="removeBookmark"]',
      },
    },
    ],
  });
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof self !== 'undefined' ? self
  : typeof window !== 'undefined' ? window
  : undefined);
