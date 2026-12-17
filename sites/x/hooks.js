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

  root.__QUIET_FEED.defineHooks('x', {
    actions: {
      // An X timeline item, or the post itself outside a timeline.
      hideCell(el, rule, api) {
        api.hide(el.closest('[data-testid="cellInnerDiv"]') || el.closest('main ul > li') || el.closest('article'));
      },
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof self !== 'undefined' ? self
  : typeof window !== 'undefined' ? window
  : undefined);
