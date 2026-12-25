/**
 * Quiet Feed filter engine. Runs on every site in sites/ (see registry.js).
 *
 * SOURCE OF TRUTH. After editing, run `node scripts/sync-shared.js`. It copies
 * this file into the Chrome extension and bundles it into the mobile app, so
 * the two never drift apart.
 *
 * Usage:
 *   initFilters(FILTERS, enabledMap, settings)  start filtering (safe to call twice)
 *   updateFilters(enabledMap, settings)         apply new toggles without reload
 *   destroyFilters()                            remove all filters and observers
 *   notify(message)                             show a short toast
 *   inspect()                                   snapshot of every state below
 *   setUsageStore(store)                        the host keeps today's count somewhere the site can't reach
 *   setSaver(fn)                                the host keeps saved posts itself: fn({ url, id }) -> Promise of true when kept
 *   noteSaved(id)                               the host kept a post you saved with the site's own button: say so
 *   setForeground(on)                           the host app says whether the page is on screen
 *   setPass(pathname)                           the host opened this page from a link someone sent: let that one page through (null: none)
 *
 * The engine holds several small state machines. Each has named states that
 * inspect() reports, so the popup, the tests and bug reports all read the
 * same thing instead of guessing from the page:
 *
 *   engine     idle -> waiting (no <body> yet) -> running -> idle (destroyed)
 *   page       allowed | blocked (shield up, leaving) | redirecting
 *   limit      off | exempt | counting | paused (tab hidden or covered) | reached | passed (used up, but this page is let through)
 *   pass       none | here (this page was opened from a link, and is let through) | elsewhere
 *   redirects  per automatic redirect: on | tripped (loop guard) | unavailable
 *   redirectedFrom  the path (or 'tab:<name>') the engine moved you from, or null
 *   feedMode   normal | paged (one item per screen)
 *   usageKept  host | page (where today's count for the limit is stored)
 *   saveTo     host | site (where Save offers a post first, see saveItem)
 *   layout     narrow | wide
 *
 * Every element the engine hides carries data-ind-hidden="<filter id>", which
 * answers "which filter hid this?" straight from DevTools.
 */

