/**
 * Instagram distraction filter injection engine.
 * Handles CSS injection and MutationObserver-based JS filtering.
 *
 * Usage:
 *   initFilters(FILTERS, enabledMap)  — start filtering
 *   updateFilters(enabledMap)         — toggle filters without reload
 *   destroyFilters()                  — remove all filters and observers
 */

(function () {
  'use strict';

  let styleEl = null;
  let observer = null;
  let currentFilters = [];
  let currentEnabled = {};
  const STYLE_ID = 'insta-no-distraction-styles';
  const PROCESSED_ATTR = 'data-ind-processed';

  // ── CSS Injection ──

  function buildCSS(filters, enabledMap) {
    const rules = [];
    for (const filter of filters) {
      if (!enabledMap[filter.id]) continue;
      for (const selector of (filter.css || [])) {
        rules.push(`${selector} { display: none !important; }`);
      }
    }
    return rules.join('\n');
  }

  function injectCSS(cssText) {
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(styleEl);
    }
    styleEl.textContent = cssText;
  }

  // ── JS-based Filtering ──

  function hideElement(el) {
    if (el) el.style.setProperty('display', 'none', 'important');
  }

  function getClosestArticle(el) {
    return el.closest('article') || el.closest('div[role="presentation"]');
  }

  function getNthParent(el, levels) {
    let current = el;
    for (let i = 0; i < levels && current; i++) {
      current = current.parentElement;
    }
    return current;
  }

  function matchesText(nodeText, matcherText) {
    if (matcherText instanceof RegExp) {
      return matcherText.test(nodeText);
    }
    return nodeText.includes(matcherText);
  }

  function processTextMatcher(matcher, root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent.trim();
      if (!text || !matchesText(text, matcher.text)) continue;

      const el = node.parentElement;
      if (!el || el.hasAttribute(PROCESSED_ATTR)) continue;
      el.setAttribute(PROCESSED_ATTR, matcher.text.toString());

      switch (matcher.action) {
        case 'hideClosestArticle':
          hideElement(getClosestArticle(el));
          break;
        case 'hideParent':
          hideElement(getNthParent(el, matcher.levels || 1));
          break;
        case 'hideParentContainer':
          // Go up until we find a meaningful container (has siblings or is a section)
          let container = el.parentElement;
          for (let i = 0; i < 10 && container; i++) {
            if (container.tagName === 'SECTION' ||
                container.tagName === 'ASIDE' ||
                container.getAttribute('role') === 'complementary' ||
                (container.parentElement && container.parentElement.children.length > 1)) {
              hideElement(container);
              break;
            }
            container = container.parentElement;
          }
          break;
        case 'hide':
          hideElement(el);
          break;
        case 'hideFromHereDown':
          // Hide this element and all following siblings
          let sibling = el.closest('div, section, article');
          if (sibling) {
            hideElement(sibling);
            let next = sibling.nextElementSibling;
            while (next) {
              hideElement(next);
              next = next.nextElementSibling;
            }
          }
          break;
      }
    }
  }

  function processSelectorRule(rule, root) {
    const elements = root.querySelectorAll(rule.selector);
    elements.forEach(el => {
      if (el.hasAttribute(PROCESSED_ATTR)) return;
      el.setAttribute(PROCESSED_ATTR, rule.selector);

      switch (rule.action) {
        case 'hide':
          hideElement(el);
          break;
        case 'hideClosestArticle':
          hideElement(getClosestArticle(el));
          break;
        case 'hideParent':
          hideElement(getNthParent(el, rule.levels || 1));
          break;
        case 'hideIfUrlMatches':
          if (window.location.pathname.startsWith(rule.urlPattern)) {
            hideElement(el);
          }
          break;
        case 'hideCountText':
          // Replace count text with empty string but keep the link
          const spans = el.querySelectorAll('span');
          spans.forEach(span => {
            if (/^[\d,.\s]+$/.test(span.textContent.trim())) {
              span.style.setProperty('visibility', 'hidden', 'important');
            }
          });
          // Also check the element itself
          if (/^[\d,.\s]+$/.test(el.textContent.trim())) {
            el.style.setProperty('visibility', 'hidden', 'important');
          }
          break;
        case 'hideIfBadge':
          // Hide small circular elements that look like notification badges
          const style = window.getComputedStyle(el);
          const width = parseInt(style.width);
          if (width && width < 24) {
            hideElement(el);
          }
          break;
        case 'hideIfStoryViewer':
          // Only hide if we're in a story viewer context
          if (window.location.pathname.includes('/stories/')) {
            hideElement(el);
          }
          break;
      }
    });
  }

  function runJSFilters(root) {
    for (const filter of currentFilters) {
      if (!currentEnabled[filter.id]) continue;
      if (!filter.js) continue;

      for (const matcher of (filter.js.textMatchers || [])) {
        processTextMatcher(matcher, root);
      }
      for (const rule of (filter.js.selectors || [])) {
        processSelectorRule(rule, root);
      }
    }
  }

  // ── MutationObserver ──

  function startObserver() {
    if (observer) observer.disconnect();

    // Run immediately on current DOM
    runJSFilters(document.body || document.documentElement);

    // Watch for new content (Instagram is an SPA, content loads dynamically)
    observer = new MutationObserver((mutations) => {
      let shouldRun = false;
      for (const mutation of mutations) {
        if (mutation.addedNodes.length > 0) {
          shouldRun = true;
          break;
        }
      }
      if (shouldRun) {
        runJSFilters(document.body);
      }
    });

    observer.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true,
    });

    // Also re-run on URL changes (SPA navigation)
    let lastUrl = location.href;
    const urlObserver = new MutationObserver(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        // Re-run filters after URL change with slight delay for content to load
        setTimeout(() => runJSFilters(document.body), 500);
      }
    });
    urlObserver.observe(document.querySelector('head > title') || document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  // ── Public API ──

  function initFilters(filters, enabledMap) {
    currentFilters = filters;
    currentEnabled = enabledMap || {};

    // Set defaults for any filters not explicitly set
    for (const filter of filters) {
      if (currentEnabled[filter.id] === undefined) {
        currentEnabled[filter.id] = filter.defaultEnabled;
      }
    }

    injectCSS(buildCSS(currentFilters, currentEnabled));

    if (document.body) {
      startObserver();
    } else {
      document.addEventListener('DOMContentLoaded', () => startObserver());
    }
  }

  function updateFilters(enabledMap) {
    currentEnabled = enabledMap;
    injectCSS(buildCSS(currentFilters, currentEnabled));

    // Clear processed markers so filters re-run
    document.querySelectorAll(`[${PROCESSED_ATTR}]`).forEach(el => {
      el.removeAttribute(PROCESSED_ATTR);
      el.style.removeProperty('display');
      el.style.removeProperty('visibility');
    });

    runJSFilters(document.body);
  }

  function destroyFilters() {
    if (observer) observer.disconnect();
    if (styleEl) styleEl.remove();
    document.querySelectorAll(`[${PROCESSED_ATTR}]`).forEach(el => {
      el.removeAttribute(PROCESSED_ATTR);
      el.style.removeProperty('display');
      el.style.removeProperty('visibility');
    });
    observer = null;
    styleEl = null;
  }

  // Export
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { initFilters, updateFilters, destroyFilters };
  } else if (typeof window !== 'undefined') {
    window.__INSTA_INJECTOR = { initFilters, updateFilters, destroyFilters };
  }
})();
