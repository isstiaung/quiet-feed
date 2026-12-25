import { GROUPS } from '../generated/filters';
import {
  EnabledMap,
  FilterRule,
  SITES,
  SettingsMap,
  filtersForSite,
  getDefaults,
  getSettingDefaults,
} from './filters';

/**
 * What the Settings screen shows for one site. Kept free of React so the
 * tests can check it: the app itself can't be run by the tests.
 */

export interface Section {
  id: string;
  title: string;
  data: FilterRule[];
}

/** One site's filters under the same headings as the extension's popup. */
export function sectionsFor(siteId: string): Section[] {
  const filters = filtersForSite(siteId);
  return GROUPS
    .map(group => ({ id: group.id, title: group.label, data: filters.filter(f => f.group === group.id) }))
    .filter(section => section.data.length > 0);
}

/** The site Settings opens on: the one given if the app knows it, else the first. */
export function siteToShow(siteId: string | null | undefined): string {
  return SITES.some(site => site.id === siteId) ? (siteId as string) : SITES[0].id;
}

function settingKeys(siteId: string): string[] {
  return filtersForSite(siteId).flatMap(f => (f.setting ? [f.setting.key] : []));
}

export function siteAllOff(siteId: string, enabledMap: EnabledMap): boolean {
  return filtersForSite(siteId).every(f => !enabledMap[f.id]);
}

export function siteAtDefaults(siteId: string, enabledMap: EnabledMap, settings: SettingsMap): boolean {
  const defaults = getDefaults();
  const settingDefaults = getSettingDefaults();
  return filtersForSite(siteId).every(f => !!enabledMap[f.id] === !!defaults[f.id]) &&
    settingKeys(siteId).every(key => settings[key] === settingDefaults[key]);
}

/** Every filter of one site off. The other sites' choices are untouched. */
export function withSiteOff(siteId: string, enabledMap: EnabledMap): EnabledMap {
  const next = { ...enabledMap };
  for (const f of filtersForSite(siteId)) next[f.id] = false;
  return next;
}

/** One site's filters and settings back to how they start. */
export function withSiteDefaults(
  siteId: string,
  enabledMap: EnabledMap,
  settings: SettingsMap,
): { enabledMap: EnabledMap; settings: SettingsMap } {
  const defaults = getDefaults();
  const settingDefaults = getSettingDefaults();
  const nextEnabled = { ...enabledMap };
  for (const f of filtersForSite(siteId)) nextEnabled[f.id] = !!defaults[f.id];
  const nextSettings = { ...settings };
  for (const key of settingKeys(siteId)) nextSettings[key] = settingDefaults[key];
  return { enabledMap: nextEnabled, settings: nextSettings };
}

/** The part of the engine's snapshot this screen uses. */
export interface PageState {
  site: string;
  hiddenTotal: number;
  hidden: Record<string, number>;
  limit: { state: string; usedSeconds: number; allowedSeconds: number };
  /**
   * The snapshot for "Share diagnostics": its numbers, true/false values and
   * short texts, and nothing else (see `plain`).
   */
  raw: unknown;
  /** What the page said about reporting, trimmed the same way; null when it said nothing. */
  report: unknown;
}

const MAX_STATE_CHARS = 200_000;

/**
 * A copy of what a page posted that is safe to hand on: numbers, booleans,
 * null and short strings, in objects and lists of limited depth and size.
 * A page can post anything, and "Share diagnostics" sends this out of the app.
 */
function plain(value: unknown, depth: number, budget: { left: number }): unknown {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return isFinite(value) ? value : null;
  if (typeof value === 'string') return value.length > 200 ? value.slice(0, 200) + '…' : value;
  if (typeof value !== 'object' || depth <= 0) return null;
  if (Array.isArray(value)) {
    const list: unknown[] = [];
    for (const entry of value) {
      if (budget.left-- <= 0) break;
      list.push(plain(entry, depth - 1, budget));
    }
    return list;
  }
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(value as object)) {
    if (budget.left-- <= 0) break;
    copy[key.slice(0, 60)] = plain((value as Record<string, unknown>)[key], depth - 1, budget);
  }
  return copy;
}

function count(value: unknown): number {
  return typeof value === 'number' && isFinite(value) && value >= 0 ? Math.min(Math.floor(value), 1_000_000) : 0;
}

/**
 * Reads a page's answer to the state script. A page can post anything it
 * likes, so what the screen shows is only numbers for known filter names,
 * and only for the site that WebView belongs to; what can be shared is a
 * trimmed copy. Null for anything else, including the collector's messages.
 */
