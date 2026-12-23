/**
 * X: actions its rules use that the shared engine doesn't have.
 *
 * An action gets the matched element, the rule, and a few engine helpers:
 *   api.hide(el)             hide an element and mark which filter did it
 *   api.nthParent(el, n)     the nth ancestor
 *   api.parentContainer(el)  the nearest block that holds the element
 */
(function (root) {
  'use strict';

  // An X timeline item, or the post itself outside a timeline.
  function cellOf(el) {
    return el.closest('[data-testid="cellInnerDiv"]') || el.closest('main ul > li') || el.closest('article');
  }

  // What someone wrote: the older layout names it, and both layouts give it
  // the language it is in.
  const WRITTEN = '[data-testid="tweetText"], [id$="-text"], article [lang]';

  // Somebody's name. The older layout names the block; in both layouts a
  // name is a link to the account. Anyone can call themselves "Ad".
  const NAME = '[data-testid="User-Name"], [data-testid="UserName"], [id$="-author"], a[href], [role="link"]';

  // True for X's own label on a post, false for the same word as somebody's
  // text or name, or anywhere in a post that another post quotes (nothing
  // in a quote is a link, so a name there looks like a label). Not yet
  // confirmed on the live site.
  function isLabel(el) {
    if (el.closest(WRITTEN) || el.closest(NAME)) return false;
    const post = el.closest('article');
    return !(post && post.parentElement && post.parentElement.closest('article'));
  }

  root.__QUIET_FEED.defineHooks('x', {
    actions: {
      hideCell(el, rule, api) {
        api.hide(cellOf(el));
      },
      // The label "Ad" or "Promoted", or the heading "Who to follow". A post
      // can say just that, and so can a name, so only X's own label counts.
      hideLabelCell(el, rule, api) {
        if (isLabel(el)) api.hide(cellOf(el));
      },
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof self !== 'undefined' ? self
  : typeof window !== 'undefined' ? window
  : undefined);
