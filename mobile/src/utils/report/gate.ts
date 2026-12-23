/**
 * Checks a record a page handed over, before it is kept.
 *
 * The collector runs inside the site's page, so the site's own scripts, or
 * one slipped into the site, can hand the app anything and call it a
 * record. This can't tell a made-up record from a true one, but it holds
 * every record to what a true one always is: about the site the page is on,
 * never about a page the definitions call private, and with times a
 * calendar can hold.
 */
import type { CaptureRecord } from './buffer';
import type { SiteDefinitionLike } from './definitions';

const DAY_MS = 24 * 60 * 60_000;
/** Time zones run from UTC-12 to UTC+14. */
const MAX_OFFSET_MIN = 14 * 60;
const TIME_FIELDS = ['started_at', 'first_seen_at', 'last_heartbeat_at', 'ended_at', 'saved_at', 'unsaved_at'];

function hostOf(url: unknown): { host: string; path: string } | null {
  const match = typeof url === 'string' ? /^https:\/\/(?:[^@/?#]*@)?([^:/?#]+)(?::\d+)?(\/[^?#]*)?(?:[?#]|$)/i.exec(url) : null;
  return match ? { host: match[1].toLowerCase(), path: match[2] || '/' } : null;
}

function under(host: string, hosts: readonly string[]): boolean {
  return hosts.some(h => {
    const name = h.toLowerCase();
    return host === name || host.endsWith('.' + name);
  });
}

/** The definition for the site a page is on, if any. */
export function definitionFor(pageUrl: string, definitions: readonly SiteDefinitionLike[]): SiteDefinitionLike | null {
  const page = hostOf(pageUrl);
  if (!page) return null;
  return definitions.find(d => under(page.host, d.hosts)) || null;
}

/**
 * True if a definition calls this path private by its address alone.
 * (Pages that are private because of what is on them, an open chat say,
 * only the collector in the page can know.)
 */
export function isPrivatePath(path: string, definition: SiteDefinitionLike | undefined): boolean {
  for (const rule of (definition && definition.private_surfaces) || []) {
    const r = rule as { path?: unknown };
    if (!r || typeof r !== 'object' || typeof r.path !== 'string' || Object.keys(r).length !== 1) continue;
    try {
      if (new RegExp(r.path).test(path)) return true;
    } catch { /* a pattern this phone can't read is skipped */ }
  }
  return false;
}

function timesOk(record: CaptureRecord, now: number): boolean {
  for (const field of TIME_FIELDS) {
    const t = record[field];
    if (t === undefined || t === null) continue;
    if (typeof t !== 'number' || !Number.isFinite(t) || t <= 0 || t > now + DAY_MS) return false;
  }
  const when = record.type === 'item' ? record.first_seen_at : record.started_at;
  if (typeof when !== 'number') return false;
  const offset = record.utc_offset_min;
  return offset === undefined || offset === null ||
    (typeof offset === 'number' && Number.isFinite(offset) && Math.abs(offset) <= MAX_OFFSET_MIN);
}

export interface GateOptions {
  /** The address of the page that handed the record over. */
  pageUrl: string;
  /** The definitions the pages run with. */
  definitions: readonly SiteDefinitionLike[];
  /** The definitions shipped with the build: their private pages always hold. */
  bundled: Record<string, SiteDefinitionLike | undefined>;
  now: number;
}

export function recordAllowed(record: CaptureRecord, o: GateOptions): boolean {
  const definition = definitionFor(o.pageUrl, o.definitions);
  if (!definition || !timesOk(record, o.now)) return false;
  const onThisSite = (url: unknown): boolean => {
    const at = hostOf(url);
    return !!at && under(at.host, definition.hosts) &&
      !isPrivatePath(at.path, definition) && !isPrivatePath(at.path, o.bundled[definition.id]);
  };
  if (record.type === 'visit') {
    return typeof record.domain === 'string' && under(record.domain.toLowerCase(), definition.hosts) && onThisSite(record.url);
  }
  if (record.type === 'item') {
    if (record.platform !== definition.id) return false;
    // A post's own address comes only with a save.
    return record.url === undefined || record.url === null || record.url === '' || onThisSite(record.url);
  }
  return true;
}

/**
 * Lets through at most `most` things in any `windowMs`. A page that hands
 * records over faster than a person can read posts is not a person reading.
 */
export class RateLimit {
  private times: number[] = [];

  constructor(private most: number, private windowMs: number) {}

  allow(now: number): boolean {
    // A clock set back would otherwise leave old entries in the way for good.
    this.times = this.times.filter(t => t <= now && now - t < this.windowMs);
    if (this.times.length >= this.most) return false;
    this.times.push(now);
    return true;
  }
}
