/**
 * Records waiting to be sent to the user's Rot Report server.
 *
 * The collector sends the same record again as it grows (a visit gets
 * longer, a post gets more dwell time), always with the same id, so a newer
 * copy replaces the older one here. Nothing in this file touches storage or
 * the network.
 */
import { utf8Length } from './bytes';

export type CaptureRecord = Record<string, any> & { type: string; id: string };

export interface Tombstone {
  target_type: 'visit' | 'domain' | 'account' | 'day' | 'all';
  target?: string;
  at: number;
}

export const RECORD_TYPES = ['visit', 'item', 'focus_span'];
/** Rot Report's limits for one upload. */
export const MAX_BATCH_RECORDS = 500;
export const MAX_BATCH_BYTES = 900_000;
/** A single record bigger than this is refused: text is capped at 4,000 characters upstream. */
export const MAX_RECORD_BYTES = 48_000;
/** Oldest records are dropped beyond this, so a phone that never syncs can't fill up. */
export const MAX_BUFFERED = 5_000;
/** And beyond this much in all, however few records it takes to get there. */
export const MAX_BUFFERED_BYTES = 6_000_000;
const MAX_VISIT_DOMAINS = 1_000;

interface Entry {
  record: CaptureRecord;
  /** Goes up each time the record is replaced. */
  seq: number;
  bytes: number;
}

export interface BufferSnapshot {
  records: CaptureRecord[];
  visitDomains: Record<string, string>;
}

export function recordTime(r: CaptureRecord): number {
  return Number(r.type === 'item' ? r.first_seen_at : r.started_at) || 0;
}

/** `YYYY-MM-DD` of the record's time in the record's own time zone. */
export function recordDay(r: CaptureRecord): string {
  const at = new Date(recordTime(r) + (Number(r.utc_offset_min) || 0) * 60_000);
  // A time no calendar holds is no day at all.
  return Number.isNaN(at.getTime()) ? '' : at.toISOString().slice(0, 10);
}

function domainMatches(domain: string, target: string): boolean {
  const d = domain.toLowerCase();
  const t = target.toLowerCase().replace(/^www\./, '');
  return d === t || d.endsWith('.' + t);
}

/** Rot Report's deletion rule (its spec/api.md and tombstones.ts). */
export function tombstoneCovers(
  r: CaptureRecord,
  t: Tombstone,
  domainOfVisit: (visitId: string) => string | undefined = () => undefined,
): boolean {
  if (t.target_type === 'visit') {
    const id = r.type === 'visit' ? r.id : r.visit_id;
    return !!t.target && id === t.target;
  }
  if (recordTime(r) > t.at) return false;
  switch (t.target_type) {
    case 'all':
      return true;
    case 'day':
      return !!t.target && recordDay(r) === t.target;
    case 'domain': {
      const domain = r.type === 'visit' ? r.domain : r.visit_id ? domainOfVisit(r.visit_id) : undefined;
      return !!t.target && !!domain && domainMatches(String(domain), t.target);
    }
    case 'account':
      return r.type === 'item' && !!r.author && !!t.target &&
        `${r.platform}:${r.author}`.toLowerCase() === t.target.toLowerCase();
    default:
      return false;
  }
}

/** True for something the collector could have produced. */
export function isRecord(value: unknown): value is CaptureRecord {
  const r = value as CaptureRecord;
  return !!r && typeof r === 'object' && !Array.isArray(r) &&
    typeof r.id === 'string' && r.id.length > 0 && r.id.length <= 64 &&
    RECORD_TYPES.indexOf(r.type) >= 0;
}

export class RecordBuffer {
  private entries = new Map<string, Entry>();
  private visitDomains = new Map<string, string>();
  private seq = 0;
  private bytes = 0;
  /** True when there is something storage hasn't seen. */
  dirty = false;

  get size(): number {
    return this.entries.size;
  }

  private key(r: CaptureRecord): string {
    return r.type + ':' + r.id;
  }

