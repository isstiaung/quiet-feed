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

  root.__QUIET_FEED.defineHooks('x', {
    actions: {
      hideCell(el, rule, api) {
        api.hide(cellOf(el));
      },
      // The label "Ad" or "Promoted". A post can say just that one word, so
      // the label counts only outside what the person wrote.
      hideAdCell(el, rule, api) {
        if (!el.closest(WRITTEN)) api.hide(cellOf(el));
      },
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof self !== 'undefined' ? self
  : typeof window !== 'undefined' ? window
  : undefined);
