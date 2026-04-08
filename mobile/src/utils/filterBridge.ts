import { EnabledMap } from './filters';

/**
 * Builds the JavaScript string to inject into the WebView.
 * Contains the full filtering engine + filter definitions.
 */
export function buildInjectScript(enabledMap: EnabledMap): string {
  return `
(function() {
  'use strict';

  if (window.__INSTA_ND_ACTIVE) {
    if (window.__INSTA_ND_UPDATE) {
      window.__INSTA_ND_UPDATE(${JSON.stringify(enabledMap)});
    }
    return;
  }
  window.__INSTA_ND_ACTIVE = true;

  var enabledMap = ${JSON.stringify(enabledMap)};
  var STYLE_ID = 'insta-no-distraction-styles';
  var PROCESSED_ATTR = 'data-ind-processed';

  var FILTERS = [
    {
      id: 'reels',
      css: ['a[href="/reels/"]', 'a[href="/reels/"] > *'],
      jsText: [{ text: 'Reels', context: 'nav', action: 'hideParent', levels: 2 }],
      jsSelector: [{ selector: 'a[href*="/reel/"]', action: 'hideClosestArticle' }],
    },
    {
      id: 'ads',
      css: [],
      jsText: [{ text: 'Sponsored', context: 'post', action: 'hideClosestArticle' }],
      jsSelector: [],
    },
    {
      id: 'explore',
      css: ['a[href="/explore/"]', 'a[href*="/explore/"] > *'],
      jsText: [],
      jsSelector: [{ selector: 'main', action: 'hideIfUrlMatches', urlPattern: '/explore' }],
    },
    {
      id: 'suggestedPosts',
      css: [],
      jsText: [
        { text: 'Suggested for you', context: 'feed', action: 'hideFromHereDown' },
        { text: 'Suggested posts', context: 'feed', action: 'hideFromHereDown' },
      ],
      jsSelector: [],
    },
    {
      id: 'stories',
      css: ['div[role="menu"]:has(canvas)'],
      jsText: [],
      jsSelector: [
        { selector: 'div[role="list"]:has(canvas)', action: 'hide' },
        { selector: 'ul:has(li canvas[width])', action: 'hide' },
      ],
    },
    {
      id: 'shopping',
      css: ['a[href="/shop/"]', 'a[href*="/shop/"] > *'],
      jsText: [{ text: 'Shop', context: 'nav', action: 'hideParent', levels: 2 }],
      jsSelector: [],
    },
    {
      id: 'likeCounts',
      css: [],
      jsText: [{ text: 'others like this', context: 'post', action: 'hide' }],
      jsSelector: [
        { selector: 'a[href*="/liked_by/"]', action: 'hideParent', levels: 1 },
        { selector: 'a[href*="/followers/"] span', action: 'hideCountText' },
        { selector: 'a[href*="/following/"] span', action: 'hideCountText' },
      ],
    },
    {
      id: 'suggestedAccounts',
      css: [],
      jsText: [
        { text: 'Suggestions for you', context: 'feed', action: 'hideParentContainer' },
        { text: 'Suggested for you', context: 'sidebar', action: 'hideParentContainer' },
      ],
      jsSelector: [],
    },
    {
      id: 'threadsPromos',
      css: ['a[href*="threads.net"]'],
      jsText: [
        { text: 'Get the Threads app', context: 'promo', action: 'hideParentContainer' },
        { text: 'Join Threads', context: 'promo', action: 'hideParentContainer' },
      ],
      jsSelector: [],
    },
    {
      id: 'notificationBadges',
      css: ['span[data-bloks-name*="badge"]'],
      jsText: [],
      jsSelector: [
        { selector: 'nav div[style*="background"][style*="border-radius: 50%"]', action: 'hideIfBadge' },
      ],
    },
  ];

  function buildCSS() {
    var rules = [];
    for (var i = 0; i < FILTERS.length; i++) {
      var f = FILTERS[i];
      if (!enabledMap[f.id]) continue;
      for (var j = 0; j < f.css.length; j++) {
        rules.push(f.css[j] + ' { display: none !important; }');
      }
    }
    return rules.join('\\n');
  }

  function injectCSS() {
    var el = document.getElementById(STYLE_ID);
    if (!el) {
      el = document.createElement('style');
      el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = buildCSS();
  }

  function hideElement(el) {
    if (el) el.style.setProperty('display', 'none', 'important');
  }

  function getClosestArticle(el) {
    return el.closest('article') || el.closest('div[role="presentation"]');
  }

  function getNthParent(el, levels) {
    var current = el;
    for (var i = 0; i < levels && current; i++) current = current.parentElement;
    return current;
  }

  function processTextMatcher(matcher, root) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var node;
    while ((node = walker.nextNode())) {
      var text = node.textContent.trim();
      if (!text || text.indexOf(matcher.text) === -1) continue;
      var el = node.parentElement;
      if (!el || el.hasAttribute(PROCESSED_ATTR)) continue;
      el.setAttribute(PROCESSED_ATTR, '1');

      switch (matcher.action) {
        case 'hideClosestArticle': hideElement(getClosestArticle(el)); break;
        case 'hideParent': hideElement(getNthParent(el, matcher.levels || 1)); break;
        case 'hide': hideElement(el); break;
        case 'hideParentContainer':
          var container = el.parentElement;
          for (var i = 0; i < 10 && container; i++) {
            if (container.tagName === 'SECTION' || container.tagName === 'ASIDE' ||
                container.getAttribute('role') === 'complementary' ||
                (container.parentElement && container.parentElement.children.length > 1)) {
              hideElement(container); break;
            }
            container = container.parentElement;
          }
          break;
        case 'hideFromHereDown':
          var sibling = el.closest('div, section, article');
          if (sibling) {
            hideElement(sibling);
            var next = sibling.nextElementSibling;
            while (next) { hideElement(next); next = next.nextElementSibling; }
          }
          break;
      }
    }
  }

  function processSelectorRule(rule, root) {
    var elements = root.querySelectorAll(rule.selector);
    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];
      if (el.hasAttribute(PROCESSED_ATTR)) continue;
      el.setAttribute(PROCESSED_ATTR, '1');

      switch (rule.action) {
        case 'hide': hideElement(el); break;
        case 'hideClosestArticle': hideElement(getClosestArticle(el)); break;
        case 'hideParent': hideElement(getNthParent(el, rule.levels || 1)); break;
        case 'hideIfUrlMatches':
          if (window.location.pathname.indexOf(rule.urlPattern) === 0) hideElement(el);
          break;
        case 'hideCountText':
          if (/^[\\d,.\\s]+$/.test(el.textContent.trim())) {
            el.style.setProperty('visibility', 'hidden', 'important');
          }
          break;
        case 'hideIfBadge':
          var style = window.getComputedStyle(el);
          var width = parseInt(style.width);
          if (width && width < 24) hideElement(el);
          break;
      }
    }
  }

  function runFilters(root) {
    for (var i = 0; i < FILTERS.length; i++) {
      var f = FILTERS[i];
      if (!enabledMap[f.id]) continue;
      for (var j = 0; j < f.jsText.length; j++) processTextMatcher(f.jsText[j], root);
      for (var k = 0; k < f.jsSelector.length; k++) processSelectorRule(f.jsSelector[k], root);
    }
  }

  window.__INSTA_ND_UPDATE = function(newEnabledMap) {
    enabledMap = newEnabledMap;
    injectCSS();
    var processed = document.querySelectorAll('[' + PROCESSED_ATTR + ']');
    for (var i = 0; i < processed.length; i++) {
      processed[i].removeAttribute(PROCESSED_ATTR);
      processed[i].style.removeProperty('display');
      processed[i].style.removeProperty('visibility');
    }
    runFilters(document.body);
  };

  injectCSS();

  function start() {
    runFilters(document.body);
    var observer = new MutationObserver(function(mutations) {
      var shouldRun = false;
      for (var i = 0; i < mutations.length; i++) {
        if (mutations[i].addedNodes.length > 0) { shouldRun = true; break; }
      }
      if (shouldRun) runFilters(document.body);
    });
    observer.observe(document.body, { childList: true, subtree: true });

    var lastUrl = location.href;
    setInterval(function() {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        setTimeout(function() { runFilters(document.body); }, 500);
      }
    }, 1000);
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
true;
`;
}
