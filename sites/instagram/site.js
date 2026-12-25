/**
 * Instagram: what Quiet Feed hides and blocks there.
 *
 * Instagram uses generated class names, so rules rely on:
 * - href attributes and URL paths
 * - aria-label attributes
 * - exact text matches ("Sponsored", "Suggested for you", ...)
 * - structural selectors
 *
 * The fields are described at the top of shared/registry.js.
 * After editing, run `npm run sync`.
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

  // Everywhere but messages.
  const NOT_MESSAGES = /^\/(?!direct(\/|$))/;

  // A link to a post or a reel. A hashtag or a place can be called "reel" or
  // "p", and its address (/explore/tags/reel/) has the same piece in it;
  // anyone can put one in a caption, so those don't count.
  const NOT_A_TAG = ':not([href*="/explore/"])';
  const REEL_LINK = 'a[href*="/reel/"]' + NOT_A_TAG;
  const POST_LINK = 'a[href*="/p/"]' + NOT_A_TAG;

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

  root.__QUIET_FEED.defineSite({
    id: 'instagram',
    order: 1,
    label: 'Instagram',
    origin: 'https://www.instagram.com',
    // The site itself only. help., about. and business.instagram.com are
    // other sites that share the name; the feed's rules, addresses and time
    // limit don't belong there.
    hosts: /^(www\.)?instagram\.com$/i,
    matches: ['*://instagram.com/*', '*://www.instagram.com/*'],
    homePath: '/',
    messagesPath: '/direct/inbox/',
    limitExempt: /^\/(direct|accounts)\//,
    // A post, a reel or a video, under any of its addresses. Not the pages
    // that list reels by the sound they use.
    linkItems: [/^\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/(?!audio\/)([A-Za-z0-9_-]+)/],
    // Added by the Share button: which account shared the link.
    linkDrop: /^(igsh|igshid|fbclid|utm_\w+)$/i,
    // The chronological feed of accounts you follow, used while the
    // Following Feed filter is on.
    preferredFeed: {
      feature: 'followingFeed',
      path: '/',
      url: '/?variant=following',
      chosen: /[?&]variant=/,
      active: /[?&]variant=following(&|$)/,
    },
    filters: [
    {
      id: 'reels',
      kind: 'reel',
      label: 'Hide Reels',
      description: 'Reels pages, and reels in the feed and on profiles',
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
          // Not on a reel's own page, which is only ever shown when the app
          // opened it from a link someone sent (see linkItems).
          { selector: REEL_LINK, action: 'hideReel', context: 'notDirect', path: /^(?!\/reels?\/)/ },
        ],
      },
      block: [
        { path: /^\/reels?(\/|$)/ },
        { path: /^\/[^/]+\/reels\/?$/ },
      ],
    },
    {
      id: 'ads',
      kind: 'ad',
      label: 'Hide Ads',
      description: 'Sponsored posts',
      defaultEnabled: true,
      js: {
        textMatchers: [
          // Someone can comment the one word "Sponsored", so the label counts
          // only where Instagram puts it (see hideLabelledPost in hooks.js).
          { text: SPONSORED, exact: true, context: 'article', action: 'hideLabelledPost' },
          // The phone layout labels an ad with just "Ad".
          { text: 'Ad', exact: true, context: 'article', action: 'hideAdPost' },
        ],
      },
    },
    {
      id: 'explore',
      label: 'Block Explore',
      description: 'The Explore grid, hashtag pages and keyword results. Account search still works',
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
      kind: 'suggested_post',
      label: 'Hide Suggested Posts',
      description: '"Suggested for you" posts mixed into your feed',
      defaultEnabled: true,
      js: {
        textMatchers: [
          // A suggested post mixed in with posts from people you follow.
          { text: 'Suggested for you', exact: true, context: 'article', action: 'hideLabelledPost' },
          // The endless "Suggested posts" section after you are caught up.
          // On the home feed only: elsewhere (a message, a comment on a
          // post's page) the same two words are somebody's own.
          { text: ['Suggested posts', 'Suggested Posts'], exact: true, context: 'notArticle', action: 'cutoffFeed', path: /^\/$/ },
        ],
      },
    },
    {
      id: 'followingFeed',
      group: 'feed',
      label: 'Open Following Feed',
      description: 'The chronological feed of accounts you follow, instead of For You',
      defaultEnabled: true,
      features: ['followingFeed'],
    },
    {
      id: 'stories',
      kind: 'story',
      label: 'Hide Stories',
      description: 'The stories tray, story rings and the story viewer',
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
      label: 'Hide Notes',
      description: 'The Notes bubbles at the top of your messages',
      defaultEnabled: true,
      js: {
        textMatchers: [
          { text: ['Your note', 'Share a note', 'Note...'], exact: true, context: 'direct', action: 'hideNotesRow' },
        ],
      },
    },
    {
      id: 'shopping',
      label: 'Hide Shopping',
      description: 'The Shopping tab and shop sections',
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
      label: 'Hide Like Counts',
      description: 'Like, follower, view and comment counts',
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
      kind: 'suggested_account',
      label: 'Hide Suggested Accounts',
      description: '"Follow" suggestion cards in the feed and sidebar',
      defaultEnabled: true,
      js: {
        textMatchers: [
          {
            text: ['Suggestions for you', 'Suggested for you'],
            exact: true,
            context: 'notArticle',
            action: 'hideSuggestionBlock',
            // Never in messages: a friend can send those very words.
            path: NOT_MESSAGES,
          },
        ],
      },
    },
    {
      id: 'threadsPromos',
      label: 'Hide App Promos',
      description: 'Threads promotions and "open the app" banners',
      defaultEnabled: true,
      // Never in messages: a friend can send a Threads link, or the words
      // "Get the app", and that is their message, not a promotion.
      js: {
        selectors: [
          { selector: 'a[href*="threads.net"], a[href*="threads.com"]', action: 'hide', path: NOT_MESSAGES },
        ],
        textMatchers: [
          { text: ['Get the Threads app', 'Join Threads'], context: 'promo', action: 'hideParentContainer', path: NOT_MESSAGES },
          { text: ['Open app', 'Open the app', 'Use the app', 'Get the app'], exact: true, context: 'promo', action: 'hideParentContainer', path: NOT_MESSAGES },
        ],
      },
    },
    {
      id: 'notificationBadges',
      label: 'Hide Notification Badges',
      description: 'Red dots, unread counts and the count in the tab title',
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
      group: 'feed',
      label: 'Stop Autoplay',
      description: 'Videos stay paused until you tap them',
      defaultEnabled: true,
      features: ['pauseAutoplay'],
    },
    {
      id: 'dailyLimit',
      group: 'time',
      label: 'Daily Time Limit',
      description: 'Show a stop screen once your daily time is up. Messages stay open',
      // Off to start: someone who installs a filter has not asked for a timer.
      defaultEnabled: false,
      features: ['dailyLimit'],
      setting: {
        key: 'dailyLimitMinutes',
        label: 'Minutes per day',
        choices: [10, 15, 20, 30, 45, 60, 90],
        default: 30,
      },
    },
    {
      id: 'pagedFeed',
      group: 'feed',
      label: 'One at a Time',
      description: 'Show one post per screen on your feed, with Skip, Save and Back buttons',
      defaultEnabled: false,
      // A post in the feed. Only on the home feed, not on profiles or posts.
      paged: {
        item: 'main article',
        path: /^\/$/,
        // The bookmark under a post; its label changes once the post is saved.
        save: 'svg[aria-label="Save"]',
        saved: 'svg[aria-label="Remove"]',
        // The post's own page: the link around its time, or failing that
        // any link into the post (likes, comments), trimmed to the post.
        link: [POST_LINK + ':has(time)', REEL_LINK + ':has(time)', POST_LINK, REEL_LINK],
        linkPath: /^\/(?:[^/]+\/)?(?:p|reel)\/[^/]+\/?/,
        linkId: /\/(?:p|reel)\/([^/]+)/,
      },
    },

    ],
  });
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof self !== 'undefined' ? self
  : typeof window !== 'undefined' ? window
  : undefined);
