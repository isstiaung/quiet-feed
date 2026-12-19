import {
  FILTERS as SHARED_FILTERS,
  FilterDefinition,
  SITES as SHARED_SITES,
  SiteDefinition,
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
 */
export function blockedMessageFor(url: string, enabledMap: EnabledMap): string | null {
  const match = /^https?:\/\/(?:[^@/?#]*@)?([^:/?#]+)(?::\d+)?(\/[^?#]*)?/i.exec(url);
  if (!match) return null;
  const site = siteForHost(match[1]);
  if (!site) return null;
  const pathname = match[2] || '/';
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
 * The host of an address that is off this app's sites, or null when the
 * address is on one of them (or on a page under one, such as a help or
 * login page on its own subdomain) or isn't a web address at all. The app
 * says where you are when a link has led the WebView somewhere else.
 */
export function offSiteHost(url: string): string | null {
  const match = /^https?:\/\/(?:[^@/?#]*@)?([^:/?#]+)(?::\d+)?(?:[/?#]|$)/i.exec(url || '');
  if (!match) return null;
  const host = match[1].toLowerCase();
  const labels = host.split('.');
  for (let i = 0; i + 1 < labels.length; i++) {
    if (siteForHost(labels.slice(i).join('.')) !== null) return null;
  }
  return host;
}