export function readState(data: string, siteId: string): PageState | null {
  if (typeof data !== 'string' || data.length > MAX_STATE_CHARS) return null;
  let message: unknown;
  try {
    message = JSON.parse(data);
  } catch (e) {
    return null;
  }
  if (!message || typeof message !== 'object') return null;
  const { qf, kind, state, report } = message as { qf?: unknown; kind?: unknown; state?: unknown; report?: unknown };
  if (qf !== 1 || kind !== 'state' || !state || typeof state !== 'object') return null;
  const snapshot = state as { site?: unknown; engine?: unknown; hiddenTotal?: unknown; filters?: unknown; limit?: unknown };
  if (snapshot.site !== siteId || snapshot.engine !== 'running') return null;

  const filters = (snapshot.filters && typeof snapshot.filters === 'object' ? snapshot.filters : {}) as Record<string, unknown>;
  const hidden: Record<string, number> = {};
  for (const filter of filtersForSite(siteId)) {
    const entry = filters[filter.id] as { enabled?: unknown; hidden?: unknown } | undefined;
    hidden[filter.id] = entry && typeof entry === 'object' && entry.enabled === true ? count(entry.hidden) : 0;
  }
  const limit = (snapshot.limit && typeof snapshot.limit === 'object' ? snapshot.limit : {}) as Record<string, unknown>;
  const limitState = typeof limit.state === 'string' && ['counting', 'paused', 'exempt', 'reached', 'passed'].includes(limit.state)
    ? limit.state
    : 'off';
  return {
    site: siteId,
    hiddenTotal: count(snapshot.hiddenTotal),
    hidden,
    limit: { state: limitState, usedSeconds: count(limit.usedSeconds), allowedSeconds: count(limit.allowedSeconds) },
    raw: plain(state, 6, { left: 600 }),
    report: plain(report === undefined ? null : report, 2, { left: 20 }),
  };
}

/**
 * How a page says its last Save went with Rot Report: one short word such
 * as `kept` or `page-excluded`. Null for anything else a page might post.
 */
export function readSaveNote(data: string): string | null {
  if (typeof data !== 'string' || data.length > 200) return null;
  let message: unknown;
  try {
    message = JSON.parse(data);
  } catch (e) {
    return null;
  }
  if (!message || typeof message !== 'object') return null;
  const { qf, kind, how } = message as { qf?: unknown; kind?: unknown; how?: unknown };
  return qf === 1 && kind === 'save' && typeof how === 'string' && /^[a-z][a-z-]{0,39}$/.test(how) ? how : null;
}

/** A page's answer with the last save note the app heard from that page added to what it says of reporting. */
export function withSaveNote(state: PageState, note: string | null): PageState {
  if (!note) return state;
  const report = state.report && typeof state.report === 'object' && !Array.isArray(state.report) ? state.report as Record<string, unknown> : {};
  return { ...state, report: { ...report, lastSave: note } };
}

/** True for any message a page sent in answer to the state script, or to tell how a save went. */
export function isStateMessage(data: string): boolean {
  return typeof data === 'string' && data.length <= MAX_STATE_CHARS && /^\s*\{\s*"qf"\s*:\s*1\s*,/.test(data);
}

export interface StatusCard {
  tone: 'live' | 'warn' | 'idle';
  /** The big number, when there is one. */
  number: string | null;
  main: string;
  sub: string | null;
  /** How much of today's limit is used, 0 to 1; null when there is no limit. */
  share: number | null;
}

function minutes(seconds: number): number {
  return Math.floor(seconds / 60);
}

/**
 * The card at the top of a site's settings. `opened` says whether the app
 * has that site loaded; `state` is what its page answered, if it did.
 */
export function statusCard(siteId: string, opened: boolean, state: PageState | null): StatusCard {
  const label = SITES.find(site => site.id === siteId)?.label ?? 'this site';
  if (state && state.site === siteId) {
    const total = state.hiddenTotal;
    const card: StatusCard = {
      tone: 'live',
      number: String(total),
      main: (total === 1 ? 'thing' : 'things') + ' hidden on this page',
      sub: null,
      share: null,
    };
    const limit = state.limit;
    if (limit.state !== 'off') {
      // 'passed': used up, and the page showing is one opened from a link.
      const reached = limit.state === 'reached' || limit.state === 'passed';
      card.sub = reached
        ? `Today's ${minutes(limit.allowedSeconds)} minutes are used up`
        : `${minutes(limit.usedSeconds)} of ${minutes(limit.allowedSeconds)} minutes used today`;
      card.share = limit.allowedSeconds ? Math.max(0, Math.min(1, limit.usedSeconds / limit.allowedSeconds)) : 0;
      if (reached) card.tone = 'warn';
    }
    return card;
  }
  if (opened) {
    return {
      tone: 'idle',
      number: null,
      main: `${label} settings`,
      sub: `Nothing to count yet. It shows once ${label} has loaded a page.`,
      share: null,
    };
  }
  return {
    tone: 'idle',
    number: null,
    main: `${label} settings`,
    sub: `Open ${label} in the app to see what gets hidden.`,
    share: null,
  };
}

/** What "Share diagnostics" hands over: the app's version and the engine's snapshot. */
export function diagnosticsText(version: string, state: PageState): string {
  return JSON.stringify({ quietFeed: version, app: 'android', state: state.raw, report: state.report }, null, 2);
}
