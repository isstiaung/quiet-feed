/**
 * What each list hides on each sample page: the ids of everything that ends
 * up taking no space, in full. A list that hides one thing more or one thing
 * less than this fails, in the reference engine and in Brave alike.
 *
 * After changing a rule or a sample page, `node tests/print-reference.js`
 * prints the new table. Read every line of the difference before pasting it:
 * this file is the statement of what the lists are meant to do.
 */
'use strict';

const EXPECTED = {
  'instagram-explore-link.txt': {
    'instagram feed': ['nav-explore'],
    'instagram profile': ['nav-explore'],
    'instagram messages': ['nav-explore'],
    'instagram reel page': ['nav-explore'],
  },
  'instagram-notes.txt': {
    'instagram feed': [],
    'instagram profile': [],
    'instagram messages': ['note-friend', 'note-mine', 'notes-row'],
    'instagram reel page': [],
  },
  'instagram-reels.txt': {
    'instagram feed': ['nav-reels', 'post-reel'],
    'instagram profile': ['grid-reel', 'nav-reels', 'profile-reels-tab'],
    'instagram messages': ['nav-reels'],
    'instagram reel page': ['nav-reels', 'reel-article', 'reel-self'],
  },
  'instagram-shopping.txt': {
    'instagram feed': ['nav-shop'],
    'instagram profile': ['nav-shop'],
    'instagram messages': ['nav-shop'],
    'instagram reel page': ['nav-shop'],
  },
  'instagram-stories.txt': {
    'instagram feed': ['ring', 'stories', 'stories-list'],
    'instagram profile': ['profile-ring'],
    'instagram messages': [],
    'instagram reel page': [],
  },
  'instagram-suggested.txt': {
    'instagram feed': ['carousel', 'post-suggested', 'side-sugg', 'side-sugg-head'],
    'instagram profile': [],
    'instagram messages': ['dm-says-suggestions'],
    'instagram reel page': [],
  },
  'x-trends.txt': {
    'x home': ['x-trends-section'],
    'x home, list layout': ['as-news', 'as-trends', 'x-trends-section'],
    'x explore': ['cell-explore-post', 'cell-explore-trend', 'x-trends-section'],
    'x profile': ['x-trends-section'],
    'x followers': ['x-trends-section'],
  },
  'x-who-to-follow.txt': {
    'x home': ['cell-wtf-heading', 'cell-wtf-more', 'cell-wtf-user', 'x-wtf-aside'],
    'x home, list layout': ['as-wtf', 'li-wtf-more', 'x-wtf-aside'],
    'x explore': ['x-wtf-aside'],
    'x profile': ['x-wtf-aside'],
    'x followers': ['x-wtf-aside'],
  },
};

/**
 * Wrong hides we know about and have found no safe rule to avoid: someone's
 * own words that are exactly the words of a label. They are in EXPECTED
 * above, and the README owns up to them. If a rule gets better, take the id
 * out of both.
 */
const KNOWN_WRONG = {
  // A chat message that says only "Suggestions for you".
  instagram: ['dm-says-suggestions'],
  x: [],
};

/**
 * Things no list may ever hide, whatever else changes: ads and paid offers
 * that stand on their own (no rule is aimed at them), the rest of people's
 * words and messages, and the parts of the page people need.
 */
const NEVER = {
  instagram: [
    'post-normal', 'post-sponsored', 'post-caption-sponsored', 'post-spanish-ad', 'post-short-ad',
    'post-after-suggested', 'post-comment-ad', 'post-before-cutoff', 'threads-promo', 'threads-link',
    'post-sponsored-head', 'post-names-reel', 'comment-list', 'comment-1', 'comment-2', 'chat-header', 'dm-shared',
    'hashtag', 'tag-reel', 'nav-home', 'nav-dm', 'nav-notif', 'main',
    'threads', 'dm-reel-btn', 'dm-reel-link', 'dm-reel-preview', 'dm-chat', 'dm-says-suggested',
    'dm-says-posts', 'dm-says-note', 'dm-says-count', 'dm-after', 'search-input',
    'profile-header', 'profile-posts-tab', 'grid-post',
    // Unread dots and numbers: no list hides these
    'dm-badge', 'notif-dot', 'bloks-badge',
    // Like, view and comment counts: the same
    'likes', 'views', 'comments', 'comment-says-count',
  ],
  x: [
    'cell-normal', 'cell-normal-2', 'cell-ad-tracked', 'cell-ad-label', 'x-premium', 'x-premium-aside',
    'li-1', 'li-2', 'li-3', 'li-ad', 'as-premium', 'as-footer', 'x-tabs', 'x-tab-foryou', 'x-tab-following',
    'x-nav-explore', 'x-nav-notif', 'x-nav-dm', 'x-search', 'x-profile', 'cell-follower', 'x-bookmark',
    'x-list-bookmark', 'x-compose', 'primary', 'cell-ad-tracked-inner', 'cell-ad-tracked-post', 'cell-ad-label-post',
    'li-ad-post', 'x-list-share', 'x-list-share-icon',
    'x-notif-badge',
    // Grok, and like and view counts: no list hides these
    'x-grok', 'x-dock-grok', 'x-dock-grok-panel', 'x-list-explain',
    // Accounts X suggests inside the timeline in its list layout: no rule is aimed at them
    'li-wtf',
  ],
};

module.exports = { EXPECTED, NEVER, KNOWN_WRONG };
