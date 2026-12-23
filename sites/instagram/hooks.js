/**
 * Instagram: actions its rules use that the shared engine doesn't have.
 *
 * An action gets the matched element, the rule, and a few engine helpers:
 *   api.hide(el)             hide an element and mark which filter did it
 *   api.nthParent(el, n)     the nth ancestor
 *   api.parentContainer(el)  the nearest block that holds the element
 *   api.isPageRoot(el)       true for <body>, <main>, <nav> and the like,
 *                            which must never be hidden
 */
(function (root) {
  'use strict';

  // The block around a "Suggested for you" heading: the first ancestor that
  // holds several Follow buttons, never one that holds posts or a profile.
  const FOLLOW_RE = /Follow(?!ing|ers?|ed)/g;
  function suggestionBlock(el, api) {
    let node = el.parentElement;
    for (let i = 0; i < 12 && node; i++) {
      if (api.isPageRoot(node) || node.querySelector('article, header, nav')) break;
      const follows = (node.textContent.match(FOLLOW_RE) || []).length;
      if (follows >= 2) return node;
      node = node.parentElement;
    }
    return api.parentContainer(el);
  }

  // The horizontal row of Notes bubbles above the chat list. Never returns
  // anything taller than a bubble row, so the inbox itself can't vanish.
  function notesRow(el, api) {
    let item = null;
    let node = el.parentElement;
    for (let i = 0; i < 10 && node && !api.isPageRoot(node); i++) {
      if (node.querySelector('a[href^="/direct/t/"]')) break;
      if (node.getBoundingClientRect().height > 220) break;
      if (!item && node.querySelector('img')) item = node;
      if (isHorizontalRow(node)) return node;
      node = node.parentElement;
    }
    return item;
  }

  function isHorizontalRow(node) {
    const kids = Array.prototype.filter.call(node.children, k => k.querySelector('img'));
    if (kids.length < 2) return false;
    const first = kids[0].getBoundingClientRect();
    const second = kids[1].getBoundingClientRect();
    if (second.left <= first.left) return false;
    return kids.every(k => Math.abs(k.getBoundingClientRect().top - first.top) < 4);
  }

  // The row of buttons under a post's picture. Instagram's own labels
  // ("Sponsored", "Suggested for you") sit above it, by the author's name;
  // what people wrote, the caption and the comments, sits below it. So a
  // label found below that row is somebody's words, and the post stays.
  // Where no such row is found (another language, a changed page), a label
  // counts wherever it is, as it always did. Not yet confirmed on the live
  // site.
  const BUTTON_ROW = 'svg[aria-label="Like"], svg[aria-label="Unlike"], svg[aria-label="Comment"]';
  function isWritten(el, post) {
    const row = post.querySelector(BUTTON_ROW);
    // 4 = Node.DOCUMENT_POSITION_FOLLOWING
    return !!row && !!(row.compareDocumentPosition(el) & 4);
  }

  root.__QUIET_FEED.defineHooks('instagram', {
    actions: {
      // A post that Instagram itself labelled.
      hideLabelledPost(el, rule, api) {
        const post = el.closest('article');
        if (post && !isWritten(el, post)) api.hide(post);
      },
      hideSuggestionBlock(el, rule, api) {
        api.hide(suggestionBlock(el, api));
      },
      hideNotesRow(el, rule, api) {
        api.hide(notesRow(el, api));
      },
      // The short label "Ad" under an advertiser's name (the phone layout).
      // A comment or caption could be the same two letters, so the post is
      // hidden only if it also has no page of its own: an ad links to the
      // advertiser, never to /p/ or /reel/ (seen in the app, December 2026).
      hideAdPost(el, rule, api) {
        const post = el.closest('article');
        const own = 'a[href*="/p/"]:not([href*="/explore/"]), a[href*="/reel/"]:not([href*="/explore/"])';
        if (post && !isWritten(el, post) && !post.querySelector(own)) api.hide(post);
      },
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof self !== 'undefined' ? self
  : typeof window !== 'undefined' ? window
  : undefined);
