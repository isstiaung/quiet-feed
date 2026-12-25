/**
 * The list of sites and filters. Each site adds itself from sites/<id>/site.js
 * (and, optionally, sites/<id>/hooks.js).
 *
 * `npm run sync` joins this file and every site folder into the one
 * filters.js that the extension and the app load. Nothing here names a site.
 *
 * A site definition:
 *   id            folder name
 *   order         where it sits in menus (lower first)
 *   label         name shown to people
 *   origin        where the mobile app loads the site from
 *   hosts         hostnames the site is served from
 *   matches       extension match patterns for those hostnames
 *   homePath      where "home" is, used when leaving a blocked page
 *   messagesPath  where the time-limit screen's "Open messages" goes
 *   limitExempt   paths that never count toward the daily limit
 *   preferredFeed optional. A version of the home feed to open instead of
 *                 the default, while the filter with `feature` is on:
 *                 { feature, path, url, chosen, active }. `chosen` matches a
 *                 query string in which some version was picked; `active`
 *                 matches the preferred one.
 *   linkItems     optional. RegExps tested against a path; the first group
 *                 is the site's id for the one item (a post) that address
 *                 shows. Used for a page the app opened from a link someone
 *                 sent (see passKey below and setPass in the engine): the
 *                 same item counts under any of its addresses, and only an
 *                 item is let through a filter that blocks its kind.
 *   linkDrop      optional. A RegExp for the names of query parameters that
 *                 only say who shared a link; the app leaves them off.
 *   filters       the filters below
 *
 * Fields on each filter:
 *   css              Selectors hidden with display:none. A string, or
 *                    { selector, media } to apply only under a media query.
 *   js.textMatchers  { text, exact?, context?, action, ... } tested against
 *                    short text nodes. text is a string, array or RegExp.
 *   js.selectors     { selector, action, repeat? }. repeat rules re-run
 *                    every second instead of once per element.
 *   block            { path: RegExp, narrowRedirect? } URL paths this filter
 *                    refuses to show. narrowRedirect is used on phone layouts.
 *   blockedMessage   Toast shown when a blocked page or link is stopped.
 *   features         Named behaviours implemented in injector.js.
 *   setting          One numeric option shown under the toggle.
 *   group            optional. Where the filter sits in the settings list:
 *                    'hide' (the default) for things taken off the page,
 *                    'feed' for how the feed behaves, 'time' for limits.
 *   kind             optional. What the filter hides, when that is a feed
 *                    item, in the vocabulary shared with Rot Report (KINDS
 *                    below): 'ad', 'reel', 'suggested_post' and so on.
 *                    Leave it out for filters that hide navigation, counts
 *                    or badges.
 *   paged            { item, stretch?, path?, save?, saved?, link?, linkPath?, linkId? } for a "one at a time"
 *                    filter: the selector for one feed item, and the paths
 *                    the mode applies on. `save` is the site's own save
 *                    control inside an item, which the Save button presses;
 *                    `saved` matches inside an item that is saved already.
 *                    Without `save` there is no Save button. `link` is a
 *                    selector, or a list tried in order, for a link to the
 *                    item's own page; `linkPath` is a RegExp that keeps the
 *                    part of that link's path which is the item's address,
 *                    and `linkId` a RegExp whose first group is the site's
 *                    id for the item in that path. A host that keeps saves
 *                    itself is given both (see setSaver in the engine).
 *
 * Rules in js.selectors and js.textMatchers may also take `path`, a RegExp
 * the page's pathname must match for the rule to act. Their `action` is one
 * of the engine's (see applyAction in injector.js) or one the site adds in
 * its hooks.js.
 */