(function (root) {
  'use strict';

  if (!root || root.__INSTA_INJECTOR) return;

  const STYLE_ID = 'quiet-feed-styles';
  const HIDDEN_ATTR = 'data-ind-hidden';
  const KIND_ATTR = 'data-ind-kind';
  const TEXT_ATTR = 'data-ind-text';
  const UI_ATTR = 'data-ind-ui';
  const FROM_ATTR = 'data-ind-redirected-from';
  const MODE_ATTR = 'data-ind-feed-mode';
  const ACTION_ATTR = 'data-ind-action';
  const TONE_ATTR = 'data-ind-tone';
  // On a box around the paged feed whose clipping was changed (see the
  // paged feed's CSS for what its value says).
  const UNCLIP_ATTR = 'data-ind-unclip';
  const FEED_TOP_VAR = '--ind-feed-top';
  // Kept under each paged item's content: the buttons' height, the room
  // they keep above the bottom of the screen, and a little around them.
  const BUTTONS_ROOM = 176;
  const NARROW_QUERY = '(max-width: 767px)';
  const GESTURE_WINDOW_MS = 3000;
  const MAX_TEXT_LENGTH = 80;
  const HAS_RE = /:has\(/;
  const KEYS = {
    usage: 'ind-usage-v1',
    bounces: 'ind-bounces',
    redirectLog: 'ind-redirect-log-',
    redirectOff: 'ind-redirect-off-',
    toast: 'ind-toast',
    redirectedFrom: 'ind-redirected-from',
  };

  let site = null;
  let filters = [];
  let enabled = {};
  let settings = {};
  let plan = emptyPlan();
  let seen = new WeakMap();
  let cutoffs = [];

  let started = false;
  let listening = false;
  let styleEl = null;
  let observer = null;
  let headObserver = null;
  let urlTimer = null;
  let tickTimer = null;
  let scheduled = false;
  let fullPassPending = false;
  const pending = new Set();

  let tickCount = 0;
  let lastHref = '';
  let lastAllowedUrl = null;
  let shieldOn = false;
  // 'allowed', 'blocked' or 'redirecting'. Set only by guardUrl().
  let pageState = 'allowed';
  // The filter whose rule is running, so hide() can record who hid what.
  let currentFilter = null;
  // False while the mobile app shows another screen over this page. The
  // page itself still reports "visible" there, so the app has to say.
  let foreground = true;
  let lastGesture = 0;
  let lastGestureTarget = null;
  let lastGestureCanPlay = false;
  let limitMadeInert = false;
  // The one page the host let through because it was opened from a link
  // someone sent: { path }. Set only by setPass().
  let pass = null;
  let seenSets = [];
  let startPending = false;
  let lastNarrow = null;
  const memoryStore = {};

  let toastEl = null;
  let skipEl = null;
  let saveEl = null;
  let backEl = null;
  let hintPending = false;
  let feedTopEl = null;
  let toastTimer = null;
  let limitEl = null;
  let limitShown = false;
  let unsavedSeconds = 0;
  let lastTickAt = 0;

  // ── Small utilities ──

  function safe(fn) {
    try { return fn(); } catch (e) { return undefined; }
  }

  function storageGet(area, key) {
    const value = safe(() => root[area].getItem(key));
    if (value !== undefined && value !== null) return value;
    const memKey = area + ':' + key;
    return Object.prototype.hasOwnProperty.call(memoryStore, memKey) ? memoryStore[memKey] : null;
  }

  function storageSet(area, key, value) {
    memoryStore[area + ':' + key] = value;
    safe(() => root[area].setItem(key, value));
  }

  function storageRemove(area, key) {
    delete memoryStore[area + ':' + key];
    safe(() => root[area].removeItem(key));
  }

  // True only when sessionStorage survives a reload. Redirect loop guards
  // depend on it, so features that redirect stay off without it.
  function sessionPersists() {
    return !!safe(() => {
      root.sessionStorage.setItem('ind-probe', '1');
      root.sessionStorage.removeItem('ind-probe');
      return true;
    });
  }

  function readJson(area, key, fallback) {
    const raw = storageGet(area, key);
    if (!raw) return fallback;
    const parsed = safe(() => JSON.parse(raw));
    return parsed === undefined ? fallback : parsed;
  }

  // A list of times kept in the site's storage. The site can write anything
  // there, so whatever isn't a list of numbers counts as an empty one.
  function readTimes(area, key) {
    const list = readJson(area, key, []);
    return Array.isArray(list) ? list.filter(t => typeof t === 'number' && isFinite(t)) : [];
  }

  function mediaMatches(query) {
    return !!safe(() => root.matchMedia(query).matches);
  }

  function isNarrow() {
    if (mediaMatches(NARROW_QUERY)) return true;
    // Early in page load some WebViews evaluate media queries against a
    // default 980px layout. Window and screen width are reliable sooner.
    const width = safe(() => root.innerWidth) || 0;
    const screenWidth = safe(() => root.screen.width) || 0;
    return (width > 0 && width < 768) || (screenWidth > 0 && screenWidth < 768);
  }

  function makeEl(tag, styles, text) {
    const el = document.createElement(tag);
    Object.assign(el.style, styles);
    if (text) el.textContent = text;
    return el;
  }

  // ── State ──

  function emptyPlan() {
    return {
      css: [],
      selectorRules: [],
      repeatRules: [],
      textRules: [],
      blockRules: [],
      features: new Set(),
      hasMediaCss: false,
      paged: null,
    };
  }

  function buildPlan() {
    const next = emptyPlan();
    for (const filter of filters) {
      if (!enabled[filter.id]) continue;
      for (const entry of filter.css || []) {
        const item = Object.assign({ filterId: filter.id }, typeof entry === 'string' ? { selector: entry } : entry);
        item.checkAncestor = HAS_RE.test(item.selector);
        if (item.media) next.hasMediaCss = true;
        next.css.push(item);
      }
      const js = filter.js || {};
      for (const rule of js.selectors || []) {
        const copy = Object.assign({ filterId: filter.id }, rule);
        // :has() rules depend on descendants, and repeat rules care about
        // changes inside their element, so new content must recheck ancestors.
        copy.checkAncestor = !!rule.repeat || HAS_RE.test(rule.selector);
        (rule.repeat ? next.repeatRules : next.selectorRules).push(copy);
      }
      for (const rule of js.textMatchers || []) {
        next.textRules.push(Object.assign({ filterId: filter.id }, rule));
      }
      for (const rule of filter.block || []) {
        next.blockRules.push({ filter, rule });
      }
      for (const name of filter.features || []) next.features.add(name);
      if (filter.paged) next.paged = filter.paged;
    }
    return next;
  }

  // Defaults come from shared/filters.js, which always loads first, so every
  // caller fills in missing choices the same way.
  function applyState(enabledMap, settingsMap) {
    const resolver = root.__INSTA_FILTER_STATE;
    enabled = resolver.resolveEnabled(enabledMap, filters);
    settings = resolver.resolveSettings(settingsMap, filters);
    plan = buildPlan();
  }

  function stateKey() {
    return JSON.stringify([enabled, settings]);
  }

  function featureOn(name) {
    return plan.features.has(name);
  }

  // ── CSS injection ──

  function buildCSS() {
    const rules = plan.css.map(({ selector, media }) => {
      const rule = selector + ' { display: none !important; }';
      return media ? '@media ' + media + ' { ' + rule + ' }' : rule;
    });
    if (plan.paged) rules.push(pagedCSS());
    return rules.join('\n');
  }

  // ── One item at a time ──
  //
  // A site's `paged` filter names what one feed item is. While it is on, and
  // only on the paths it names, each item takes a full screen and scrolling
  // stops at every one. Nothing is moved or rebuilt: the site still loads and
  // lays out its own feed. The page says so with
  // <html data-ind-feed-mode="paged">, and an item you act on gets
  // data-ind-action="skip" or "open".

  function pagedCSS() {
    const on = 'html[' + MODE_ATTR + '="paged"]';
    const item = on + ' ' + plan.paged.item + ':not([' + HIDDEN_ATTR + '])';
    // Where a site lays its items out itself and only follows the size of
    // what is inside them, `stretch` names the part to make a screen tall.
    const tall = plan.paged.stretch ? item + ' ' + plan.paged.stretch : item;
    // --ind-feed-top is the height of a bar the site keeps over the top of
    // the feed (see measureFeedTop). Items rest just under it, and a screen
    // is what is left below it.
    const bar = 'var(' + FEED_TOP_VAR + ', 0px)';
    return on + ' { scroll-snap-type: y mandatory !important; scroll-padding-top: ' + bar + ' !important; }\n' +
      item + ' { scroll-snap-align: start !important; scroll-snap-stop: always !important; }\n' +
      // Room is kept under each item's content for the Skip and Save buttons
      // (see placeButtons), so that at the end of a post taller than the
      // screen they rest below the post and not on it.
      tall + ' { min-height: calc(100vh - ' + bar + ') !important; min-height: calc(100dvh - ' + bar + ') !important; ' +
      'box-sizing: border-box !important; padding-bottom: ' + BUTTONS_ROOM + 'px !important; }\n' +
      // Lower case: that direction was hidden, and is clipped. Upper case: it
      // was left to itself, and is opened so the box is no scrolling box.
      on + ' [' + UNCLIP_ATTR + '^="x"] { overflow-x: clip !important; }\n' +
      on + ' [' + UNCLIP_ATTR + '$="y"] { overflow-y: clip !important; }\n' +
      on + ' [' + UNCLIP_ATTR + '^="X"] { overflow-x: visible !important; }\n' +
      on + ' [' + UNCLIP_ATTR + '$="Y"] { overflow-y: visible !important; }';
  }

  // Scrolling can only rest on an item if nothing between the item and the
  // page is a scrolling box of its own. A box with overflow: hidden is one,
  // even though it never scrolls, and with one in the way the items stop
  // counting and the page can't rest on them. Such boxes are switched to
  // overflow: clip, which cuts off the same content without being a
  // scrolling box. A box that really scrolls is left alone.
  let unclippedFor = null;
  function unclipFeed() {
    if (!pagedOn()) return;
    const first = safe(() => document.querySelector(plan.paged.item));
    const parent = first && first.parentElement;
    if (!parent || parent === unclippedFor) return;
    unclippedFor = parent;
    for (let p = parent; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      if (p.hasAttribute(UNCLIP_ATTR)) continue;
      const style = getComputedStyle(p);
      const x = style.overflowX;
      const y = style.overflowY;
      if (x !== 'hidden' && y !== 'hidden') continue;
      // Hiding one direction makes the other "auto" by itself, so "auto"
      // alone doesn't mean the box scrolls. It scrolls if it has more inside
      // it than fits; such a box is left alone.
      const scrollsX = (x === 'auto' || x === 'scroll') && p.scrollWidth > p.clientWidth + 1;
      const scrollsY = (y === 'auto' || y === 'scroll') && p.scrollHeight > p.clientHeight + 1;
      if (scrollsX || scrollsY) continue;
      p.setAttribute(UNCLIP_ATTR, (x === 'hidden' ? 'x' : 'X') + (y === 'hidden' ? 'y' : 'Y'));
    }
  }

  // A bar the site keeps over the top of the feed (X's tabs, a phone
  // layout's header) covers the top of whatever scrolls under it. Its height
  // is measured so items come to rest below it, not behind it.
  let feedTopPx = 0;
  let feedTopMeasuredAt = 0;
  function measureFeedTop(atRest) {
    if (!pagedOn() || limitShown) return;
    // Not while the engine is moving the page to an item: a bar that hides
    // as the page moves would change every item's height under the move.
    if (restTimer && !atRest) return;
    const now = Date.now();
    if (now - feedTopMeasuredAt < 400) return;
    const item = pagedItems()[0];
    if (!item) return;
    feedTopMeasuredAt = now;
    const rect = item.getBoundingClientRect();
    let px = 0;
    let p = safe(() => document.elementFromPoint(rect.left + rect.width / 2, 2));
    for (; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      if (p.hasAttribute(UI_ATTR) || item.contains(p) || p.contains(item)) break;
      const position = getComputedStyle(p).position;
      if (position !== 'fixed' && position !== 'sticky') continue;
      const bar = p.getBoundingClientRect();
      if (bar.top <= 2 && bar.bottom > 0 && bar.bottom <= root.innerHeight * 0.3) px = Math.round(bar.bottom);
      break;
    }
    if (px === feedTopPx) return;
    feedTopPx = px;
    document.documentElement.style.setProperty(FEED_TOP_VAR, px + 'px');
  }

  // Where an item's own content ends. An item is stretched to fill the
  // screen, so its box says nothing; what is inside it does. Parts laid over
  // the item (a link covering the whole post) are not content.
  function contentBottom(el, depth) {
    const parts = Array.prototype.filter.call(el.children, child => {
      if (child.hasAttribute(UI_ATTR) || !child.getClientRects().length) return false;
      const position = getComputedStyle(child).position;
      return position !== 'absolute' && position !== 'fixed';
    });
    if (!parts.length) return el.getBoundingClientRect().bottom;
    if (parts.length === 1 && depth < 4) return contentBottom(parts[0], depth + 1);
    return Math.max.apply(null, parts.map(part => part.getBoundingClientRect().bottom));
  }

  // A bar the site keeps over the bottom of the screen (a phone layout's row
  // of tabs) covers whatever is behind it. Its height is measured so the
  // buttons rest above it, not on it.
  let feedBottomPx = 0;
  let feedBottomMeasuredAt = 0;
  function measureFeedBottom() {
    if (!pagedOn() || limitShown) return;
    const now = Date.now();
    if (now - feedBottomMeasuredAt < 400) return;
    feedBottomMeasuredAt = now;
    let px = 0;
    let p = safe(() => document.elementFromPoint(root.innerWidth / 2, root.innerHeight - 3));
    for (; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      if (p.hasAttribute(UI_ATTR)) break;
      const position = getComputedStyle(p).position;
      if (position !== 'fixed' && position !== 'sticky') continue;
      const bar = p.getBoundingClientRect();
      if (bar.bottom >= root.innerHeight - 2 && bar.top >= root.innerHeight * 0.7) px = Math.round(root.innerHeight - bar.top);
      break;
    }
    feedBottomPx = px;
  }

  // Skip and Save, and Back where there is a post to go back to, sit just
  // under the post on screen, at its right edge.
  // When the post is taller than the screen they stay near the bottom of
  // the screen, clear of a bar the site keeps there, and never on the post's
  // own save control: if they would cover it they go just above it. Scroll
  // to the end of such a post and they rest below it, in the room every
  // item keeps for them (BUTTONS_ROOM).
  const BUTTONS_LOWEST = 88;
  const BUTTON_GAP = 12;
  function placeButtons() {
    if (!skipEl) return;
    measureFeedBottom();
    applyTone();
    const height = skipEl.offsetHeight || 40;
    const lowest = root.innerHeight - Math.max(BUTTONS_LOWEST, feedBottomPx + 12) - height;
    let top = lowest;
    let right = 16;
    let under = lowest;
    const items = pagedOn() ? pagedItems() : [];
    const current = currentItem(items);
    rememberPlace(current);
    // Back is offered only where there is something to go back to.
    const canBack = !!backEl && backTarget(items, current) !== 'none';
    const row = [skipEl, saveEl, canBack ? backEl : null].filter(Boolean);
    const width = el => el.offsetWidth || 72;
    if (current) {
      const rect = current.getBoundingClientRect();
      const tall = plan.paged.stretch ? safe(() => current.querySelector(':scope ' + plan.paged.stretch)) : null;
      under = contentBottom(tall || current, 0) + 8;
      top = Math.max(feedTopPx + 8, Math.min(under, lowest));
      right = Math.max(16, Math.round(root.innerWidth - rect.right) + 16);
    }
    // Never further left than the post itself (a narrow post on a phone).
    const pair = row.reduce((sum, el) => sum + width(el), 0) + BUTTON_GAP * (row.length - 1);
    if (current) {
      const rect = current.getBoundingClientRect();
      const room = root.innerWidth - Math.max(0, rect.left) - 8 - pair;
      right = Math.max(8, Math.min(right, room));
    }
    // Held over the post (it runs on below them): keep off its save control.
    if (current && top < under) {
      const paged = plan.paged;
      const own = [paged.save, paged.saved].filter(Boolean).join(', ');
      const control = own ? safe(() => current.querySelector(own)) : null;
      const box = control ? (control.closest('button, [role="button"], a') || control).getBoundingClientRect() : null;
      const left = root.innerWidth - right - pair;
      if (box && box.height > 0 && box.bottom > top - 6 && box.top < top + height + 6 && box.right > left - 6) {
        top = Math.max(feedTopPx + 8, box.top - height - 10);
      }
    }
    let offset = 0;
    for (const el of [skipEl, saveEl, backEl]) {
      if (!el) continue;
      // Nothing behind the stop screen can be pressed.
      const shown = !limitShown && (el !== backEl || canBack);
      el.style.display = shown ? '' : 'none';
      if (!shown) continue;
      el.style.top = Math.round(top) + 'px';
      el.style.bottom = 'auto';
      el.style.right = (right + offset) + 'px';
      offset += width(el) + BUTTON_GAP;
    }
  }

  let placeQueued = false;
  function onScroll() {
    if (!skipEl || placeQueued) return;
    placeQueued = true;
    requestAnimationFrame(() => { placeQueued = false; safe(placeButtons); });
  }

  function pagedOn() {
    return !!(plan.paged && pageState === 'allowed' &&
      (!plan.paged.path || plan.paged.path.test(location.pathname)));
  }

  function pagedItems() {
    return Array.prototype.slice.call(safe(() => document.querySelectorAll(plan.paged.item)) || [])
      .filter(el => el.getClientRects().length > 0);
  }

  // The item you are looking at: the first one that still covers the middle
  // of the screen.
  function currentItem(items) {
    const middle = root.innerHeight / 2;
    return items.find(el => {
      const rect = el.getBoundingClientRect();
      return rect.bottom > middle && rect.top < root.innerHeight;
    }) || null;
  }

  // Marks the item on screen with what you did, then moves to the next one.
  function actOnItem(action, before) {
    if (!pagedOn() || limitShown) return;
    const items = pagedItems();
    const current = currentItem(items);
    if (!current) {
      // No item on screen yet (the page is showing what sits above the
      // feed): go to the first one below, and mark nothing as acted on.
      const below = items.find(el => el.getBoundingClientRect().top >= 0);
      if (below) restOn(below);
      else if (!items.length) showToast('No posts to show right now');
      return;
    }
    if (before && !before(current)) return;
    moveOn(current, action);
  }

  // Whether the paged feed has anything after the item on screen: `open`,
  // `checking` (scrolled on to let the site load more) or `reached`.
  let feedEnd = 'open';
  let feedEndTimer = null;
  const FEED_END_WAIT_MS = 1800;

  // Moves the page to one item and sees that it comes to rest there. A site
  // can cut a smooth move short (seen on X on a phone: its bar hides as the
  // page moves, and the page stopped between two posts). Once the page is
  // still, if it stopped partway to the item it is put there. A page that is
  // still somewhere else was moved by someone else and is left alone, and
  // your own touch, wheel or key ends it.
  const REST_MS = 2500;
  let restTimer = null;
  function stopResting() {
    if (!restTimer) return;
    clearInterval(restTimer);
    restTimer = null;
  }
  function restOn(item) {
    stopResting();
    stopReturning('kept');
    const away = () => item.getBoundingClientRect().top - feedTopPx;
    const from = away();
    item.scrollIntoView({ block: 'start', behavior: 'smooth' });
    const began = Date.now();
    let lastY = root.scrollY;
    let still = 0;
    restTimer = setInterval(() => safe(() => {
      if (!pagedOn() || limitShown || !item.isConnected || Date.now() - began > REST_MS) { stopResting(); return; }
      const y = root.scrollY;
      const moving = Math.abs(y - lastY) > 0.5;
      lastY = y;
      if (moving) { still = 0; return; }
      if (++still < 2) return;
      measureFeedTop(true);
      const left = away();
      const partway = Math.abs(left) > 2 && left * from > 0 && Math.abs(left) < Math.abs(from) - 8;
      if (partway) item.scrollIntoView({ block: 'start', behavior: 'instant' });
      stopResting();
    }), 100);
  }

  function nextAfter(current) {
    const items = pagedItems();
    const at = items.indexOf(current);
    return at === -1 ? null : items[at + 1] || null;
  }

  // Goes up with every move the buttons make, so a save that was slow to be
  // answered can tell whether you have moved on since.
  let moves = 0;
  function moveOn(current, action) {
    moves++;
    current.setAttribute(ACTION_ATTR, action);
    clearTimeout(feedEndTimer);
    const next = nextAfter(current);
    if (next) {
      feedEnd = 'open';
      restOn(next);
      return;
    }
    // Past the last loaded item, scroll on so the site loads more. If more
    // comes, go to it; if not, say so, so a press never looks ignored.
    feedEnd = 'checking';
    root.scrollBy({ top: root.innerHeight, behavior: 'smooth' });
    feedEndTimer = setTimeout(() => safe(() => {
      if (!pagedOn() || !current.isConnected) { feedEnd = 'open'; return; }
      const late = nextAfter(current);
      if (late) {
        feedEnd = 'open';
        restOn(late);
      } else {
        feedEnd = 'reached';
        showToast('No more posts for now');
      }
    }), FEED_END_WAIT_MS);
  }

  function skipItem() {
    actOnItem('skip');
  }

  // Where Back goes from the item on screen: `post` (the item before it),
  // `top` (up to what the site shows above its first loaded item) or `none`.
  function backTarget(items, current) {
    if (!current) return 'none';
    if (items.indexOf(current) > 0) return 'post';
    return root.scrollY > 4 ? 'top' : 'none';
  }

  // Goes back one item. Going back to a post you skipped takes the skip
  // back; a post you saved or opened stays marked as that.
  function backItem() {
    if (!pagedOn() || limitShown) return;
    const items = pagedItems();
    const current = currentItem(items);
    const target = backTarget(items, current);
    if (target === 'none') return;
    moves++;
    clearTimeout(feedEndTimer);
    feedEnd = 'open';
    if (target === 'post') {
      const before = items[items.indexOf(current) - 1];
      if (before.getAttribute(ACTION_ATTR) === 'skip') before.removeAttribute(ACTION_ATTR);
      restOn(before);
      return;
    }
    // Nothing loaded before this item: up one screen at most, which is
    // either the top of the page or an earlier item the site puts back.
    root.scrollBy({ top: -Math.min(root.scrollY, root.innerHeight), behavior: 'smooth' });
  }

  // Keeping your place. Leave a paged feed for another page of the site (a
  // post's own page, say) and come back, and the site puts the page where it
  // remembers it: a distance measured while its items were not a screen
  // tall, which is now some other post. So the engine remembers the post you
  // were on, by the id the site's `link` gives, and goes back to that post
  // when the paged feed returns on the same path. It is kept in memory only;
  // nothing about it is written on the page. `feedPlace`: `none`, `kept`,
  // `returning` (looking for the post, then holding the page on it while the
  // site settles), `returned`, `lost` (the site no longer has the post).
  const RETURN_FIND_MS = 5000;
  const RETURN_HOLD_MS = 1500;
  let place = null;
  let feedPlace = 'none';
  let returnTimer = null;
  let pagedWas = false;

  function rememberPlace(item) {
    if (returnTimer || !pagedWas || !item) return;
    const ref = safe(() => itemRef(item));
    if (!ref) return;
    place = { path: location.pathname, id: ref.id };
    feedPlace = 'kept';
  }

  function stopReturning(state) {
    if (!returnTimer) return;
    clearInterval(returnTimer);
    returnTimer = null;
    feedPlace = state;
  }

  function returnToPlace() {
    stopReturning('kept');
    stopResting();
    const want = place;
    if (!want || want.path !== location.pathname) return;
    const began = Date.now();
    let foundAt = 0;
    feedPlace = 'returning';
    returnTimer = setInterval(() => safe(() => {
      const now = Date.now();
      if (!pagedOn() || limitShown) { stopReturning('kept'); return; }
      const item = pagedItems().find(el => { const ref = itemRef(el); return !!ref && ref.id === want.id; });
      if (!item) {
        if (foundAt ? now - foundAt > RETURN_HOLD_MS : now - began > RETURN_FIND_MS) stopReturning(foundAt ? 'returned' : 'lost');
        return;
      }
      if (!foundAt) foundAt = now;
      // The bar over the feed comes back with the feed; items rest under it.
      measureFeedTop(true);
      if (Math.abs(item.getBoundingClientRect().top - feedTopPx) > 2) item.scrollIntoView({ block: 'start', behavior: 'instant' });
      if (now - foundAt > RETURN_HOLD_MS) stopReturning('returned');
    }), 100);
  }

  // True for a press or key that came from a person (or their screen
  // reader), false for one a script on the page made up. The engine's own
  // buttons and keys answer only to the first kind: otherwise the page could
  // press Save or "5 more minutes" for you.
  function byHand(e) {
    return !!e && e.isTrusted === true;
  }

  // Your own touch, wheel or key ends it: the page is yours to move.
  function onUserMove(e) {
    if (!byHand(e)) return;
    stopReturning('kept');
    stopResting();
  }

  // A host that keeps saved posts itself (the extension hands them to Rot
  // Report) gives a function for it. Nothing about a save is written on the
  // page for it.
  let saver = null;
  let saving = null;
  // What the last press of Save came to, for inspect(): what the host
  // answered, and what was done with the site's own save control.
  let lastSave = null;
  const SAVER_WAIT_MS = 3000;
  // A host that can also take a save back gives a second function for it;
  // only then is Undo offered for a save the host kept.
  let unsaver = null;
  function setSaver(fn, undoFn) {
    saver = typeof fn === 'function' ? fn : null;
    unsaver = saver && typeof undoFn === 'function' ? undoFn : null;
  }

  // The save that Undo would take back, while its message is showing:
  // the post, and whether the host kept it or the site's control was pressed.
  let lastSaved = null;
  const UNDO_MS = 5000;

  // A site reuses elements: the box that held the post you saved may hold
  // another a moment later. These find the saved post by the site's id for
  // it: in the same box, in another, or (null) no longer on the page.
  function idOf(item) {
    const ref = plan.paged ? safe(() => itemRef(item)) : null;
    return ref ? ref.id : null;
  }
  function findPost(item, id) {
    if (item.isConnected && idOf(item) === id) return item;
    return (id && plan.paged && pagedItems().find(el => idOf(el) === id)) || null;
  }

  function offerUndo(message, item, how, ref, id) {
    const offer = { item: item, how: how, ref: ref, id: id };
    const result = lastSave;
    lastSaved = offer;
    if (result) result.undo = 'offered';
    // When the message goes, the offer goes with it, unless a later save
    // (of this post or another) has made its own offer since.
    showToast(message, { label: 'Undo', onPress: undoSave, ms: UNDO_MS, onGone: () => {
      if (lastSaved !== offer) return;
      lastSaved = null;
      if (result && result.undo === 'offered') result.undo = 'expired';
    } });
  }

  // The host kept a post because you pressed the site's own save control, in
  // any feed mode. Says so, unless the engine is saving a post itself or is
  // offering Undo for this same one: that message says more. True if shown.
  function noteSaved(id) {
    if (!filters.length || saving || (lastSaved && lastSaved.id === id)) return false;
    showToast('Saved to Rot Report');
    return true;
  }

  // Takes the last save back: asks the host that kept it, or presses the
  // site's own control again. Then the post is no longer marked as saved,
  // and it is brought back on screen.
  function undoSave() {
    const last = lastSaved;
    if (!last) return;
    lastSaved = null;
    const item = findPost(last.item, last.id);
    const finish = ok => {
      if (lastSave) lastSave.undo = ok ? 'done' : 'failed';
      if (!ok) return showToast('Couldn\'t undo this save');
      if (item && item.isConnected) {
        if (item.getAttribute(ACTION_ATTR) === 'save') item.removeAttribute(ACTION_ATTR);
        if (pagedOn()) {
          clearTimeout(feedEndTimer);
          feedEnd = 'open';
          restOn(item);
        }
      }
      showToast('Save undone');
    };
    if (last.how === 'site') {
      const paged = plan.paged;
      const control = item && paged && paged.saved ? safe(() => item.querySelector(paged.saved)) : null;
      if (!control) return finish(false);
      (control.closest('button, [role="button"], a') || control).click();
      return finish(true);
    }
    const ask = unsaver;
    if (!ask) return finish(false);
    // The host may go by the element, so it is given the one that holds the
    // saved post now, or none.
    const ref = Object.assign({}, last.ref, { el: item });
    Promise.resolve().then(() => ask(ref)).then(ok => finish(ok === true), () => finish(false));
  }

  // The address of one post and the site's id for it, from the first of the
  // site's `link` selectors that finds a link giving both.
  function itemRef(item) {
    const paged = plan.paged;
    const selectors = [].concat(paged.link || []);
    for (const selector of selectors) {
      const link = safe(() => item.querySelector(selector));
      const url = link && safe(() => new URL(link.getAttribute('href'), location.href));
      if (!url) continue;
      const path = paged.linkPath ? (url.pathname.match(paged.linkPath) || [])[0] : url.pathname;
      const id = path && paged.linkId ? (path.match(paged.linkId) || [])[1] : null;
      if (path && id) return { url: url.origin + path, id: id };
    }
    return null;
  }

  // Presses the site's own save control on a post, exactly as your finger
  // would, and says what it found: `already-saved` (left saved), `pressed`,
  // or `no-control` when the post has none.
  function pressSiteSave(item, paged) {
    if (paged.saved && safe(() => item.querySelector(paged.saved))) return 'already-saved';
    const control = paged.save ? safe(() => item.querySelector(paged.save)) : null;
    if (!control) return 'no-control';
    const button = control.closest('button, [role="button"], a') || control;
    // A click made here is not a trusted one, so the engine's own click
    // handler doesn't read it as you opening the post.
    button.click();
    return 'pressed';
  }

  // Where a save goes. With a host that keeps saves, the post is offered to
  // it first, and the site's own save control is not pressed if the host
  // says it kept the post (`true`). If the host says no, fails, or hasn't
  // answered in three seconds, Save presses the site's control, so a save is
  // never lost. A host that is keeping saves but couldn't take this one
  // answers `'declined'`, and then you are told where the save went. The
  // message doesn't say the host has no copy: Rot Report also notices the
  // site's own control being pressed, and may have it after all.
  // Without such a host Save presses the site's control at once. Every press
  // ends in something you can see, and in `lastSave`.
  function saveItem() {
    let reached = false;
    actOnItem('save', item => {
      reached = true;
      const paged = plan.paged;
      if (!saver) {
        const site = pressSiteSave(item, paged);
        lastSave = { host: 'none', site: site, undo: 'not-offered' };
        if (site === 'no-control') showToast('Couldn\'t find Save on this post');
        if (site === 'pressed' && paged.saved) offerUndo('Saved', item, 'site', null, idOf(item));
        return site !== 'no-control';
      }
      // A post with no address of its own (an ad, say) is still offered,
      // with only its element, so a host that is keeping saves can say it
      // didn't take this one and you are told where the save went.
      const ref = itemRef(item) || { url: null, id: null };
      const bare = !ref.id;
      if (saving) {
        showToast(saving === item ? 'Still saving this post' : 'Still saving the last post');
        return false;
      }
      saving = item;
      const movesBefore = moves;
      lastSave = { host: bare ? 'asked-no-address' : 'asked', site: 'not-tried', undo: 'not-offered' };
      let timer = null;
      const done = answer => {
        if (saving !== item) return;
        saving = null;
        clearTimeout(timer);
        if (answer === 'kept') {
          lastSave = { host: 'kept', site: 'not-tried', undo: 'not-offered' };
          if (unsaver) offerUndo('Saved to Rot Report', item, 'host', { url: ref.url, id: ref.id }, ref.id);
          else showToast('Saved to Rot Report');
        } else {
          const now = findPost(item, ref.id);
          const site = now ? pressSiteSave(now, paged) : 'post-gone';
          lastSave = { host: bare ? 'no-address' : answer, site: site, undo: 'not-offered' };
          if (site === 'post-gone') return showToast('Couldn\'t save this post');
          if (site === 'no-control') {
            return showToast(answer === 'declined' ? 'Couldn\'t save this post to Rot Report' : 'Couldn\'t find Save on this post');
          }
          const said = answer === 'declined' ? 'Saved on the site' : 'Saved';
          if (site === 'pressed' && paged.saved) offerUndo(said, now, 'site', null, ref.id);
          else if (answer === 'declined') showToast(said);
        }
        const post = findPost(item, ref.id);
        if (!pagedOn() || !post) return;
        // Moved on while the host was answering: stay where you are now.
        if (moves === movesBefore && currentItem(pagedItems()) === post) moveOn(post, 'save');
        else post.setAttribute(ACTION_ATTR, 'save');
      };
      timer = setTimeout(() => done('timeout'), SAVER_WAIT_MS);
      const ask = saver;
      // The post's element goes along for a host that lives in the page.
      Promise.resolve().then(() => ask({ url: ref.url, id: ref.id, el: item })).then(
        kept => done(kept === true ? 'kept' : kept === 'declined' ? 'declined' : 'absent'),
        () => done('failed'));
      return false;
    });
    // Nothing was on screen to save (or the feed isn't paged right now).
    if (!reached && !saving) lastSave = { host: 'not-asked', site: 'no-post', undo: 'not-offered' };
  }

  function pagedButton(label, name, right, describe, onPress) {
    const el = makeEl('button', {
      position: 'fixed',
      right: right,
      bottom: '88px',
      zIndex: '2147483646',
      // Big enough for a thumb, and with an edge that shows on the dark
      // pages both sites usually are.
      minHeight: '48px',
      minWidth: '72px',
      padding: '0 20px',
      border: '1px solid rgba(255, 255, 255, 0.28)',
      borderRadius: '999px',
      background: 'rgba(38, 38, 38, 0.94)',
      color: '#ffffff',
      font: '600 14px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
      boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
      cursor: 'pointer',
      touchAction: 'manipulation',
      userSelect: 'none',
      webkitTapHighlightColor: 'transparent',
    }, label);
    el.type = 'button';
    el.setAttribute(UI_ATTR, name);
    el.setAttribute('aria-label', describe);
    el.addEventListener('click', e => { e.stopPropagation(); if (byHand(e)) onPress(); });
    return el;
  }

  function updateFeedMode() {
    const on = pagedOn();
    safe(() => {
      const html = document.documentElement;
      if (!html) return;
      if (on) html.setAttribute(MODE_ATTR, 'paged');
      else html.removeAttribute(MODE_ATTR);
      if (on && (!skipEl || !skipEl.isConnected)) {
        skipEl = pagedButton('Skip', 'skip', '16px', 'Skip this post', skipItem);
        html.appendChild(skipEl);
      }
      if (!on && skipEl) { skipEl.remove(); skipEl = null; }
      // Scrolling may only rest where the page says it can. Without a resting
      // place at the very top, whatever a site shows above its first item
      // (stories, the box you write in) is scrolled past and can't be reached.
      if (on && (!feedTopEl || !feedTopEl.isConnected)) {
        feedTopEl = makeEl('div', {
          position: 'absolute', top: '0', left: '0', width: '1px', height: '1px',
          pointerEvents: 'none', scrollSnapAlign: 'start',
        });
        feedTopEl.setAttribute(UI_ATTR, 'feed-top');
        feedTopEl.setAttribute('aria-hidden', 'true');
        html.appendChild(feedTopEl);
      }
      if (!on && feedTopEl) { feedTopEl.remove(); feedTopEl = null; }
      if (on && !pagedWas) { pagedWas = true; returnToPlace(); }
      if (!on) { pagedWas = false; stopResting(); stopReturning(place ? 'kept' : 'none'); }
      if (on) { unclipFeed(); measureFeedTop(); }
      else {
        // What you did to each post belongs to the mode; it goes with it.
        document.querySelectorAll('[' + ACTION_ATTR + ']').forEach(el => el.removeAttribute(ACTION_ATTR));
        feedTopPx = 0;
        feedTopMeasuredAt = 0;
        html.style.removeProperty(FEED_TOP_VAR);
        unclippedFor = null;
        document.querySelectorAll('[' + UNCLIP_ATTR + ']').forEach(el => el.removeAttribute(UNCLIP_ATTR));
      }
      // Save is offered only where the site says how its posts are saved.
      const canSave = on && !!plan.paged.save;
      if (canSave && (!saveEl || !saveEl.isConnected)) {
        saveEl = pagedButton('Save', 'save', '96px', 'Save this post and move on', saveItem);
        html.appendChild(saveEl);
      }
      if (!canSave && saveEl) { saveEl.remove(); saveEl = null; }
      if (on && (!backEl || !backEl.isConnected)) {
        backEl = pagedButton('Back', 'back', '176px', 'Go back to the previous post', backItem);
        backEl.style.display = 'none';
        html.appendChild(backEl);
      }
      if (!on && backEl) { backEl.remove(); backEl = null; }
      if (on) placeButtons();
      if (on && hintPending) {
        hintPending = false;
        const keys = safe(() => root.matchMedia('(hover: hover) and (pointer: fine)').matches);
        const canSave = !!plan.paged.save;
        showToast('One post at a time. Skip moves on, Back returns' + (canSave ? ', Save keeps the post' : '') + '.' +
          (keys ? ' Keys: \u2192 skip, \u2190 back' + (canSave ? ', S save' : '') + '.' : ''), { ms: 7000 });
      }
    });
  }

  // Pressed, hovered and focused looks for the engine's own buttons. Inline
  // styles can't say these.
  const UI_BUTTONS = '[' + UI_ATTR + '="skip"], [' + UI_ATTR + '="save"], [' + UI_ATTR + '="back"]';
  const UI_CSS = '\n' +
    UI_BUTTONS.split(', ').map(b => b + ':hover').join(', ') + ' { background: #3a3a3a !important; }\n' +
    UI_BUTTONS.split(', ').map(b => b + '[' + TONE_ATTR + '="light"]:hover').join(', ') + ' { background: #ececec !important; }\n' +
    UI_BUTTONS.split(', ').map(b => b + ':active').join(', ') + ' { transform: scale(0.96); }\n' +
    '[' + UI_ATTR + '] button:focus-visible, ' + UI_BUTTONS.split(', ').map(b => b + ':focus-visible').join(', ') +
    ' { outline: 2px solid #5eead4 !important; outline-offset: 2px; }';

  function injectCSS() {
    safe(() => {
      if (!styleEl || !styleEl.isConnected) {
        styleEl = document.getElementById(STYLE_ID) || document.createElement('style');
        styleEl.id = STYLE_ID;
        if (!styleEl.isConnected) (document.head || document.documentElement).appendChild(styleEl);
      }
      styleEl.textContent = buildCSS() + UI_CSS;
    });
  }

  // ── Hiding and revealing ──

  function isPageRoot(el) {
    return el === document.body || el === document.documentElement ||
      !!(el.matches && el.matches('main, [role="main"], nav, [role="navigation"]'));
  }

  // Marks el as hidden by the running filter. The first filter to hide an
  // element keeps the credit.
  // When that filter hides a kind of feed item, the element says which
  // (`kind` in registry.js).
  function mark(el) {
    if (el.hasAttribute(HIDDEN_ATTR)) return;
    el.setAttribute(HIDDEN_ATTR, currentFilter || '1');
    const kind = kindOf(currentFilter);
    if (kind) el.setAttribute(KIND_ATTR, kind);
  }

  function kindOf(filterId) {
    for (const filter of filters) if (filter.id === filterId) return filter.kind || null;
    return null;
  }

  function withFilter(filterId, fn) {
    const previous = currentFilter;
    currentFilter = filterId || null;
    try {
      return fn();
    } finally {
      currentFilter = previous;
    }
  }

  // What the site itself had set inline, put back when the element is shown
  // again. Without it, showing an element would also undo the site's own
  // choice to hide it.
  let siteInline = new WeakMap();
  function remember(el, property) {
    let kept = siteInline.get(el);
    if (!kept) siteInline.set(el, kept = {});
    if (property in kept) return;
    kept[property] = [el.style.getPropertyValue(property), el.style.getPropertyPriority(property)];
  }

  function hide(el) {
    if (!el || el.nodeType !== 1 || isPageRoot(el)) return;
    mark(el);
    remember(el, 'display');
    el.style.setProperty('display', 'none', 'important');
  }

  function hideKeepSpace(el) {
    if (!el || el.nodeType !== 1) return;
    mark(el);
    remember(el, 'visibility');
    el.style.setProperty('visibility', 'hidden', 'important');
  }

  function reveal(el) {
    el.removeAttribute(HIDDEN_ATTR);
    el.removeAttribute(KIND_ATTR);
    const kept = siteInline.get(el) || {};
    for (const property of ['display', 'visibility']) {
      const was = kept[property];
      if (was && was[0]) el.style.setProperty(property, was[0], was[1]);
      else el.style.removeProperty(property);
    }
    siteInline.delete(el);
  }

  function replaceText(el, node, replacement) {
    if (!node || node.nodeValue === replacement) return;
    if (!el.hasAttribute(TEXT_ATTR)) el.setAttribute(TEXT_ATTR, node.nodeValue);
    node.nodeValue = replacement;
  }

  function restoreText(el) {
    const original = el.getAttribute(TEXT_ATTR);
    el.removeAttribute(TEXT_ATTR);
    for (const node of el.childNodes) {
      if (node.nodeType === 3 && node.nodeValue.trim()) {
        node.nodeValue = original;
        break;
      }
    }
  }

  function revealAll() {
    document.querySelectorAll('[' + HIDDEN_ATTR + ']').forEach(reveal);
    document.querySelectorAll('[' + TEXT_ATTR + ']').forEach(restoreText);
  }

  // ── Matching ──

  // Scope a match to the part of the page the rule targets, so a word like
  // "Reels" or "Shop" in a caption or username never triggers it.
  function inContext(el, context) {
    switch (context) {
      case undefined:
      case null:
      case '':
        return true;
      case 'nav':
        return !!el.closest('nav, [role="navigation"]');
      case 'sidebar':
        return !!el.closest('aside, [role="complementary"]');
      case 'feed':
      case 'post':
        return !!el.closest('main, [role="main"]');
      case 'article':
        return !!el.closest('article');
      case 'notArticle':
        return !el.closest('article');
      case 'notDirect':
        return location.pathname.indexOf('/direct/') !== 0;
      case 'direct':
        return location.pathname.indexOf('/direct/') === 0;
      default:
        return true; // 'promo' and anything else: unscoped
    }
  }

  function matchesText(text, rule) {
    const m = rule.text;
    if (m instanceof RegExp) return m.test(text);
    const list = Array.isArray(m) ? m : [m];
    // Nav labels are always exact ("Shop" must not match "Shopping").
    const exact = rule.exact || rule.context === 'nav';
    for (const s of list) {
      if (exact ? text === s : text.indexOf(s) !== -1) return true;
    }
    return false;
  }

  // Each rule acts on an element once, unless it is a repeat rule. Rules track
  // this separately, so two filters can both act on the same element.
  function firstTime(rule, el) {
    if (rule.repeat) return true;
    let set = seen.get(rule);
    if (!set) {
      set = new WeakSet();
      seen.set(rule, set);
      seenSets.push(set);
    }
    if (set.has(el)) return false;
    set.add(el);
    return true;
  }

  // ── Structural helpers ──

  function nthParent(el, levels) {
    let current = el;
    for (let i = 0; i < levels && current; i++) current = current.parentElement;
    return current;
  }

  // Nearest ancestor that looks like a self-contained block.
  function parentContainer(el) {
    let node = el.parentElement;
    for (let i = 0; i < 10 && node; i++) {
      if (isPageRoot(node)) return null;
      if (node.tagName === 'SECTION' || node.tagName === 'ASIDE' ||
          node.getAttribute('role') === 'complementary' ||
          (node.parentElement && node.parentElement.children.length > 1)) {
        return node;
      }
      node = node.parentElement;
    }
    return null;
  }

  // The feed item that contains el: the ancestor whose siblings are posts.
  function feedItem(el) {
    let node = el;
    for (let i = 0; i < 15 && node && node.parentElement; i++) {
      const parent = node.parentElement;
      for (const sibling of parent.children) {
        if (sibling !== node && (sibling.tagName === 'ARTICLE' || sibling.querySelector('article'))) {
          return node;
        }
      }
      if (isPageRoot(parent)) return null;
      node = parent;
    }
    return null;
  }

  function isReddish(color) {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(color || '');
    if (!m) return false;
    const alpha = m[4] === undefined ? 1 : Number(m[4]);
    return alpha > 0.5 && Number(m[1]) > 190 && Number(m[2]) < 110 && Number(m[3]) < 130;
  }

  // A badge is a small element with no icon inside that is either a bare
  // number ("3", "9+") or an empty red dot.
  function isBadge(el) {
    if (el.querySelector('svg, img')) return false;
    // Text checks first, so labels like "Messages" never force a layout.
    const text = el.textContent.trim();
    const numeric = /^\d+\+?$/.test(text);
    if (text && !numeric) return false;
    const rect = el.getBoundingClientRect();
    if (!rect.width || rect.width > 32 || rect.height > 32) return false;
    return numeric || isReddish(root.getComputedStyle(el).backgroundColor);
  }

  function hideBadgesNear(el) {
    const host = el.closest('a, [role="link"], [role="button"]') || el.parentElement;
    if (!host || isPageRoot(host)) return;
    host.querySelectorAll('div, span').forEach(child => {
      if (!child.hasAttribute(HIDDEN_ATTR) && isBadge(child)) hide(child);
    });
  }

  const COUNT_RE = /^\d[\d,.\s]*[KMB]?$/i;
  function hideCountText(el) {
    el.querySelectorAll('span').forEach(span => {
      if (COUNT_RE.test(span.textContent.trim())) hideKeepSpace(span);
    });
    if (COUNT_RE.test(el.textContent.trim())) hideKeepSpace(el);
  }

  function onPath(rule) {
    return !rule.path || rule.path.test(location.pathname);
  }

  // In a tab bar, hide one tab and make sure another is selected. X uses
  // this to keep the home timeline on Following instead of For you. Each tab
  // element is clicked at most once, and at most three times per page visit,
  // so a site that redraws its tabs after the click can't cause a loop.
  const tabsClicked = new WeakSet();
  let tabClicksThisPage = 0;
  function preferTab(tablist, rule) {
    const tabs = Array.prototype.slice.call(tablist.querySelectorAll('[role="tab"]'));
    // A tab may carry its name twice, once for show (aria-hidden) and once
    // for screen readers. Read the name without the copy that is for show.
    const label = tab => {
      if (!tab.querySelector('[aria-hidden="true"]')) return tab.textContent.trim();
      const copy = tab.cloneNode(true);
      copy.querySelectorAll('[aria-hidden="true"]').forEach(el => el.remove());
      return copy.textContent.trim() || tab.textContent.trim();
    };
    const wanted = tabs.find(tab => label(tab) === rule.selectText);
    const unwanted = tabs.find(tab => label(tab) === rule.hideText);
    if (!wanted || !unwanted) return;
    hide(unwanted.closest('[role="presentation"]') || unwanted);
    if (wanted.getAttribute('aria-selected') !== 'true' && !tabsClicked.has(wanted) && tabClicksThisPage < 3) {
      tabsClicked.add(wanted);
      tabClicksThisPage++;
      markRedirectedFrom('tab:' + rule.hideText);
      wanted.click();
    }
  }

  // ── Actions ──

  // What a site's own actions may use.
  const HOOK_API = { hide, nthParent, parentContainer, isPageRoot };

  function applyAction(rule, el, textNode) {
    switch (rule.action) {
      case 'hide':
        hide(el);
        break;
      case 'hideClosestArticle':
        hide(el.closest('article'));
        break;
      case 'preferTab':
        preferTab(el, rule);
        break;
      case 'hideReel': {
        const post = el.closest('article');
        if (post) hide(post);
        else if (el.closest('main, [role="main"]')) hide(el);
        break;
      }
      case 'hideParent':
        hide(nthParent(el, rule.levels || 1));
        break;
      case 'hideParentContainer':
        hide(parentContainer(el));
        break;
      case 'hideCountText':
        hideCountText(el);
        break;
      case 'hideBadgesNear':
        hideBadgesNear(el);
        break;
      case 'replaceText':
        replaceText(el, textNode, rule.replacement);
        break;
      case 'cutoffFeed':
        // Hide this heading and every post after it, including posts that
        // load later. Posts before it are left alone.
        if (!el.closest('main, [role="main"]')) break;
        hide(feedItem(el) || parentContainer(el));
        cutoffs.push({ marker: el, filterId: rule.filterId, posts: new Set() });
        break;
      default: {
        // An action the site added in its hooks.js.
        const custom = site && site.actions && site.actions[rule.action];
        if (custom) custom(el, rule, HOOK_API, textNode);
      }
    }
  }

  function runRule(rule, el, textNode) {
    safe(() => withFilter(rule.filterId, () => applyAction(rule, el, textNode)));
  }

  function applyCutoffs() {
    cutoffs = cutoffs.filter(c => c.marker.isConnected && enabled[c.filterId]);
    if (!cutoffs.length) return;
    const posts = document.querySelectorAll('main article, [role="main"] article');
    for (const cutoff of cutoffs) {
      posts.forEach(post => {
        // 4 = Node.DOCUMENT_POSITION_FOLLOWING
        if (!post.hasAttribute(HIDDEN_ATTR) && (cutoff.marker.compareDocumentPosition(post) & 4)) {
          withFilter(cutoff.filterId, () => hide(post));
          cutoff.posts.add(post);
        }
      });
    }
  }

  // The heading of a cutoff changed in place: it may be a heading no longer.
  // The cutoff goes, and the posts it hid are shown and handed back to be
  // judged again. If the heading still says the same, it makes a new cutoff
  // in the same pass. (A heading taken off the page changes nothing: a site
  // drops what has scrolled away, and the posts after it stay hidden.)
  function dropCutoffsIn(el) {
    const freed = [];
    cutoffs = cutoffs.filter(cutoff => {
      if (!el.contains(cutoff.marker)) return true;
      cutoff.posts.forEach(post => {
        if (!post.isConnected || !post.hasAttribute(HIDDEN_ATTR)) return;
        reveal(post);
        forget(post);
        freed.push(post);
      });
      return false;
    });
    return freed;
  }

  // ── Filtering passes ──

  // Calls fn for rootEl and its descendants that match. With checkAncestor,
  // also for the nearest matching ancestor: a stories list that existed empty
  // starts matching ':has(canvas)' only when its avatars arrive.
  function eachMatch(rootEl, selector, fn, checkAncestor) {
    let self;
    let list;
    let ancestor = null;
    try {
      self = rootEl.matches(selector);
      list = rootEl.querySelectorAll(selector);
      if (checkAncestor && rootEl.parentElement) ancestor = rootEl.parentElement.closest(selector);
    } catch (e) {
      // Unsupported selector (e.g. :has() on an old WebView): skip this rule only.
      return;
    }
    if (self) fn(rootEl);
    list.forEach(fn);
    if (ancestor) fn(ancestor);
  }

  // One walk over the text nodes under rootEl, testing every enabled text rule.
  function walkText(rootEl) {
    let walker;
    try {
      walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    } catch (e) {
      return;
    }
    let node;
    while ((node = walker.nextNode())) {
      const raw = node.nodeValue;
      if (!raw || raw.length > MAX_TEXT_LENGTH) continue;
      const text = raw.trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el) continue;
      for (const rule of plan.textRules) {
        if (!matchesText(text, rule)) continue;
        if (!inContext(el, rule.context) || !onPath(rule)) continue;
        // Text replacements re-run when Instagram updates the number in place.
        // The replacement never matches again, so this can't loop.
        if (rule.action !== 'replaceText' && !firstTime(rule, el)) continue;
        runRule(rule, el, node);
      }
    }
  }

  function processRoot(node) {
    const rootEl = node && node.nodeType === 3 ? node.parentElement : node;
    if (!rootEl || rootEl.nodeType !== 1 || !rootEl.isConnected) return;
    if (rootEl.closest('[' + UI_ATTR + ']')) return;

    // Apply CSS selectors with inline styles too. A page CSP can block the
    // injected <style>, but it can't block inline styles set from script.
    for (const item of plan.css) {
      if (item.media && !mediaMatches(item.media)) continue;
      withFilter(item.filterId, () => eachMatch(rootEl, item.selector, hide, item.checkAncestor));
    }
    for (const rule of plan.selectorRules) {
      if (!onPath(rule)) continue;
      eachMatch(rootEl, rule.selector, el => {
        if (rule.context && !inContext(el, rule.context)) return;
        if (firstTime(rule, el)) runRule(rule, el);
      }, rule.checkAncestor);
    }
    // Badge hosts and tab bars are rechecked whenever something inside them
    // changes.
    for (const rule of plan.repeatRules) {
      if (!onPath(rule)) continue;
      eachMatch(rootEl, rule.selector, el => runRule(rule, el), true);
    }
    if (plan.textRules.length) walkText(rootEl);
  }

  function fullPass() {
    if (!document.body) return;
    processRoot(document.body);
    applyCutoffs();
  }

  // Only the nodes added since the last frame are scanned, so the cost stays
  // flat as the feed grows.
  function flush() {
    scheduled = false;
    safe(() => {
      if (fullPassPending) {
        fullPassPending = false;
        pending.clear();
        fullPass();
        unclipFeed();
        measureFeedTop();
        placeButtons();
        return;
      }
      const roots = new Set();
      pending.forEach(node => {
        const el = node.nodeType === 3 ? node.parentElement : node;
        if (!el || !el.isConnected) return;
        if (node.nodeType === 3 && pending.has(el)) return;
        for (let p = el.parentElement; p; p = p.parentElement) {
          if (pending.has(p)) return;
        }
        roots.add(el);
      });
      pending.clear();
      // A site reuses elements: the box that held an ad may hold a friend's
      // post a moment later. When the inside of something hidden changes, it
      // is shown and judged again from scratch.
      const judged = new Set();
      roots.forEach(el => {
        const hidden = el.closest('[' + HIDDEN_ATTR + ']');
        if (!hidden) { judged.add(el); return; }
        dropCutoffsIn(hidden).forEach(post => judged.add(post));
        reveal(hidden);
        forget(hidden);
        judged.add(hidden);
      });
      judged.forEach(el => { if (el.isConnected) processRoot(el); });
      applyCutoffs();
      unclipFeed();
      measureFeedTop();
      placeButtons();
    });
  }

  // Runs on the next frame, or after a short timer if frames are paused
  // (covered windows, headless browsers), whichever comes first.
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    const runOnce = () => {
      if (scheduled) flush();
    };
    const raf = root.requestAnimationFrame;
    if (typeof raf === 'function' && document.visibilityState !== 'hidden') raf.call(root, runOnce);
    setTimeout(runOnce, 100);
  }

  function requestFullPass() {
    fullPassPending = true;
    schedule();
  }

  function onMutations(mutations) {
    for (const m of mutations) {
      if (m.type === 'childList') {
        m.addedNodes.forEach(n => {
          if (n.nodeType === 1 || n.nodeType === 3) pending.add(n);
        });
      } else if (m.type === 'characterData') {
        pending.add(m.target);
      }
    }
    if (pending.size) schedule();
  }

  // Lets every rule look at el, and what is inside it, as if for the first time.
  function forget(el) {
    for (const set of seenSets) {
      set.delete(el);
      el.querySelectorAll('*').forEach(child => set.delete(child));
    }
  }

  function refresh() {
    revealAll();
    seen = new WeakMap();
    seenSets = [];
    cutoffs = [];
    fullPass();
    if (featureOn('stripTitleCount')) safe(stripTitle);
  }

  // Badges are rechecked when their content changes (see processRoot). This
  // slow sweep catches a red dot that appears through a class change alone.
  function sweepRepeatRules() {
    safe(() => {
      if (!document.body) return;
      for (const rule of plan.repeatRules) {
        if (!onPath(rule)) continue;
        eachMatch(document.body, rule.selector, el => runRule(rule, el));
      }
    });
  }

  function stripTitle() {
    const title = document.title;
    const clean = title.replace(/^\s*\(\d+\+?\)\s*/, '');
    if (clean !== title) document.title = clean;
  }

  // ── Media ──

  function pauseAllMedia() {
    safe(() => document.querySelectorAll('video, audio').forEach(m => safe(() => m.pause())));
  }

  function onPlay(e) {
    const media = e.target;
    if (!media || typeof media.pause !== 'function') return;
    if (shieldOn || limitShown || !foreground) {
      media.pause();
      return;
    }
    if (featureOn('pauseAutoplay') && !gestureAllowsPlay(media)) {
      media.pause();
    }
  }

  // A video may play right after a tap or key press, and only if the tap was
  // inside the same post. Liking a post and scrolling on doesn't count.
  function gestureAllowsPlay(media) {
    if (!lastGestureCanPlay || Date.now() - lastGesture > GESTURE_WINDOW_MS) return false;
    const target = lastGestureTarget;
    if (!target || !target.isConnected) return true;
    const scope = media.closest('article, [role="dialog"]');
    return scope ? scope.contains(target) : true;
  }

  // ── Toast ──

  // The engine's own buttons and messages follow the page: dark on a dark
  // page, light on a light one. The page's colour is its body's background;
  // where that says nothing, the device's own light or dark setting.
  const TONES = {
    dark: { background: 'rgba(38, 38, 38, 0.94)', color: '#ffffff', border: '1px solid rgba(255, 255, 255, 0.28)' },
    light: { background: 'rgba(255, 255, 255, 0.96)', color: '#0f1419', border: '1px solid rgba(0, 0, 0, 0.2)' },
  };
  let tone = 'dark';
  let toneMeasuredAt = 0;
  function measureTone() {
    const now = Date.now();
    if (now - toneMeasuredAt < 1000) return;
    toneMeasuredAt = now;
    let next = null;
    for (const el of [document.body, document.documentElement]) {
      const colour = el ? safe(() => getComputedStyle(el).backgroundColor) || '' : '';
      const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?/.exec(colour);
      if (!m) continue;
      const alpha = m[4] === undefined ? 1 : (/%$/.test(m[4]) ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
      if (!(alpha >= 0.5)) continue;
      next = 0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3] > 140 ? 'light' : 'dark';
      break;
    }
    if (!next) next = safe(() => root.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    tone = next;
  }
  function applyTone() {
    measureTone();
    for (const el of [skipEl, saveEl, backEl, toastEl]) {
      if (!el || el.getAttribute(TONE_ATTR) === tone) continue;
      el.setAttribute(TONE_ATTR, tone);
      Object.assign(el.style, TONES[tone]);
    }
  }

  // `action` puts one button in the message ({ label, onPress }), keeps it
  // up for `ms`, and calls `onGone` when the message goes or is replaced
  // without the button having been pressed.
  let toastGone = null;
  // Out of sight, and out of reach of the keyboard and screen readers too.
  function hideToast() {
    if (!toastEl) return;
    toastEl.style.opacity = '0';
    toastEl.style.visibility = 'hidden';
    toastEl.style.pointerEvents = 'none';
  }
  function showToast(message, action) {
    if (!message) return;
    const gone = toastGone;
    toastGone = null;
    if (gone) safe(gone);
    safe(() => {
      if (!toastEl || !toastEl.isConnected) {
        toastEl = makeEl('div', {
          position: 'fixed',
          // Centred by its margins: centring with a transform would cap its
          // width at half the screen and wrap short messages on a phone.
          left: '16px',
          right: '16px',
          bottom: '88px',
          width: 'fit-content',
          margin: '0 auto',
          zIndex: '2147483647',
          maxWidth: 'min(420px, calc(100vw - 32px))',
          boxSizing: 'border-box',
          padding: '10px 16px',
          borderRadius: '18px',
          border: '1px solid rgba(255, 255, 255, 0.28)',
          background: 'rgba(38, 38, 38, 0.94)',
          color: '#ffffff',
          font: '600 14px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
          pointerEvents: 'none',
          transition: 'opacity 0.2s, visibility 0.2s',
          opacity: '0',
          textAlign: 'center',
        });
        toastEl.setAttribute(UI_ATTR, 'toast');
        toastEl.setAttribute('role', 'status');
        document.documentElement.appendChild(toastEl);
      }
      // Said in Quiet Feed's name, so it isn't taken for the site's own message.
      // Above the Skip and Save buttons when they are showing, never over them.
      const buttonsTop = skipEl && skipEl.isConnected ? skipEl.getBoundingClientRect().top : 0;
      toastEl.style.bottom = buttonsTop > 0 ? Math.round(root.innerHeight - buttonsTop + 12) + 'px' : '88px';
      toastEl.textContent = 'Quiet Feed: ' + message;
      const pressable = !!(action && action.label);
      toastEl.style.pointerEvents = pressable ? 'auto' : 'none';
      if (pressable) {
        const button = makeEl('button', {
          marginLeft: '12px', padding: '4px 10px', border: '1px solid currentColor', borderRadius: '999px',
          background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer', touchAction: 'manipulation',
        }, action.label);
        button.type = 'button';
        button.setAttribute(UI_ATTR, 'toast-action');
        button.addEventListener('click', e => {
          e.stopPropagation();
          if (!byHand(e)) return;
          toastGone = null;
          clearTimeout(toastTimer);
          hideToast();
          safe(action.onPress);
        });
        toastEl.appendChild(button);
      }
      toastGone = (action && action.onGone) || null;
      applyTone();
      toastEl.style.visibility = 'visible';
      toastEl.style.opacity = '1';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        hideToast();
        const left = toastGone;
        toastGone = null;
        if (left) safe(left);
      }, (action && action.ms) || 2500);
    });
  }

  function showPendingToast() {
    const message = storageGet('sessionStorage', KEYS.toast);
    if (!message) return;
    storageRemove('sessionStorage', KEYS.toast);
    showToast(message);
  }

  // ── URL guard ──

  // Whether an address is the page the host let through, and if so whether
  // it is a single item (a post) or some other page.
  function passFor(pathname) {
    if (!pass || !site) return null;
    const keyOf = root.__INSTA_FILTER_STATE && root.__INSTA_FILTER_STATE.passKey;
    if (!keyOf) return null;
    const here = keyOf(site, pathname);
    return here.key === keyOf(site, pass.path).key ? here : null;
  }

  function findBlock(pathname) {
    // One post someone sent you is shown even where its kind is blocked.
    // Only a post: a link to a blocked section stays blocked, and so does
    // whatever the post leads on to.
    const through = passFor(pathname);
    if (through && through.item) return null;
    for (const entry of plan.blockRules) {
      if (entry.rule.path.test(pathname)) return entry;
    }
    return null;
  }

  function blockedMessage(hit) {
    return hit.filter.blockedMessage || hit.filter.label + ' is blocked';
  }

  // A site may prefer one version of its home feed (see `preferredFeed` in
  // registry.js): Instagram's Following feed, reached by a query string.
  function preferredFeed() {
    const feed = site && site.preferredFeed;
    return feed && featureOn(feed.feature) ? feed : null;
  }

  function homeUrl() {
    const feed = preferredFeed();
    if (feed) return feed.url;
    return site ? site.homePath : '/';
  }

  // True for the home feed's address when nobody has picked a version of it.
  function wantsPreferredFeed(pathname, search) {
    const feed = preferredFeed();
    return !!feed && pathname === feed.path && !feed.chosen.test(search || '');
  }

  function onPreferredFeed() {
    const feed = preferredFeed();
    return !!feed && location.pathname === feed.path && feed.active.test(location.search);
  }

  // While a blocked page is on screen, hide it and keep its media paused.
  function setShield(on) {
    if (on) {
      pauseAllMedia();
      if (!shieldOn && document.body) document.body.style.setProperty('visibility', 'hidden', 'important');
      shieldOn = true;
    } else if (shieldOn) {
      shieldOn = false;
      if (document.body) document.body.style.removeProperty('visibility');
    }
  }

  function recordBounce() {
    const now = Date.now();
    const times = readTimes('sessionStorage', KEYS.bounces).filter(t => now - t < 5000);
    times.push(now);
    storageSet('sessionStorage', KEYS.bounces, JSON.stringify(times));
    return times.length;
  }

  // When the engine moves you somewhere you didn't ask for, the page you land
  // on says so: <html data-ind-redirected-from="/reels/">. Other tools read
  // it to tell a redirect from a page you chose. noteRedirect() is called on
  // the page being left; the mark is put on the next page, by a fresh load or
  // by the next URL change, and goes when you move on from there.
  function noteRedirect(from) {
    // A second redirect in a row keeps the page you first asked for.
    storageSet('sessionStorage', KEYS.redirectedFrom, from || redirectedFrom || location.pathname);
  }

  // The engine can start before the page has an <html> element, so the mark
  // is remembered here and painted again once the page has started.
  let redirectedFrom = null;

  function paintRedirectMark() {
    const html = document.documentElement;
    if (!html) return;
    if (redirectedFrom) html.setAttribute(FROM_ATTR, redirectedFrom);
    else html.removeAttribute(FROM_ATTR);
  }

  function markRedirectedFrom(from) {
    redirectedFrom = from || null;
    paintRedirectMark();
  }

  function applyRedirectMark() {
    const from = storageGet('sessionStorage', KEYS.redirectedFrom);
    storageRemove('sessionStorage', KEYS.redirectedFrom);
    markRedirectedFrom(from);
  }

  function goTo(url, message) {
    if (message) storageSet('sessionStorage', KEYS.toast, message);
    noteRedirect();
    location.replace(url);
  }

  function canGoBackInApp() {
    // The Navigation API only lists same-origin entries, so canGoBack means
    // going back stays on Instagram.
    return !!safe(() => root.navigation && root.navigation.canGoBack === true);
  }

  function leaveBlockedPage(message) {
    if (recordBounce() > 3 || !lastAllowedUrl) {
      goTo(homeUrl(), message);
      return;
    }
    if (canGoBackInApp()) {
      const blockedHref = location.href;
      showToast(message);
      noteRedirect();
      history.back();
      setTimeout(() => {
        if (location.href === blockedHref) goTo(homeUrl(), message);
      }, 1500);
      return;
    }
    goTo(lastAllowedUrl, message);
  }

  // Guards each automatic redirect against a reload loop, in case Instagram
  // keeps undoing it (stripping the preferred feed's query, or sending the search
  // page back to Explore). After a few redirects nobody asked for, that
  // redirect stays off for the rest of the browsing session.
  function redirectAllowed(name) {
    if (!sessionPersists()) return false;
    if (redirectOff(name)) return false;
    const now = Date.now();
    // A loop runs with nobody touching the page, so a recent tap or key press
    // starts the count over.
    const userDriven = lastGesture && now - lastGesture < 5000;
    const times = userDriven ? [] :
      readTimes('sessionStorage', KEYS.redirectLog + name).filter(t => now - t < 30000);
    if (times.length >= 3) {
      storageSet('sessionStorage', KEYS.redirectOff + name, '1');
      return false;
    }
    times.push(now);
    storageSet('sessionStorage', KEYS.redirectLog + name, JSON.stringify(times));
    return true;
  }

  function redirectOff(name) {
    return !!storageGet('sessionStorage', KEYS.redirectOff + name);
  }

  // Returns true when it started navigating away from the current page.
  function guardUrl() {
    const hit = findBlock(location.pathname);
    if (hit) {
      pageState = 'blocked';
      setShield(true);
      if (hit.rule.narrowRedirect && isNarrow() && redirectAllowed('search')) {
        noteRedirect();
        location.replace(hit.rule.narrowRedirect);
      } else {
        leaveBlockedPage(blockedMessage(hit));
      }
      return true;
    }
    setShield(false);
    if (wantsPreferredFeed(location.pathname, location.search) && redirectAllowed('following')) {
      pageState = 'redirecting';
      noteRedirect();
      location.replace(preferredFeed().url);
      return true;
    }
    pageState = 'allowed';
    lastAllowedUrl = location.href;
    return false;
  }

  function checkUrl() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    tabClicksThisPage = 0;
    applyRedirectMark();
    if (guardUrl()) { updateFeedMode(); return; }
    updateFeedMode();
    // Rules can be for one address only; what they hid there is shown again
    // if the site kept the same elements for the new address.
    if (started) refresh();
    else requestFullPass();
    updateLimitOverlay();
  }

  // Blocked links are stopped before Instagram's router sees the click, so
  // the page you are on stays put.
  function onClick(e) {
    // Only real taps count as gestures. The engine's own clicks (preferTab)
    // must not unlock autoplay or reset the redirect loop guard.
    if (e.isTrusted) {
      lastGesture = Date.now();
      lastGestureTarget = e.target;
      lastGestureCanPlay = true;
    }
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target;
    const link = target && target.closest ? target.closest('a[href]') : null;
    if (!link) return;
    const url = safe(() => new URL(link.getAttribute('href'), location.href));
    const sameSite = !!url && url.origin === location.origin;
    const hit = sameSite ? findBlock(url.pathname) : null;
    // A link that is refused was not opened.
    if (e.isTrusted && pagedOn() && !hit) {
      const item = link.closest(plan.paged.item);
      if (item) item.setAttribute(ACTION_ATTR, 'open');
      // The post you open is the one to come back to.
      if (item) rememberPlace(item);
    }
    if (!sameSite) return;

    if (hit) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (hit.rule.narrowRedirect && isNarrow() && !redirectOff('search')) {
        noteRedirect(url.pathname);
        location.assign(hit.rule.narrowRedirect);
      } else {
        showToast(blockedMessage(hit));
      }
      return;
    }
    // If Instagram stopped honouring the Following feed, Home works normally.
    if (!redirectOff('following') && wantsPreferredFeed(url.pathname, url.search)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (onPreferredFeed()) root.scrollTo({ top: 0, behavior: 'smooth' });
      else {
        noteRedirect(url.pathname);
        location.assign(preferredFeed().url);
      }
    }
  }

  // A key is a sign someone is there (the redirect loop guard wants that),
  // but only Enter or Space on a control is a request to play. Scrolling
  // with the arrows, Space or Page Down must not start every video that
  // scrolls into view.
  // Keys for the paged feed, for a keyboard: → or J skips, ← or K goes
  // back, S saves, U takes a save back while Undo is offered. Never while
  // you are typing, and never with Ctrl, Alt, Cmd or Shift held.
  const TYPING = 'input, textarea, select, video, audio, [contenteditable=""], [contenteditable="true"], ' +
    '[role="textbox"], [role="slider"], [role="dialog"]';
  // Controls the arrow keys already move about in.
  const ARROWS = '[role="tablist"], [role="menu"], [role="listbox"], [role="radiogroup"]';
  function pagedKey(e) {
    if (!e || !e.key || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return false;
    if (!pagedOn() || limitShown || shieldOn) return false;
    const on = e.target;
    if (on && on.closest && on.closest(TYPING)) return false;
    if (/^Arrow/.test(e.key) && on && on.closest && on.closest(ARROWS)) return false;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const act = key === 'ArrowRight' || key === 'j' ? skipItem
      : key === 'ArrowLeft' || key === 'k' ? backItem
        : key === 's' && saveEl ? saveItem
          : key === 'u' && lastSaved ? undoSave
            : null;
    if (!act) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    act();
    return true;
  }

  function onKeydown(e) {
    // A key the page made up is nobody being there: it must not skip a post,
    // unlock autoplay or start the redirect loop count over.
    if (!byHand(e)) return;
    onUserMove(e);
    if (safe(() => pagedKey(e))) return;
    lastGesture = Date.now();
    const on = document.activeElement;
    const activates = e && (e.key === 'Enter' || e.key === ' ') && on && on !== document.body &&
      !!(on.closest && on.closest('button, a[href], [role="button"], video, audio, [tabindex]'));
    lastGestureCanPlay = !!activates;
    lastGestureTarget = activates ? on : null;
  }

  function onResize() {
    if (skipEl) { feedTopMeasuredAt = 0; feedBottomMeasuredAt = 0; measureFeedTop(); placeButtons(); }
    if (!plan.hasMediaCss) return;
    const narrow = isNarrow();
    if (narrow === lastNarrow) return;
    lastNarrow = narrow;
    refresh();
  }

  // ── Daily time limit ──

  function today() {
    const d = new Date();
    const pad = n => (n < 10 ? '0' : '') + n;
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  // Where today's count is kept. By default that is the site's own storage,
  // which the site can read and change: it could see how long you have been
  // there, clear the count, or run it up to lock you out. A host that has
  // somewhere the site can't reach (the extension does) hands it over with
  // setUsageStore: { read() -> text or null, write(text) }.
  let usageStore = null;
  function setUsageStore(store) {
    usageStore = store && typeof store.read === 'function' && typeof store.write === 'function' ? store : null;
    if (!usageStore) return;
    // A count kept in the site's storage by an earlier version is carried
    // over once, then removed. It is never read from there again.
    const old = readJson('localStorage', KEYS.usage, null);
    storageRemove('localStorage', KEYS.usage);
    // The site could have written that count itself, so only the time is
    // taken, never more than a day of it, and no extra minutes.
    if (old && old.date === today() && !safe(() => usageStore.read())) {
      const kept = cleanUsage(old);
      safe(() => usageStore.write(JSON.stringify({ date: kept.date, seconds: kept.seconds, extraMinutes: 0 })));
    }
  }

  // Today's count as stored, with anything that isn't a sane number put
  // right: a count can't be negative, or longer than a day.
  const DAY_SECONDS = 24 * 60 * 60;
  function cleanUsage(usage) {
    const within = (n, most) => (typeof n === 'number' && n > 0 ? Math.min(n, most) : 0);
    return { date: usage.date, seconds: within(usage.seconds, DAY_SECONDS), extraMinutes: Math.floor(within(usage.extraMinutes, DAY_SECONDS / 60)) };
  }

  function readUsage() {
    let usage = null;
    if (usageStore) usage = safe(() => JSON.parse(usageStore.read() || 'null')) || null;
    else usage = readJson('localStorage', KEYS.usage, null);
    if (!usage || usage.date !== today() || typeof usage.seconds !== 'number') return { date: today(), seconds: 0, extraMinutes: 0 };
    return cleanUsage(usage);
  }

  function writeUsage(usage) {
    const text = JSON.stringify(usage);
    if (usageStore) safe(() => usageStore.write(text));
    else storageSet('localStorage', KEYS.usage, text);
  }

  function flushUsage() {
    if (unsavedSeconds <= 0) return;
    const usage = readUsage();
    usage.seconds += unsavedSeconds;
    unsavedSeconds = 0;
    writeUsage(usage);
  }

  // Messages and account pages never count toward the limit.
  function isLimitExempt() {
    return !!(site && site.limitExempt && site.limitExempt.test(location.pathname));
  }

  // Minutes come from the setting on this site's time-limit filter.
  function limitMinutes() {
    for (const filter of filters) {
      if (filter.setting && (filter.features || []).indexOf('dailyLimit') !== -1) {
        return settings[filter.setting.key] || filter.setting.default;
      }
    }
    return 30;
  }

  function limitSeconds(usage) {
    return (limitMinutes() + (usage.extraMinutes || 0)) * 60;
  }

  function trackUsage() {
    const now = Date.now();
    const elapsed = lastTickAt ? Math.min((now - lastTickAt) / 1000, 5) : 0;
    lastTickAt = now;
    if (!featureOn('dailyLimit')) {
      unsavedSeconds = 0;
      hideLimit();
      return;
    }
    const visible = isOnScreen();
    if (visible && !limitShown && !isLimitExempt()) unsavedSeconds += elapsed;
    if (unsavedSeconds >= 5 || (!visible && unsavedSeconds > 0)) flushUsage();
    updateLimitOverlay();
  }

  function updateLimitOverlay() {
    if (!featureOn('dailyLimit') || isLimitExempt()) {
      hideLimit();
      return;
    }
    // A page opened from a link someone sent still shows; its time counts.
    if (limitUsedUp() && !passFor(location.pathname)) showLimit(readUsage());
    else hideLimit();
  }

  function limitUsedUp() {
    const usage = readUsage();
    return usage.seconds + unsavedSeconds >= limitSeconds(usage);
  }

  function minutesText(seconds) {
    // Whole minutes, rounded down, as the settings show them.
    const minutes = Math.max(1, Math.floor(seconds / 60));
    return minutes + (minutes === 1 ? ' minute' : ' minutes');
  }

  function makeButton(label, styles, onPress) {
    const button = makeEl('button', Object.assign({
      display: 'block',
      width: '100%',
      marginTop: '8px',
      minHeight: '48px',
      padding: '11px 16px',
      border: '0',
      borderRadius: '8px',
      fontSize: '14px',
      fontWeight: '600',
      fontFamily: 'inherit',
      cursor: 'pointer',
    }, styles), label);
    button.type = 'button';
    button.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      if (byHand(e)) onPress();
    });
    return button;
  }

  function buildLimitOverlay() {
    const dark = mediaMatches('(prefers-color-scheme: dark)');
    const fg = dark ? '#f5f5f5' : '#262626';
    const muted = dark ? '#a8a8a8' : '#737373';

    const wrap = makeEl('div', {
      position: 'fixed',
      top: '0',
      left: '0',
      right: '0',
      bottom: '0',
      zIndex: '2147483647',
      display: 'flex',
      justifyContent: 'center',
      // The card centres itself (margin: auto) so that on a short screen it
      // can be scrolled, not cut off.
      overflowY: 'auto',
      padding: '16px',
      boxSizing: 'border-box',
      // Nothing of the feed shows through.
      background: dark ? '#0f0f10' : '#fafafa',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    });
    wrap.setAttribute(UI_ATTR, 'limit');
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', 'Daily time limit reached');

    const card = makeEl('div', {
      width: '100%',
      maxWidth: '360px',
      margin: 'auto',
      boxSizing: 'border-box',
      padding: '28px 24px 20px',
      borderRadius: '16px',
      border: dark ? '1px solid rgba(255, 255, 255, 0.12)' : '1px solid rgba(0, 0, 0, 0.08)',
      background: dark ? '#262626' : '#ffffff',
      color: fg,
      textAlign: 'center',
      boxShadow: '0 8px 32px rgba(0, 0, 0, 0.18)',
    });
    const title = makeEl('div', { fontSize: '20px', fontWeight: '700', marginBottom: '8px' }, "Time's up for today");
    title.setAttribute('role', 'heading');
    title.setAttribute('aria-level', '2');
    card.tabIndex = -1;
    const body = makeEl('div', { fontSize: '14px', lineHeight: '1.45', color: muted, marginBottom: '16px' });
    body.setAttribute('data-ind-role', 'body');

    const openMessages = makeButton('Open messages', { background: '#0F766E', color: '#ffffff' }, () => {
      location.assign(site ? site.messagesPath : '/');
    });
    const moreTime = makeButton('5 more minutes', { background: 'transparent', color: fg }, () => {
      flushUsage();
      const usage = readUsage();
      usage.extraMinutes = (usage.extraMinutes || 0) + 5;
      // Far past the limit (the minutes were lowered mid-day), five more
      // would still leave the stop screen up. Count them from now instead.
      if (usage.seconds >= limitSeconds(usage)) {
        usage.extraMinutes = Math.floor(usage.seconds / 60) + 5 - limitMinutes();
      }
      writeUsage(usage);
      hideLimit();
    });

    card.appendChild(title);
    card.appendChild(body);
    // So nobody takes this for the site's own doing.
    const from = makeEl('div', { fontSize: '12px', lineHeight: '1.4', color: muted, marginTop: '14px' },
      'Set by Quiet Feed. You can change the limit in its settings.');
    from.setAttribute('data-ind-role', 'from');
    card.appendChild(openMessages);
    card.appendChild(moreTime);
    card.appendChild(from);
    wrap.appendChild(card);
    document.documentElement.appendChild(wrap);
    return wrap;
  }

  function showLimit(usage) {
    if (!document.body) return;
    if (!limitEl || !limitEl.isConnected) limitEl = buildLimitOverlay();
    const body = limitEl.querySelector('[data-ind-role="body"]');
    if (body) {
      body.textContent = "You've spent " + minutesText(usage.seconds + unsavedSeconds) +
        ' on ' + (site ? site.label : 'this site') + ' today. Your messages are still open. The count starts again at midnight.';
    }
    if (!limitShown) {
      limitShown = true;
      remember(document.documentElement, 'overflow');
      document.documentElement.style.setProperty('overflow', 'hidden', 'important');
      // The page behind can't be reached by keyboard or screen reader. The
      // stop screen sits on <html>, outside <body>, so it stays usable.
      limitMadeInert = !document.body.inert;
      if (limitMadeInert) document.body.inert = true;
      const first = limitEl.querySelector('button');
      if (first) safe(() => first.focus({ preventScroll: true }));
      placeButtons();
      pauseAllMedia();
    }
  }

  function hideLimit() {
    if (limitEl) {
      limitEl.remove();
      limitEl = null;
    }
    if (limitShown) {
      limitShown = false;
      const html = document.documentElement;
      const was = (siteInline.get(html) || {}).overflow;
      if (was && was[0]) html.style.setProperty('overflow', was[0], was[1]);
      else html.style.removeProperty('overflow');
      siteInline.delete(html);
      if (limitMadeInert && document.body) document.body.inert = false;
      limitMadeInert = false;
      placeButtons();
    }
  }

  // ── Inspection ──

  function engineState() {
    if (!filters.length) return 'idle';
    return started ? 'running' : 'waiting';
  }

  function limitState() {
    if (!featureOn('dailyLimit')) return 'off';
    if (limitShown) return 'reached';
    if (isLimitExempt()) return 'exempt';
    if (passFor(location.pathname) && limitUsedUp()) return 'passed';
    return isOnScreen() ? 'counting' : 'paused';
  }

  function redirectState(name) {
    if (redirectOff(name)) return 'tripped';
    return sessionPersists() ? 'on' : 'unavailable';
  }

  // A plain-data snapshot of every state machine in the engine. Safe to call
  // at any time, including before initFilters and after destroyFilters.
  function inspect() {
    const counts = {};
    let hiddenTotal = 0;
    safe(() => document.querySelectorAll('[' + HIDDEN_ATTR + ']').forEach(el => {
      // Something inside an already hidden block isn't a second thing hidden.
      if (el.parentElement && el.parentElement.closest('[' + HIDDEN_ATTR + ']')) return;
      const id = el.getAttribute(HIDDEN_ATTR);
      counts[id] = (counts[id] || 0) + 1;
      hiddenTotal++;
    }));

    const filterStates = {};
    for (const filter of filters) {
      filterStates[filter.id] = { enabled: !!enabled[filter.id], hidden: counts[filter.id] || 0 };
    }

    const limit = { state: limitState() };
    if (limit.state !== 'off') {
      const usage = readUsage();
      limit.usedSeconds = Math.round(usage.seconds + unsavedSeconds);
      limit.allowedSeconds = limitSeconds(usage);
      limit.extraMinutes = usage.extraMinutes || 0;
    }

    const redirects = {};
    if (preferredFeed()) redirects.following = redirectState('following');
    if (plan.blockRules.some(entry => entry.rule.narrowRedirect)) redirects.search = redirectState('search');

    return {
      version: 1,
      site: site && filters.length ? site.id : null,
      path: location.pathname,
      engine: engineState(),
      page: filters.length ? pageState : 'allowed',
      layout: isNarrow() ? 'narrow' : 'wide',
      foreground,
      limit,
      redirects,
      redirectedFrom,
      pass: !pass || !filters.length ? 'none' : passFor(location.pathname) ? 'here' : 'elsewhere',
      feedMode: filters.length && pagedOn() ? 'paged' : 'normal',
      feedEnd: filters.length && pagedOn() ? feedEnd : 'open',
      backTo: filters.length && pagedOn() ? safe(() => { const items = pagedItems(); return backTarget(items, currentItem(items)); }) || 'none' : 'none',
      feedPlace: filters.length ? feedPlace : 'none',
      saveTo: saver ? 'host' : 'site',
      lastSave: lastSave ? { host: lastSave.host, site: lastSave.site, undo: lastSave.undo } : null,
      uiTone: tone,
      usageKept: usageStore ? 'host' : 'page',
      hiddenTotal,
      filters: filterStates,
    };
  }

  function isOnScreen() {
    return foreground && document.visibilityState !== 'hidden';
  }

  // Time on a covered page doesn't count toward the limit, and nothing on
  // it may start playing.
  function setForeground(on) {
    on = !!on;
    if (on === foreground) return;
    foreground = on;
    if (on) {
      lastTickAt = Date.now();
    } else {
      flushUsage();
      pauseAllMedia();
    }
  }

  // The host says this page was opened from a link someone sent (null: no
  // such page). That one page is shown even if a filter blocks its kind or
  // today's limit is used up. A page judged before the host said so is
  // judged again.
  function setPass(pathname) {
    const next = typeof pathname === 'string' && pathname.charAt(0) === '/' ? { path: pathname.slice(0, 500) } : null;
    if ((pass && pass.path) === (next && next.path)) return;
    pass = next;
    if (!filters.length || !listening) return;
    if (!guardUrl()) updateLimitOverlay();
  }

  function onVisibility() {
    if (document.visibilityState === 'hidden') flushUsage();
    else lastTickAt = Date.now();
  }

  // ── Lifecycle ──

  function listen() {
    if (listening) return;
    listening = true;
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeydown, true);
    document.addEventListener('play', onPlay, true);
    document.addEventListener('visibilitychange', onVisibility);
    root.addEventListener('popstate', checkUrl);
    root.addEventListener('resize', onResize);
    root.addEventListener('scroll', onScroll, { passive: true });
    for (const type of ['touchstart', 'wheel', 'pointerdown']) root.addEventListener(type, onUserMove, { capture: true, passive: true });
    safe(() => root.navigation.addEventListener('currententrychange', checkUrl));
  }

  function unlisten() {
    if (!listening) return;
    listening = false;
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeydown, true);
    document.removeEventListener('play', onPlay, true);
    document.removeEventListener('visibilitychange', onVisibility);
    root.removeEventListener('popstate', checkUrl);
    root.removeEventListener('resize', onResize);
    root.removeEventListener('scroll', onScroll);
    for (const type of ['touchstart', 'wheel', 'pointerdown']) root.removeEventListener(type, onUserMove, true);
    safe(() => root.navigation.removeEventListener('currententrychange', checkUrl));
  }

  function tick() {
    tickCount++;
    if (featureOn('stripTitleCount')) safe(stripTitle);
    if (tickCount % 5 === 0) sweepRepeatRules();
    safe(trackUsage);
  }

  function start() {
    startPending = false;
    if (started || !document.body) return;
    started = true;
    // An engine started before the page had an <html> element couldn't add
    // its stylesheet then.
    if (!styleEl || !styleEl.isConnected) injectCSS();
    paintRedirectMark();
    updateFeedMode();
    lastNarrow = isNarrow();
    lastTickAt = Date.now();

    observer = new MutationObserver(onMutations);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    // The <title> changes on navigation and carries the unread count.
    headObserver = new MutationObserver(() => {
      if (featureOn('stripTitleCount')) safe(stripTitle);
      checkUrl();
    });
    if (document.head) {
      headObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
    }

    fullPass();
    if (featureOn('stripTitleCount')) safe(stripTitle);
    showPendingToast();
    updateLimitOverlay();

    // Instagram is a single-page app and the extension's isolated world can't
    // hook history.pushState, so the URL is polled. It's a string compare.
    urlTimer = setInterval(checkUrl, 250);
    tickTimer = setInterval(tick, 1000);
  }

  // ── Public API ──

  function initFilters(filterDefs, enabledMap, settingsMap) {
    if (filters.length) {
      updateFilters(enabledMap, settingsMap);
      return;
    }
    if (!root.__INSTA_FILTER_STATE) {
      console.warn('[Quiet Feed] filters.js must load before injector.js; skipping.');
      return;
    }
    // Run only the filters for the site this page belongs to.
    site = root.__INSTA_FILTER_STATE.siteForHost(location.hostname);
    if (!site) return;
    // A list handed in without site names belongs to the first site.
    const firstSite = (root.__INSTA_FILTER_STATE.SITES[0] || {}).id;
    filters = (Array.isArray(filterDefs) ? filterDefs : []).filter(f => (f.site || firstSite) === site.id);
    if (!filters.length) return;
    applyState(enabledMap, settingsMap);
    listen();
    injectCSS();
    lastHref = location.href;
    applyRedirectMark();
    if (guardUrl()) return;
    if (document.body) start();
    else {
      startPending = true;
      document.addEventListener('DOMContentLoaded', start, { once: true });
    }
  }

  function updateFilters(enabledMap, settingsMap) {
    if (!filters.length) return;
    const before = stateKey();
    const wasPaged = !!plan.paged;
    const autoplayWasBlocked = featureOn('pauseAutoplay');
    applyState(enabledMap, settingsMap);
    // The mobile app starts the engine twice per page load with the same
    // settings. Nothing changed, so there is nothing to redo.
    if (stateKey() === before) return;
    // Switched on just now: say once what the buttons do, the next time the
    // paged feed is on screen. Nothing is kept to remember it was said; a
    // page that loads with the mode already on says nothing.
    if (!wasPaged && plan.paged) hintPending = true;
    if (!plan.paged) hintPending = false;
    injectCSS();
    refresh();
    if (featureOn('pauseAutoplay') && !autoplayWasBlocked) pauseAllMedia();
    lastHref = location.href;
    if (guardUrl()) { updateFeedMode(); return; }
    updateFeedMode();
    updateLimitOverlay();
  }

  function destroyFilters() {
    if (startPending) {
      startPending = false;
      document.removeEventListener('DOMContentLoaded', start);
    }
    if (observer) observer.disconnect();
    if (headObserver) headObserver.disconnect();
    clearInterval(urlTimer);
    clearInterval(tickTimer);
    flushUsage();
    unlisten();
    if (styleEl) styleEl.remove();
    revealAll();
    hideLimit();
    setShield(false);
    markRedirectedFrom(null);
    plan = emptyPlan();
    updateFeedMode();
    safe(() => document.querySelectorAll('[' + ACTION_ATTR + ']').forEach(el => el.removeAttribute(ACTION_ATTR)));
    if (toastEl) toastEl.remove();
    clearTimeout(feedEndTimer);
    feedEnd = 'open';
    lastSaved = null;
    toastGone = null;
    hintPending = false;
    stopReturning('none');
    place = null;
    feedPlace = 'none';
    pagedWas = false;
    observer = null;
    headObserver = null;
    styleEl = null;
    toastEl = null;
    started = false;
    foreground = true;
    pageState = 'allowed';
    filters = [];
    plan = emptyPlan();
    seen = new WeakMap();
    cutoffs = [];
  }

  const api = { initFilters, updateFilters, destroyFilters, notify: showToast, inspect, noteSaved, setForeground, setPass, setSaver, setUsageStore };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.__INSTA_INJECTOR = api;
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof self !== 'undefined' ? self
  : typeof window !== 'undefined' ? window
  : undefined);
