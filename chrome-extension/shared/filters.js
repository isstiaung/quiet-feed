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
 *   site             Which entry in SITES the filter belongs to.
 *
 * Rules in js.selectors and js.textMatchers may also take `path`, a RegExp
 * the page's pathname must match for the rule to act.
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

  // Sites the engine runs on. Each filter names its site.
  //   origin        where the mobile app loads the site from
  //   hosts         hostnames the site is served from
  //   homePath      where "home" is, used when leaving a blocked page
  //   messagesPath  where the time-limit screen's "Open messages" goes
  //   limitExempt   paths that never count toward the daily limit
  const SITES = [
    {
      id: 'instagram',
      label: 'Instagram',
      origin: 'https://www.instagram.com',
      hosts: /(^|\.)instagram\.com$/i,
      homePath: '/',
      messagesPath: '/direct/inbox/',
      limitExempt: /^\/(direct|accounts)\//,
    },
    {
      id: 'x',
      label: 'X',
      origin: 'https://x.com',
      hosts: /(^|\.)(x|twitter)\.com$/i,
      homePath: '/home',
      messagesPath: '/messages',
      limitExempt: /^\/(messages|settings|login|logout|i\/flow|i\/chat)(\/|$)/,
    },
  ];

  function siteForHost(hostname) {
    return SITES.find(site => site.hosts.test(hostname || '')) || null;
  }

  const FILTERS = [
    {
      id: 'reels',
      site: 'instagram',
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
      site: 'instagram',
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
      site: 'instagram',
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
      site: 'instagram',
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
      site: 'instagram',
      label: 'Following Feed',
      description: 'Open the chronological feed of accounts you follow instead of For You',
      defaultEnabled: true,
      features: ['followingFeed'],
    },
    {
      id: 'stories',
      site: 'instagram',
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
      site: 'instagram',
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
      site: 'instagram',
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
      site: 'instagram',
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
      site: 'instagram',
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
      site: 'instagram',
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
      site: 'instagram',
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
      site: 'instagram',
      label: 'Autoplay',
      description: 'Stop videos from playing until you tap them',
      defaultEnabled: true,
      features: ['pauseAutoplay'],
    },
    {
      id: 'dailyLimit',
      site: 'instagram',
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

    // ── X (Twitter) ──
    // X marks its interface with data-testid attributes, which change far
    // less often than Instagram's markup. Timeline items are
    // div[data-testid="cellInnerDiv"] cells; tweets are article elements.
    {
      id: 'xFollowingTab',
      site: 'x',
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
      site: 'x',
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
      site: 'x',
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
      site: 'x',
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
      site: 'x',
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
      site: 'x',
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
      site: 'x',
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
      site: 'x',
      label: 'Autoplay',
      description: 'Stop videos from playing until you tap them',
      defaultEnabled: true,
      features: ['pauseAutoplay'],
    },
    {
      id: 'xDailyLimit',
      site: 'x',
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
  ];

  // How stored choices become the active state. The engine, the popup, the
  // background worker and the mobile app all call these, so they always agree.

  function resolveEnabled(stored, list) {
    const filters = list || FILTERS;
    const saved = stored && typeof stored === 'object' ? stored : {};
    // Someone who switched every filter for a site off keeps that site's
    // filters added later off too. Only a saved map covering most of the
    // site's filters counts, so a partial update such as { ads: false } still
    // means "defaults for the rest". Each site is judged on its own.
    const allOffBySite = {};
    for (const siteId of new Set(filters.map(f => f.site || 'instagram'))) {
      const own = filters.filter(f => (f.site || 'instagram') === siteId);
      const values = own.map(f => saved[f.id]).filter(v => typeof v === 'boolean');
      allOffBySite[siteId] = values.length >= Math.ceil(own.length / 2) && values.every(v => v === false);
    }
    const map = {};
    for (const filter of filters) {
      const value = saved[filter.id];
      const allOff = allOffBySite[filter.site || 'instagram'];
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
    module.exports = { FILTERS, SITES, siteForHost, resolveEnabled, resolveSettings };
  }
  if (root) {
    root.__INSTA_FILTERS = FILTERS;
    root.__INSTA_FILTER_STATE = { resolveEnabled, resolveSettings, siteForHost, SITES };
  }
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof self !== 'undefined' ? self
  : typeof window !== 'undefined' ? window
  : undefined);