  /** Adds or replaces a record. Returns false if it was refused. */
  add(record: CaptureRecord, tombstones: readonly Tombstone[] = []): boolean {
    if (!isRecord(record)) return false;
    const bytes = utf8Length(JSON.stringify(record));
    if (bytes > MAX_RECORD_BYTES) return false;
    if (record.type === 'visit' && typeof record.domain === 'string') this.rememberDomain(record.id, record.domain);
    if (tombstones.some(t => tombstoneCovers(record, t, id => this.visitDomains.get(id)))) return false;
    const key = this.key(record);
    // Re-inserting keeps the map in "least recently updated first" order.
    this.remove(key);
    this.entries.set(key, { record, seq: ++this.seq, bytes });
    this.bytes += bytes;
    while (this.entries.size > MAX_BUFFERED || (this.bytes > MAX_BUFFERED_BYTES && this.entries.size > 1)) {
      this.remove(this.entries.keys().next().value as string);
    }
    this.dirty = true;
    return true;
  }

  private remove(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    this.bytes -= entry.bytes;
  }

  private rememberDomain(visitId: string, domain: string): void {
    this.visitDomains.delete(visitId);
    this.visitDomains.set(visitId, domain);
    while (this.visitDomains.size > MAX_VISIT_DOMAINS) {
      this.visitDomains.delete(this.visitDomains.keys().next().value as string);
    }
  }

  /** The next records to send, within the server's limits. */
  nextBatch(maxRecords: number = MAX_BATCH_RECORDS): Array<{ record: CaptureRecord; seq: number }> {
    const batch: Array<{ record: CaptureRecord; seq: number }> = [];
    let bytes = 0;
    for (const entry of this.entries.values()) {
      if (batch.length >= maxRecords) break;
      if (batch.length && bytes + entry.bytes + 1 > MAX_BATCH_BYTES) break;
      batch.push({ record: entry.record, seq: entry.seq });
      bytes += entry.bytes + 1;
    }
    return batch;
  }

  /**
   * Forgets the records of a batch that was sent, unless a newer copy
   * arrived while it was on its way.
   */
  settle(batch: ReadonlyArray<{ record: CaptureRecord; seq: number }>): void {
    for (const sent of batch) {
      const key = this.key(sent.record);
      const entry = this.entries.get(key);
      if (entry && entry.seq === sent.seq) {
        this.remove(key);
        this.dirty = true;
      }
    }
  }

  /** Removes every record a deletion covers. Returns how many went. */
  purge(tombstones: readonly Tombstone[]): number {
    if (!tombstones.length) return 0;
    let removed = 0;
    for (const [key, entry] of Array.from(this.entries)) {
      if (tombstones.some(t => tombstoneCovers(entry.record, t, id => this.visitDomains.get(id)))) {
        this.remove(key);
        removed++;
      }
    }
    if (removed) this.dirty = true;
    return removed;
  }

  clear(): void {
    if (this.entries.size || this.visitDomains.size) this.dirty = true;
    this.entries.clear();
    this.visitDomains.clear();
    this.bytes = 0;
  }

  snapshot(): BufferSnapshot {
    const visitDomains: Record<string, string> = {};
    this.visitDomains.forEach((domain, id) => { visitDomains[id] = domain; });
    return { records: Array.from(this.entries.values(), e => e.record), visitDomains };
  }

  /** Replaces the contents with what storage held. Bad input leaves it empty. */
  restore(snapshot: unknown): void {
    this.entries.clear();
    this.visitDomains.clear();
    this.bytes = 0;
    const s = snapshot as BufferSnapshot;
    if (s && s.visitDomains && typeof s.visitDomains === 'object') {
      for (const id of Object.keys(s.visitDomains)) {
        if (typeof s.visitDomains[id] === 'string') this.visitDomains.set(id, s.visitDomains[id]);
      }
    }
    if (s && Array.isArray(s.records)) for (const record of s.records) this.add(record);
    this.dirty = false;
  }
}
