import {
  FILTERS as SHARED_FILTERS,
  FilterDefinition,
  SITES as SHARED_SITES,
  SiteDefinition,
  passKey,
  resolveEnabled,
  resolveSettings,
  siteForHost,
} from '../generated/filters';

/**
 * Sites, filters and their default rules come from /shared and /sites, joined
 * here by scripts/sync-shared.js. The app keeps no list or default logic of
 * its own.
 */
export type FilterRule = FilterDefinition;
export type Site = SiteDefinition;
export type EnabledMap = Record<string, boolean>;
export type SettingsMap = Record<string, number>;

export const FILTERS: FilterRule[] = SHARED_FILTERS;
export const SITES: Site[] = SHARED_SITES;

export function filtersForSite(siteId: string): FilterRule[] {
  return FILTERS.filter(f => f.site === siteId);
}

export function getDefaults(): EnabledMap {
  return resolveEnabled(null);
}

/** Stored choices with defaults filled in for filters added since they were saved. */
export function withDefaults(stored?: Record<string, unknown> | null): EnabledMap {
  return resolveEnabled(stored);
}

export function getSettingDefaults(): SettingsMap {
  return resolveSettings(null);
}

export function withSettingDefaults(stored?: Record<string, unknown> | null): SettingsMap {
  return resolveSettings(stored);
}

function siteById(siteId: string): Site {
  const site = SITES.find(s => s.id === siteId);
  if (!site) throw new Error(`Unknown site ${siteId}`);
  return site;
}

/**
 * Where a site's WebView starts: Instagram's Following feed when that filter
 * is on, otherwise the site's home page.
 */
export function startUrl(siteId: string, enabledMap: EnabledMap): string {
  const site = siteById(siteId);
  const feed = site.preferredFeed;
  const preferred = !!feed && filtersForSite(siteId).some(
    f => enabledMap[f.id] && f.features?.includes(feed.feature),
  );
  return site.origin + (preferred && feed ? feed.url : site.homePath);
}

// Rules with a phone-layout redirect are left to the injected engine, which
// sends Instagram's /explore/ to the search page instead of refusing it.
const BLOCK_RULES = FILTERS.flatMap(filter =>
  (filter.block ?? [])
    .filter(rule => !rule.narrowRedirect)
    .map(rule => ({
      siteId: filter.site,
      filterId: filter.id,
      message: filter.blockedMessage ?? `${filter.label} is blocked`,
      pattern: rule.path,
    })),
);

/**
 * The toast message if this URL is a page an enabled filter blocks,
 * otherwise null. React Native's URL class can't read hostnames, so the URL
 * is split with a regular expression.
 *
 * `pass` is the path of a page opened from a link someone sent. That one
 * post is let through, under any of its addresses, as the engine does (see
 * setPass there); nothing else is.
 */
export function blockedMessageFor(url: string, enabledMap: EnabledMap, pass?: string | null): string | null {
  const match = /^https?:\/\/(?:[^@/?#]*@)?([^:/?#]+)(?::\d+)?(\/[^?#]*)?/i.exec(url);
  if (!match) return null;
  const site = siteForHost(match[1]);
  if (!site) return null;
  const pathname = match[2] || '/';
  if (pass) {
    const here = passKey(site, pathname);
    if (here.item && here.key === passKey(site, pass).key) return null;
  }
  for (const rule of BLOCK_RULES) {
    if (rule.siteId === site.id && enabledMap[rule.filterId] && rule.pattern.test(pathname)) {
      return rule.message;
    }
  }
  return null;
}

/**
 * True for an https address on one of the sites this app shows. Used to
 * decide whether a message from a page may be trusted as coming from a site.
 */
export function isSiteUrl(url: string): boolean {
  const match = /^https:\/\/(?:[^@/?#]*@)?([^:/?#]+)(?::\d+)?(?:[/?#]|$)/i.exec(url || '');
  return !!match && siteForHost(match[1]) !== null;
}

/**
 * The hosts the app's scripts may run on, for the check at the top of every
 * script (see pageGuard.ts): each site's own, taken from the pages the
 * extension runs on.
 */
export const SITE_HOSTS: string[] = Array.from(new Set(
  SITES.flatMap(site => site.matches.map(pattern => (/^[^:]+:\/\/([^/*]+)\//.exec(pattern) || [])[1])).filter(Boolean),
));

/** What the app says a page is when it has no address of its own. */
export const NO_ADDRESS = 'A page with no address';

/**
 * The host of an address that is off this app's sites, or null when the
 * address is on one of them (or on a page under one, such as a help or
 * login page on its own subdomain) or isn't a page at all. The app says
 * where you are when a link has led the WebView somewhere else.
 *
 * A page can also be made by another page, with no address of its own: a
 * blob: address names the page that made it, a data: address names nothing.
 * Those count as off the site too, unless one of the sites made it;
 * otherwise a page you were led to could swap itself for one and lose the
 * bar that says where you are.
 */
export function offSiteHost(url: string): string | null {
  const text = url || '';
  if (/^data:/i.test(text)) return NO_ADDRESS;
  const blob = /^blob:(.*)$/i.exec(text);
  if (blob) return isSiteUrl(blob[1]) ? null : (offSiteHost(blob[1].replace(/^blob:/i, '')) || NO_ADDRESS);
  const match = /^https?:\/\/(?:[^@/?#]*@)?([^:/?#]+)(?::\d+)?(?:[/?#]|$)/i.exec(text);
  if (!match) return null;
  const host = match[1].toLowerCase();
  const labels = host.split('.');
  for (let i = 0; i + 1 < labels.length; i++) {
    if (siteForHost(labels.slice(i).join('.')) !== null) return null;
  }
  return host;
}

// Anything else (instagram://, twitter://, intent://) would open the site's
// own app, with every distraction this one removes.
const ALLOWED_SCHEMES = /^(https?|about|data|blob):/i;

/**
 * Whether the WebView may load an address, given the page it is on now.
 * Off the sites, a page may not load a data: or blob: address at all: the
 * sites themselves use them for pictures and frames, a page you were led to
 * has no need to in this app, and could use one to pass for something else.
 */
export function mayLoad(url: string, from: string): boolean {
  if (!ALLOWED_SCHEMES.test(url || '')) return false;
  if (/^(data|blob):/i.test(url) && offSiteHost(from) !== null) return false;
  return true;
}

/** True for an address the phone's browser can open. */
export function isWebAddress(url: string): boolean {
  return /^https?:\/\//i.test(url || '');
}
