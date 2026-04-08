/**
 * Instagram distraction filter definitions.
 * Each filter has CSS selectors and/or JS-based rules for hiding elements.
 *
 * Instagram uses generated class names, so we rely on:
 * - href attributes for navigation items
 * - aria-label attributes
 * - Text content matching (for "Sponsored", "Suggested for you", etc.)
 * - Structural/role selectors
 */

const FILTERS = [
  {
    id: 'reels',
    label: 'Reels',
    description: 'Hide Reels tab and reels in feed',
    defaultEnabled: true,
    css: [
      // Reels nav tab
      'a[href="/reels/"]',
      'a[href="/reels/"] > *',
      // Reels in feed — video containers with reel indicators
    ],
    js: {
      textMatchers: [
        { text: 'Reels', context: 'nav', action: 'hideParent', levels: 2 },
      ],
      selectors: [
        // Reel clips in feed — they use role="presentation" with video
        { selector: 'a[href*="/reel/"]', action: 'hideClosestArticle' },
      ],
    },
  },
  {
    id: 'ads',
    label: 'Ads',
    description: 'Hide sponsored posts',
    defaultEnabled: true,
    css: [],
    js: {
      textMatchers: [
        { text: 'Sponsored', context: 'post', action: 'hideClosestArticle' },
      ],
      selectors: [],
    },
  },
  {
    id: 'explore',
    label: 'Explore',
    description: 'Hide Explore/Search page',
    defaultEnabled: true,
    css: [
      'a[href="/explore/"]',
      'a[href*="/explore/"] > *',
    ],
    js: {
      textMatchers: [],
      selectors: [
        // Blank out explore page content when navigated to
        { selector: 'main', action: 'hideIfUrlMatches', urlPattern: '/explore' },
      ],
    },
  },
  {
    id: 'suggestedPosts',
    label: 'Suggested Posts',
    description: 'Hide "Suggested for you" posts after feed',
    defaultEnabled: true,
    css: [],
    js: {
      textMatchers: [
        { text: 'Suggested for you', context: 'feed', action: 'hideFromHereDown' },
        { text: 'Suggested posts', context: 'feed', action: 'hideFromHereDown' },
      ],
      selectors: [],
    },
  },
  {
    id: 'stories',
    label: 'Stories',
    description: 'Hide stories tray at top of feed',
    defaultEnabled: true,
    css: [
      // Stories tray container — uses role="menu" or list with story items
      'div[role="menu"]:has(canvas)',
    ],
    js: {
      textMatchers: [],
      selectors: [
        // Stories tray — usually a horizontal scrollable list at top of feed
        { selector: 'div[role="list"]:has(canvas)', action: 'hide' },
        { selector: 'ul:has(li canvas[width])', action: 'hide' },
        // Story viewer overlay
        { selector: 'section:has(div[role="presentation"] video)', action: 'hideIfStoryViewer' },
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
      'a[href*="/shop/"] > *',
    ],
    js: {
      textMatchers: [
        { text: 'Shop', context: 'nav', action: 'hideParent', levels: 2 },
      ],
      selectors: [],
    },
  },
  {
    id: 'likeCounts',
    label: 'Like Counts',
    description: 'Hide like and follower counts',
    defaultEnabled: true,
    css: [],
    js: {
      textMatchers: [
        { text: /^\d[\d,.]* likes?$/, context: 'post', action: 'hide' },
        { text: /^\d[\d,.]* others?$/, context: 'post', action: 'hide' },
        { text: 'others like this', context: 'post', action: 'hide' },
      ],
      selectors: [
        // Like count section under posts
        { selector: 'a[href*="/liked_by/"]', action: 'hideParent', levels: 1 },
        // Follower/following counts on profiles
        { selector: 'a[href*="/followers/"] span', action: 'hideCountText' },
        { selector: 'a[href*="/following/"] span', action: 'hideCountText' },
      ],
    },
  },
  {
    id: 'suggestedAccounts',
    label: 'Suggested Accounts',
    description: 'Hide "Follow" suggestion cards in feed',
    defaultEnabled: true,
    css: [],
    js: {
      textMatchers: [
        { text: 'Suggestions for you', context: 'feed', action: 'hideParentContainer' },
        { text: 'Suggested for you', context: 'sidebar', action: 'hideParentContainer' },
      ],
      selectors: [],
    },
  },
  {
    id: 'threadsPromos',
    label: 'Threads Promos',
    description: 'Hide Threads cross-app promotions',
    defaultEnabled: true,
    css: [
      'a[href*="threads.net"]',
    ],
    js: {
      textMatchers: [
        { text: 'Get the Threads app', context: 'promo', action: 'hideParentContainer' },
        { text: 'Join Threads', context: 'promo', action: 'hideParentContainer' },
      ],
      selectors: [],
    },
  },
  {
    id: 'notificationBadges',
    label: 'Notification Badges',
    description: 'Hide red notification dots and unread counts',
    defaultEnabled: true,
    css: [
      // Common badge patterns — small red circles
      'div[aria-label="Notifications"] circle[fill="var(--badge-color)"]',
      'div[aria-label="Notifications"] div[style*="background-color: rgb(255, 48, 64)"]',
      // Generic small red dot badges
      'span[data-bloks-name*="badge"]',
    ],
    js: {
      textMatchers: [],
      selectors: [
        // Red dot indicators near nav icons
        {
          selector: 'nav div[style*="background"][style*="border-radius: 50%"]',
          action: 'hideIfBadge',
        },
      ],
    },
  },
];

// Export for both module and non-module contexts
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { FILTERS };
} else if (typeof window !== 'undefined') {
  window.__INSTA_FILTERS = FILTERS;
}
