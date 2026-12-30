/**
 * What the helper knows about each site, and every decision it makes.
 *
 * The helper has no script inside any page. All it ever sees of a tab is its
 * address, so everything here works from an address, the settings and the
 * clock. The functions are plain (no browser calls), so the tests can run
 * them directly.
 */
(function (root) {
  'use strict';

  const SITES = {
    instagram: {
      label: 'Instagram',
      hosts: ['www.instagram.com', 'instagram.com'],
      // Written for the browser's own rule engine, which has no lookahead.
      hostPattern: '^https?://(?:www\\.)?instagram\\.com',
      home: 'https://www.instagram.com/',
      messages: 'https://www.instagram.com/direct/inbox/',
      // Messages, account pages and the pages Instagram uses to sign you in
      // or check it is you. Time there never counts, they stay open after the
      // time limit, and nothing under them is ever turned away.
      exempt: /^\/(direct|accounts|challenge|oauth|auth_platform|two_factor|consent)(\/|$)/i,
      exemptPattern: '/(?:direct|accounts|challenge|oauth|auth_platform|two_factor|consent)(?:[/?#]|$)',
      blocks: [
        {
          option: 'blockReels',
          label: 'Block Reels pages',
          note: 'The Reels page, single reels (also one opened from a message) and the Reels tab of a profile',
          what: 'Reels are blocked',
          paths: [/^\/reels?(\/|$)/i],
          patterns: ['/reels?(?:[/?#]|$)'],
        },
        {
          // A profile's Reels tab, or a reel under a profile's name: back to
          // the profile, not to the feed.
          option: 'blockReels',
          what: 'Reels are blocked',
          paths: [/^\/([^/]+)\/reels\/?$/i, /^\/([^/]+)\/reel\/[^/]+\/?$/i],
          patterns: ['/([^/?#]+)/reels/?(?:[?#].*)?$', '/([^/?#]+)/reel/[^/?#]+/?(?:[?#].*)?$'],
          to: 'https://www.instagram.com/\\1/',
        },
        {
          option: 'blockExplore',
          label: 'Block Explore pages',
          note: 'The Explore grid, and hashtag, place and keyword pages. Account search stays',
          what: 'Explore is blocked',
          paths: [/^\/explore(\/|$)/i],
          patterns: ['/explore(?:[/?#]|$)'],
          // In a narrow window Instagram's search button leads to /explore/.
          // Pressed there, it opens the search page, which stays open.
          narrow: { path: /^\/explore\/?$/i, to: 'https://www.instagram.com/explore/search/' },
          except: [/^\/explore\/search\/?$/i],
          exceptPatterns: ['/explore/search/?(?:[?#].*)?$'],
        },
      ],
      following: {
        option: 'followingFeed',
        label: 'Open the Following feed',
        note: 'Moves Instagram\'s home page on to the feed of accounts you follow',
        // Home with nothing after it. An address that already picks a feed is
        // left alone. This has no page-load rule on purpose: if the site ever
        // answered the Following address by sending the browser back home, a
        // rule would send it round for ever. The helper sees the address
        // instead, and gives up after two tries (background.js).
        path: /^\/$/,
        to: 'https://www.instagram.com/?variant=following',
      },
    },
    x: {
      label: 'X',
      hosts: ['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'],
      hostPattern: '^https?://(?:(?:www|mobile)\\.)?(?:x|twitter)\\.com',
      home: 'https://x.com/home',
      messages: 'https://x.com/messages',
      exempt: /^\/(messages|settings|login|logout|account|oauth|i\/flow|i\/chat|i\/oauth2)(\/|$)/i,
      exemptPattern: '/(?:messages|settings|login|logout|account|oauth|i/flow|i/chat|i/oauth2)(?:[/?#]|$)',
      blocks: [
        {
          option: 'blockTrends',
          label: 'Block trending pages',
          note: 'The trending tabs of Explore. Its first page, with the search box, stays',
          what: 'Trends are blocked',
          paths: [/^\/explore\/tabs\//i, /^\/i\/trends/i],
          patterns: ['/explore/tabs/', '/i/trends'],
        },
      ],
    },
  };

  const MINUTE_CHOICES = [10, 15, 20, 30, 45, 60, 90];

  // Everything is off until the person turns it on.
  const DEFAULTS = {
    instagram: { blockReels: false, blockExplore: false, followingFeed: false, limit: false, limitMinutes: 30 },
    x: { blockTrends: false, limit: false, limitMinutes: 30 },
  };

  /** Settings as stored, with anything missing or odd replaced by its default. */
  function withDefaults(stored) {
    const out = {};
    for (const id of Object.keys(DEFAULTS)) {
      const have = (stored && typeof stored[id] === 'object' && stored[id]) || {};
      out[id] = {};
      for (const [key, value] of Object.entries(DEFAULTS[id])) {
        if (key === 'limitMinutes') out[id][key] = MINUTE_CHOICES.includes(have[key]) ? have[key] : value;
        else out[id][key] = typeof have[key] === 'boolean' ? have[key] : value;
      }
    }
    return out;
  }

  /** The site an address belongs to, or null. */
  function siteOf(url) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    // The browser's own rules know only the usual port.
    if (u.port) return null;
    for (const id of Object.keys(SITES)) if (SITES[id].hosts.includes(u.hostname)) return id;
    return null;
  }

  /** The local day, as 2026-12-30. The limit starts again at local midnight. */
  function dayKey(ms) {
    const d = new Date(ms);
    const two = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  }

  /** Usage as stored, emptied if it is from another day or is not in shape. */
  function usageFor(stored, now) {
    const day = dayKey(now);
    const seconds = {};
    const fresh = stored && stored.day === day && stored.seconds;
    for (const id of Object.keys(SITES)) {
      const n = fresh ? Number(stored.seconds[id]) : 0;
      seconds[id] = Number.isFinite(n) && n > 0 ? n : 0;
    }
    return { day, seconds };
  }

  function overLimit(id, settings, usage) {
    return !!settings[id].limit && usage.seconds[id] >= settings[id].limitMinutes * 60;
  }

  /**
   * What to do about an address. One of:
   *   { site: null }                          not one of our sites
   *   { site, kind: 'ok', counts }            leave it (`exempt` if it is a page never touched)
   *   { site, kind: 'limit' }                 the day's time is used up
   *   { site, kind: 'block', what, to }       a blocked page; `to` is where to go if going back fails;
   *                                           `narrowTo` is where to go instead in a narrow window
   *   { site, kind: 'following', to, counts } home, to be sent to the Following feed
   * `counts` says whether time spent at this address counts towards the limit.
   */
  function decide(url, settings, usage) {
    const id = siteOf(url);
    if (!id) return { site: null };
    const site = SITES[id];
    const u = new URL(url);
    const path = u.pathname;
    if (site.exempt.test(path)) return { site: id, kind: 'ok', counts: false, exempt: true };
    if (overLimit(id, settings, usage)) return { site: id, kind: 'limit' };
    const counts = !!settings[id].limit;
    for (const block of site.blocks) {
      if (!settings[id][block.option]) continue;
      if ((block.except || []).some(re => re.test(path))) continue;
      for (const re of block.paths) {
        const m = re.exec(path);
        if (!m) continue;
        const to = block.to ? block.to.replace('\\1', () => m[1]) : site.home;
        const verdict = { site: id, kind: 'block', what: block.what, to };
        if (block.narrow && block.narrow.path.test(path)) verdict.narrowTo = block.narrow.to;
        return verdict;
      }
    }
    const f = site.following;
    if (f && settings[id][f.option] && f.path.test(path) && !u.search) {
      return { site: id, kind: 'following', to: f.to, counts };
    }
    return { site: id, kind: 'ok', counts };
  }

  /**
   * The browser's own rules for page loads, made from the settings: they act
   * before a page is asked for, also while the helper is asleep. `stopped`
   * lists the sites whose time is used up.
   */
  function pageLoadRules(settings, stopped) {
    const rules = [];
    let id = 1;
    // Capital letters make no difference, here or in decide().
    const add = (priority, action, regexFilter) => rules.push({
      id: id++, priority, action, condition: { regexFilter, isUrlFilterCaseSensitive: false, resourceTypes: ['main_frame'] },
    });
    for (const [siteId, site] of Object.entries(SITES)) {
      const on = settings[siteId];
      // Nothing under messages, account or sign-in pages is ever turned away.
      if (site.blocks.some(block => on[block.option])) add(3, { type: 'allow' }, site.hostPattern + site.exemptPattern);
      for (const block of site.blocks) {
        if (!on[block.option]) continue;
        for (const pattern of block.patterns) {
          const redirect = block.to ? { regexSubstitution: block.to } : { url: site.home };
          add(1, { type: 'redirect', redirect }, site.hostPattern + pattern);
        }
        for (const pattern of block.exceptPatterns || []) add(2, { type: 'allow' }, site.hostPattern + pattern);
      }
      if (stopped.includes(siteId)) {
        // Nothing of the site is fetched once the time is up; the helper then
        // shows its own page in that tab. Messages and account pages still load.
        add(10, { type: 'block' }, site.hostPattern + '(?:[/?#]|$)');
        add(11, { type: 'allow' }, site.hostPattern + site.exemptPattern);
      }
    }
    return rules;
  }

  /**
   * Time: given what was being counted and for how long, the new usage.
   * `counting` is { site, since } or null. A gap longer than `cap` (the
   * computer slept, the helper was stopped) counts as `cap` only.
   */
  function addTime(usage, counting, now, capSeconds) {
    if (!counting || !SITES[counting.site]) return usage;
    const gap = (now - counting.since) / 1000;
    if (!(gap > 0)) return usage;
    const seconds = Object.assign({}, usage.seconds);
    seconds[counting.site] += Math.min(gap, capSeconds);
    return { day: usage.day, seconds };
  }

  const api = { SITES, DEFAULTS, MINUTE_CHOICES, withDefaults, siteOf, dayKey, usageFor, overLimit, decide, pageLoadRules, addTime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QuietFeedHelper = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