(function (root) {
  'use strict';

  // Feed item kinds, shared with Rot Report (its spec/kinds.md).
  const KINDS = ['post', 'reply', 'quote', 'repost', 'suggested_post', 'suggested_account',
    'ad', 'reel', 'story', 'video', 'link', 'job', 'comment', 'other'];

  // Sections of the settings list, in the order they are shown.
  const GROUPS = [
    { id: 'hide', label: 'On the page' },
    { id: 'feed', label: 'Your feed' },
    { id: 'time', label: 'Time' },
  ];

  const SITES = [];
  const FILTERS = [];
  const rank = id => SITES.findIndex(site => site.id === id);

  function defineSite(definition) {
    const site = Object.assign({ order: 100, actions: {} }, definition);
    const filters = site.filters || [];
    delete site.filters;
    SITES.push(site);
    SITES.sort((a, b) => a.order - b.order);
    for (const filter of filters) {
      if (filter.kind && KINDS.indexOf(filter.kind) < 0) {
        throw new Error('filter ' + filter.id + ' has an unknown kind: ' + filter.kind);
      }
      if (filter.group && !GROUPS.some(g => g.id === filter.group)) {
        throw new Error('filter ' + filter.id + ' has an unknown group: ' + filter.group);
      }
      FILTERS.push(Object.assign({ group: 'hide' }, filter, { site: site.id }));
    }
    // Filters stay grouped by site, in site order.
    FILTERS.sort((a, b) => rank(a.site) - rank(b.site));
  }

  function defineHooks(siteId, hooks) {
    const site = SITES.find(s => s.id === siteId);
    if (!site) throw new Error('hooks for an unknown site: ' + siteId);
    Object.assign(site.actions, (hooks && hooks.actions) || {});
  }

  // A filter list handed in without site names belongs to the first site.
  const siteOf = filter => filter.site || (SITES[0] && SITES[0].id);

  function siteForHost(hostname) {
    return SITES.find(site => site.hosts.test(hostname || '')) || null;
  }

  // What makes two addresses the same page, for a page let through because
  // it was opened from a link someone sent. Where the site names an item in
  // the path, that id, so a post counts under any of its addresses. Anywhere
  // else, the path itself.
  function passKey(site, pathname) {
    const path = String(pathname || '/');
    const items = (site && site.linkItems) || [];
    for (let i = 0; i < items.length; i++) {
      const found = items[i].exec(path);
      if (found && found[1]) return { key: 'item:' + found[1], item: true };
    }
    return { key: 'path:' + (path.replace(/\/+$/, '') || '/'), item: false };
  }

  // How stored choices become the active state. The engine, the popup, the
  // background worker and the mobile app all call these, so they always agree.

  function resolveEnabled(stored, list) {
    const filters = list || FILTERS;
    const saved = stored && typeof stored === 'object' ? stored : {};
    // Someone who switched every filter for a site off keeps that site's
    // filters added later off too. Only a saved map covering most of the
    // site's filters counts, so a partial update such as { ads: false } still
    // means "defaults for the rest". Each site is judged on its own.
    const allOffBySite = {};
    for (const siteId of new Set(filters.map(f => siteOf(f)))) {
      const own = filters.filter(f => (siteOf(f)) === siteId);
      const values = own.map(f => saved[f.id]).filter(v => typeof v === 'boolean');
      allOffBySite[siteId] = values.length >= Math.ceil(own.length / 2) && values.every(v => v === false);
    }
    const map = {};
    for (const filter of filters) {
      const value = saved[filter.id];
      const allOff = allOffBySite[siteOf(filter)];
      map[filter.id] = typeof value === 'boolean' ? value : (allOff ? false : !!filter.defaultEnabled);
    }
    return map;
  }

  function resolveSettings(stored, list) {
    const filters = list || FILTERS;
    const saved = stored && typeof stored === 'object' ? stored : {};
    const map = {};
    for (const filter of filters) {
      if (!filter.setting) continue;
      const value = Number(saved[filter.setting.key]);
      map[filter.setting.key] = Number.isFinite(value) && value > 0 ? value : filter.setting.default;
    }
    return map;
  }

  // Export for Node (sync script), Metro (mobile app), extension pages,
  // service workers and WebViews.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FILTERS, SITES, KINDS, GROUPS, siteForHost, passKey, resolveEnabled, resolveSettings };
  }
  if (root) {
    root.__QUIET_FEED = { defineSite, defineHooks };
    root.__INSTA_FILTERS = FILTERS;
    root.__INSTA_FILTER_STATE = { resolveEnabled, resolveSettings, siteForHost, passKey, SITES, GROUPS };
  }
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof self !== 'undefined' ? self
  : typeof window !== 'undefined' ? window
  : undefined);
