/**
 * Instagram distraction filter definitions.
 *
 * SOURCE OF TRUTH. After editing, run `node scripts/sync-shared.js` to copy
 * this file into the Chrome extension and regenerate the mobile bundle.
 *
 * Instagram uses generated class names, so rules rely on:
 * - href attributes and URL paths
 * - aria-label attributes
 * - exact text matches ("Sponsored", "Suggested for you", ...)
 * - structural selectors
 *
 * Fields on each filter:
 *   css              Selectors hidden with display:none. A string, or
 *                    { selector, media } to apply only under a media query.
 *   js.textMatchers  { text, exact?, context?, action, ... } tested against
 *                    short text nodes. text is a string, array or RegExp.
 *   js.selectors     { selector, action, repeat? }. repeat rules re-run
 *                    every second instead of once per element.
 *   block            { path: RegExp, narrowRedirect? } URL paths this filter
 *                    refuses to show. narrowRedirect is used on phone layouts.
 *   blockedMessage   Toast shown when a blocked page or link is stopped.
 *   features         Named behaviours implemented in injector.js.
 *   setting          One numeric option shown under the toggle.
 */

(function (root) {
  'use strict';

  // Instagram's "Sponsored" label in its most used languages. Matched exactly
  // against a whole text node inside a post, so captions never trigger it.
  const SPONSORED = [
    'Sponsored', 'Publicidad', 'Patrocinado', 'Sponsorisé', 'Gesponsert',
    'Sponsorizzato', 'Gesponsord', 'Sponsorlu', 'Sponsorowane', 'Bersponsor',
    'Реклама', 'प्रायोजित',
  ];

  // Nav items that carry red dots or unread counts.
  const BADGE_HOSTS = [
    'a[href="/direct/inbox/"]',
    'a[href="/accounts/activity/"]',
    'a[href="/notifications/"]',
    'svg[aria-label="Notifications"]',
    'svg[aria-label="Messenger"]',
    'svg[aria-label="Messages"]',
    'svg[aria-label="Direct"]',
    'svg[aria-label="Activity Feed"]',
  ].join(', ');

  const FILTERS = [
    {
      id: 'reels',
      label: 'Reels',
      description: 'Block Reels pages and hide reels in the feed and on profiles',
      defaultEnabled: true,
      blockedMessage: 'Reels are blocked',
      css: [
        // Reels nav tab and the Reels tab on profiles (/username/reels/)
        'a[href$="/reels/"]',
      ],
      js: {
        textMatchers: [
          { text: 'Reels', context: 'nav', action: 'hideParent', levels: 2 },
        ],
        selectors: [
          // The post in a feed, or the tile in a profile grid. Reels shared in
          // DMs stay visible so the chat makes sense; opening one is blocked.
          { selector: 'a[href*="/reel/"]', action: 'hideReel', context: 'notDirect' },
        ],
      },
      block: [
        { path: /^\/reels?(\/|$)/ },
        { path: /^\/[^/]+\/reels\/?$/ },
      ],
    },
    {
      id: 'ads',
      label: 'Ads',
      description: 'Hide sponsored posts',
      defaultEnabled: true,
      js: {
        textMatchers: [
          { text: SPONSORED, exact: true, context: 'article', action: 'hideClosestArticle' },
        ],
      },
    },
    {
      id: 'explore',
      label: 'Explore',
      description: 'Block the Explore grid, hashtag pages and keyword results. Account search still works',
      defaultEnabled: true,
      blockedMessage: 'Explore is blocked',
      css: [
        // Desktop sidebar link. On phone layouts the same link is the search
        // button, so it stays and the Explore page redirects to search instead.
        { selector: 'a[href="/explore/"]', media: '(min-width: 768px)' },
      ],
      block: [
        { path: /^\/explore\/?$/, narrowRedirect: '/explore/search/' },
        // Hashtags, locations and keyword result grids. The account search
        // page itself, /explore/search/, stays open.
        { path: /^\/explore\/(?!search\/?$)./ },
      ],
    },
    {
      id: 'suggestedPosts',
      label: 'Suggested Posts',
      description: 'Hide "Suggested for you" posts mixed into your feed',
      defaultEnabled: true,
      js: {
        textMatchers: [
          // A suggested post mixed in with posts from people you follow.
          { text: 'Suggested for you', exact: true, context: 'article', action: 'hideClosestArticle' },
          // The endless "Suggested posts" section after you are caught up.
          { text: ['Suggested posts', 'Suggested Posts'], exact: true, context: 'notArticle', action: 'cutoffFeed' },
        ],
      },
    },
    {
      id: 'followingFeed',
      label: 'Following Feed',
      description: 'Open the chronological feed of accounts you follow instead of For You',
      defaultEnabled: true,
      features: ['followingFeed'],
    },
    {
      id: 'stories',
      label: 'Stories',
      description: 'Hide the stories tray and story rings, and block the story viewer',
      defaultEnabled: true,
      blockedMessage: 'Stories are blocked',
      css: [
        'div[role="menu"]:has(canvas)',
      ],
      js: {
        selectors: [
          // Stories tray: a horizontal list of avatars drawn on canvas
          { selector: 'div[role="list"]:has(canvas)', action: 'hide' },
          { selector: 'ul:has(li canvas[width])', action: 'hide' },
          // Story ring around avatars on posts and profiles
          { selector: 'main header canvas', action: 'hide' },
        ],
      },
      block: [
        { path: /^\/stories\// },
      ],
    },
    {
      id: 'notes',
      label: 'Notes',
      description: 'Hide the Notes bubbles at the top of your messages',
      defaultEnabled: true,
      js: {
        textMatchers: [
          { text: ['Your note', 'Share a note', 'Note...'], exact: true, context: 'direct', action: 'hideNotesRow' },
        ],
      },
    },
    {
      id: 'shopping',
      label: 'Shopping',
      description: 'Hide Shopping tab and shop sections',
      defaultEnabled: true,
      css: [
        'a[href="/shop/"]',
      ],
      js: {
        textMatchers: [
          { text: 'Shop', context: 'nav', action: 'hideParent', levels: 2 },
        ],
      },
    },
    {
      id: 'likeCounts',
      label: 'Like Counts',
      description: 'Hide like, follower, view and comment counts',
      defaultEnabled: true,
      js: {
        textMatchers: [
          { text: /^\d[\d,.]*\s?[KMB]?\s+likes?$/i, context: 'post', action: 'hide' },
          { text: /^\d[\d,.]*\s?[KMB]?\s+others?$/i, context: 'post', action: 'hide' },
          { text: /^\d[\d,.]*\s?[KMB]?\s+(views|plays)$/i, context: 'post', action: 'hide' },
          { text: 'others like this', context: 'post', action: 'hide' },
          {
            text: /^View all \d[\d,.]*\s?[KMB]? comments$/i,
            context: 'post',
            action: 'replaceText',
            replacement: 'View all comments',
          },
        ],
        selectors: [
          // Like count section under posts
          { selector: 'a[href*="/liked_by/"]', action: 'hideParent', levels: 1 },
          // Follower/following counts on profiles, including "12.5K" style
          { selector: 'a[href*="/followers/"] span', action: 'hideCountText' },
          { selector: 'a[href*="/following/"] span', action: 'hideCountText' },
        ],
      },
    },
    {
      id: 'suggestedAccounts',
      label: 'Suggested Accounts',
      description: 'Hide "Follow" suggestion cards in the feed and sidebar',
      defaultEnabled: true,
      js: {
        textMatchers: [
          {
            text: ['Suggestions for you', 'Suggested for you'],
            exact: true,
            context: 'notArticle',
            action: 'hideSuggestionBlock',
          },
        ],
      },
    },
    {
      id: 'threadsPromos',
      label: 'App Promos',
      description: 'Hide Threads promotions and "open the app" banners',
      defaultEnabled: true,
      css: [
        'a[href*="threads.net"]',
        'a[href*="threads.com"]',
      ],
      js: {
        textMatchers: [
          { text: ['Get the Threads app', 'Join Threads'], context: 'promo', action: 'hideParentContainer' },
          { text: ['Open app', 'Open the app', 'Use the app', 'Get the app'], exact: true, context: 'promo', action: 'hideParentContainer' },
        ],
      },
    },
    {
      id: 'notificationBadges',
      label: 'Notification Badges',
      description: 'Hide red dots, unread counts and the count in the tab title',
      defaultEnabled: true,
      css: [
        'span[data-bloks-name*="badge"]',
      ],
      js: {
        selectors: [
          { selector: BADGE_HOSTS, action: 'hideBadgesNear', repeat: true },
        ],
      },
      features: ['stripTitleCount'],
    },
    {
      id: 'autoplay',
      label: 'Autoplay',
      description: 'Stop videos from playing until you tap them',
      defaultEnabled: true,
      features: ['pauseAutoplay'],
    },
    {
      id: 'dailyLimit',
      label: 'Daily Time Limit',
      description: 'Show a stop screen once your daily time is up. Messages stay open',
      defaultEnabled: true,
      features: ['dailyLimit'],
      setting: {
        key: 'dailyLimitMinutes',
        label: 'Minutes per day',
        choices: [10, 15, 20, 30, 45, 60, 90],
        default: 30,
      },
    },
  ];

  // How stored choices become the active state. The engine, the popup, the
  // background worker and the mobile app all call these, so they always agree.

  function resolveEnabled(stored, list) {
    const filters = list || FILTERS;
    const saved = stored && typeof stored === 'object' ? stored : {};
    const values = filters.map(f => saved[f.id]).filter(v => typeof v === 'boolean');
    // Someone who switched every filter off keeps filters added later off too.
    // Only a saved map covering most filters counts, so a partial update such
    // as { ads: false } still means "defaults for the rest".
    const allOff = values.length >= Math.ceil(filters.length / 2) && values.every(v => v === false);
    const map = {};
    for (const filter of filters) {
      const value = saved[filter.id];
      map[filter.id] = typeof value === 'boolean' ? value : (allOff ? false : !!filter.defaultEnabled);
    }
    return map;
  }

  function resolveSettings(stored, list) {
    const filters = list || FILTERS;
    const saved = stored && typeof stored === 'object' ? stored : {};
    const map = {};
    for (const filter of filters) {
      if (!filter.setting) continue;
      const value = Number(saved[filter.setting.key]);
      map[filter.setting.key] = Number.isFinite(value) && value > 0 ? value : filter.setting.default;
    }
    return map;
  }

  // Export for Node (sync script), Metro (mobile app), extension pages,
  // service workers and WebViews.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FILTERS, resolveEnabled, resolveSettings };
  }
  if (root) {
    root.__INSTA_FILTERS = FILTERS;
    root.__INSTA_FILTER_STATE = { resolveEnabled, resolveSettings };
  }
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof self !== 'undefined' ? self
  : typeof window !== 'undefined' ? window
  : undefined);
