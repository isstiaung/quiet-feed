import {
  FILTERS as SHARED_FILTERS,
  FilterDefinition,
  resolveEnabled,
  resolveSettings,
} from '../generated/filters';

/**
 * Filters and their default rules come from /shared/filters.js, copied here
 * by scripts/sync-shared.js. The app keeps no list or default logic of its own.
 */
export type FilterRule = FilterDefinition;
export type EnabledMap = Record<string, boolean>;
export type SettingsMap = Record<string, number>;

export const FILTERS: FilterRule[] = SHARED_FILTERS;

const INSTAGRAM_ORIGIN = 'https://www.instagram.com';
export const INSTAGRAM_HOME = `${INSTAGRAM_ORIGIN}/`;
export const FOLLOWING_FEED_URL = `${INSTAGRAM_ORIGIN}/?variant=following`;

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

function hasFeature(enabledMap: EnabledMap, feature: string): boolean {
  return FILTERS.some(f => enabledMap[f.id] && f.features?.includes(feature));
}

/** Where the WebView starts: the Following feed when that filter is on. */
export function startUrl(enabledMap: EnabledMap): string {
  return hasFeature(enabledMap, 'followingFeed') ? FOLLOWING_FEED_URL : INSTAGRAM_HOME;
}

interface BlockRule {
  filterId: string;
  message: string;
  pattern: RegExp;
}

// Rules with a phone-layout redirect are left to the injected engine, which
// sends /explore/ to the search page instead of refusing it.
const BLOCK_RULES: BlockRule[] = FILTERS.flatMap(filter =>
  (filter.block ?? [])
    .filter(rule => !rule.narrowRedirect)
    .map(rule => ({
      filterId: filter.id,
      message: filter.blockedMessage ?? `${filter.label} is blocked`,
      pattern: rule.path,
    })),
);

/**
 * The toast message if this URL is an Instagram page an enabled filter
 * blocks, otherwise null.
 */
export function blockedMessageFor(url: string, enabledMap: EnabledMap): string | null {
  const match = /^https?:\/\/(?:[a-z0-9-]+\.)*instagram\.com(\/[^?#]*)?/i.exec(url);
  if (!match) return null;
  const pathname = match[1] || '/';
  for (const rule of BLOCK_RULES) {
    if (enabledMap[rule.filterId] && rule.pattern.test(pathname)) return rule.message;
  }
  return null;
}
