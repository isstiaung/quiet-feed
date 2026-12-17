/**
 * Reporting to the user's own Rot Report server: off unless they switch it
 * on and pair the phone.
 *
 * What runs where:
 *   - Inside the site's page: Rot Report's collector. It only hands records
 *     to this app. It never has the token and never talks to the network.
 *   - Here: the records wait in a buffer, and this code sends them, with a
 *     send-only token kept in the phone's encrypted storage.
 *
 * Storage, the network and the clock are passed in, so the tests can run
 * all of it without a phone.
 */
import { RecordBuffer, Tombstone, isRecord } from './buffer';
import { Fetch, getDefinitionFile, getManifest, getSettings, ingest, normalizeCode, normalizeServer, pair } from './client';
import { SiteDefinitionLike, compareDefinitionVersions, looksLikeDefinition, verifyDefinitionUpdate } from './definitions';
import { isUlid, ulid } from './ulid';

export const SOURCE = 'quietfeed-android';
export const REFRESH_EVERY_MS = 6 * 60 * 60_000;
export const BACKOFF_START_MS = 30_000;
export const BACKOFF_MAX_MS = 30 * 60_000;

export interface KeyValueStore {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
  remove(): Promise<void>;
}

export interface ReporterDeps {
  fetch: Fetch;
  now: () => number;
  random?: () => number;
  /** Plain settings: on or off, server address, last sync. */
  state: KeyValueStore;
  /** The send-only token. Encrypted storage on the phone. */
  token: KeyValueStore;
  /** Records waiting to be sent. */
  records: KeyValueStore;
  collectorVersion: string;
  /** The keys a site definition update may be signed with. */
  publicKeys: readonly string[];
  /** Shown beside this phone on the server's dashboard, e.g. the phone model. */
  deviceLabel?: string;
  bundled: Record<string, SiteDefinitionLike>;
  /** True for an address on one of the sites this app shows. */
  isSiteUrl: (url: string) => boolean;
}

interface Persisted {
  enabled: boolean;
  server: string | null;
  deviceId: string;
  deviceName: string;
  paired: boolean;
  needsRepair: boolean;
  settings: Record<string, any> | null;
  settingsEtag: string | null;
  /** Remote definitions that passed every check, by site id. */
  definitions: Record<string, { version: string; raw: string }>;
  lastSyncAt: number | null;
  lastRefreshAt: number | null;
}

export type ReportStatus = 'off' | 'unpaired' | 'ready' | 'repair';

export interface ReportState {
  status: ReportStatus;
  enabled: boolean;
  server: string | null;
  deviceName: string;
  lastSyncAt: number | null;
  /** Records waiting to be sent. */
  waiting: number;
  /** Set when the last attempt to reach the server failed. */
  offline: boolean;
  /** Goes up whenever what the pages should run has changed. */
  configVersion: number;
}

export interface CollectorConfig {
  deviceId: string;
  settings: Record<string, any>;
  definitions: SiteDefinitionLike[];
}

export type PairOutcome = 'ok' | 'bad_server' | 'bad_code_format' | 'bad_code' | 'too_many' | 'unreachable' | 'unexpected';

export class Reporter {
  private p: Persisted;
  private buffer = new RecordBuffer();
  private listeners = new Set<() => void>();
  private configVersion = 0;
  private offline = false;
  private backoffMs = 0;
  private backoffUntil = 0;
  private syncing: Promise<void> | null = null;
  private snapshot: ReportState | null = null;
  private loading: Promise<void> | null = null;

  constructor(private deps: ReporterDeps) {
    this.p = this.blank();
  }

  private blank(): Persisted {
    return {
      enabled: false, server: null, deviceId: '', deviceName: '', paired: false, needsRepair: false,
      settings: null, settingsEtag: null, definitions: {}, lastSyncAt: null, lastRefreshAt: null,
    };
  }

  /**
   * Reads what was saved, once. The app and the background job both call
   * this; whichever comes second waits for the first and reads nothing
   * again, so records taken in since are not overwritten.
   */
  ensureLoaded(): Promise<void> {
    if (!this.loading) this.loading = this.load();
    return this.loading;
  }

  /** Reads what was saved. Call ensureLoaded() instead, except in tests. */
  async load(): Promise<void> {
    try {
      const saved = JSON.parse((await this.deps.state.get()) || 'null');
      if (saved && typeof saved === 'object') this.p = { ...this.blank(), ...saved };
    } catch { /* start fresh */ }
    if (!this.p.definitions || typeof this.p.definitions !== 'object') this.p.definitions = {};
    // Paired means a token is really there.
    if (this.p.paired && !(await this.safe(() => this.deps.token.get()))) this.p.paired = false;
    if (this.p.enabled && this.p.paired) {
      try {
        this.buffer.restore(JSON.parse((await this.deps.records.get()) || 'null'));
      } catch { /* a damaged file is dropped */ }
    }
    this.changed(true);
  }

  private async safe<T>(fn: () => Promise<T>): Promise<T | null> {
    try {
      return await fn();
    } catch {
      return null;
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private changed(config = false): void {
    if (config) this.configVersion++;
    this.snapshot = null;
    this.listeners.forEach(l => l());
  }

  private get active(): boolean {
    return this.p.enabled && this.p.paired;
  }

  /** The same object until something changes, so React can compare it. */
  getState(): ReportState {
    if (!this.snapshot) {
      const status: ReportStatus = !this.p.enabled ? 'off' : !this.p.paired ? 'unpaired' : this.p.needsRepair ? 'repair' : 'ready';
      this.snapshot = {
        status, enabled: this.p.enabled, server: this.p.server, deviceName: this.p.deviceName,
        lastSyncAt: this.p.lastSyncAt, waiting: this.buffer.size, offline: this.offline, configVersion: this.configVersion,
      };
    }
    return this.snapshot;
  }

  private async save(): Promise<void> {
    await this.safe(() => this.deps.state.set(JSON.stringify(this.p)));
  }

  /** Writes waiting records to storage if any are new. */
  async saveRecords(): Promise<void> {
    if (!this.buffer.dirty) return;
    this.buffer.dirty = false;
    if (this.buffer.size) await this.safe(() => this.deps.records.set(JSON.stringify(this.buffer.snapshot())));
    else await this.safe(() => this.deps.records.remove());
  }

  /**
   * Switching off stops collection at once and deletes whatever was still
   * waiting, so "off" means nothing more leaves the phone. The pairing stays.
   */
  async setEnabled(enabled: boolean): Promise<void> {
    if (this.p.enabled === enabled) return;
    this.p.enabled = enabled;
    if (!enabled) {
      this.buffer.clear();
      await this.saveRecords();
    }
    await this.save();
    this.changed(true);
    if (enabled) void this.sync(true);
  }

  async pair(serverInput: string, codeInput: string): Promise<PairOutcome> {
    const server = normalizeServer(serverInput);
    if (!server) return 'bad_server';
    const code = normalizeCode(codeInput);
    if (!code) return 'bad_code_format';
    const result = await pair(this.deps.fetch, server, code, this.deps.deviceLabel);
    if (result.ok === false) return result.reason;
    try {
      await this.deps.token.set(result.token);
    } catch {
      return 'unexpected';
    }
    if (!isUlid(this.p.deviceId)) this.p.deviceId = ulid(this.deps.now(), this.deps.random);
    this.p = {
      ...this.p, server, deviceName: result.deviceName, paired: true, needsRepair: false,
      settings: null, settingsEtag: null, definitions: {}, lastRefreshAt: null, lastSyncAt: null,
    };
    this.backoffMs = 0;
    this.backoffUntil = 0;
    await this.save();
    this.changed(true);
    void this.sync(true);
    return 'ok';
  }

  /** Forgets the token, the waiting records and everything the server sent. */
  async disconnect(): Promise<void> {
    await this.safe(() => this.deps.token.remove());
    this.buffer.clear();
    await this.safe(() => this.deps.records.remove());
    this.buffer.dirty = false;
    this.p = { ...this.blank(), deviceId: this.p.deviceId, server: this.p.server };
    this.offline = false;
    await this.save();
    this.changed(true);
  }

  private tombstones(): Tombstone[] {
    const t = this.p.settings && this.p.settings.tombstones;
    return Array.isArray(t) ? t.filter(x => x && typeof x.target_type === 'string' && typeof x.at === 'number') : [];
  }

  /** What the pages should run, or null when nothing should be collected. */
  collectorConfig(): CollectorConfig | null {
    if (!this.active || !isUlid(this.p.deviceId)) return null;
    const definitions = Object.keys(this.deps.bundled).map(id => {
      const bundled = this.deps.bundled[id];
      const remote = this.p.definitions[id];
      if (remote && compareDefinitionVersions(remote.version, bundled.version) > 0) {
        try {
          const parsed = JSON.parse(remote.raw);
          if (looksLikeDefinition(parsed)) return parsed;
        } catch { /* fall through to the shipped one */ }
      }
      return bundled;
    });
    return { deviceId: this.p.deviceId, settings: this.p.settings || {}, definitions };
  }

  /**
   * A message from a page. Only records from the sites this app shows, made
   * for this device, are kept.
   */
  accept(data: string, sourceUrl: string): boolean {
    if (!this.active || !this.deps.isSiteUrl(sourceUrl)) return false;
    let message: any;
    try {
      message = JSON.parse(data);
    } catch {
      return false;
    }
    if (!message || message.rr !== 1) return false;
    if (message.kind === 'rejected' && Array.isArray(message.ids)) {
      void this.dropDefinitions(message.ids);
      return true;
    }
    if (message.kind !== 'record' || !isRecord(message.record)) return false;
    const record = message.record;
    if (record.device_id !== this.p.deviceId) return false;
    if (record.type === 'visit' && record.source !== SOURCE) return false;
    const kept = this.buffer.add(record, this.tombstones());
    if (kept) this.changed();
    return kept;
  }

  /** The collector refused these remote definitions: go back to the shipped ones. */
  private async dropDefinitions(ids: unknown[]): Promise<void> {
    let dropped = false;
    for (const id of ids) {
      if (typeof id === 'string' && this.p.definitions[id]) {
        delete this.p.definitions[id];
        dropped = true;
      }
    }
    if (!dropped) return;
    await this.save();
    this.changed(true);
  }

  /**
   * Fetches settings and definitions when they are due, then sends what is
   * waiting. Calls made while one is running share it.
   */
  sync(force = false): Promise<void> {
    if (!this.syncing) {
      this.syncing = this.runSync(force).finally(() => { this.syncing = null; });
    }
    return this.syncing;
  }

  private async runSync(force: boolean): Promise<void> {
    if (!this.active || this.p.needsRepair || !this.p.server) return;
    const token = await this.safe(() => this.deps.token.get());
    if (!token) {
      this.p.paired = false;
      await this.save();
      this.changed(true);
      return;
    }
    const now = this.deps.now();
    if (!force && now < this.backoffUntil) return;
    const server = this.p.server;

    if (force || this.p.lastRefreshAt === null || now - this.p.lastRefreshAt >= REFRESH_EVERY_MS) {
      if (!(await this.refresh(server, token))) return this.fail();
      if (this.p.needsRepair) return this.finish();
    }

    let limit: number | undefined;
    for (let round = 0; round < 40; round++) {
      // Stop if the user switched off or disconnected while a call was out.
      if (!this.active || this.p.server !== server) return;
      const batch = this.buffer.nextBatch(limit);
      if (!batch.length) break;
      const result = await ingest(this.deps.fetch, server, token, batch.map(b => b.record));
      if (result.status === 'ok') {
        // Refused records go too: the server will never take them.
        this.buffer.settle(batch);
        this.p.lastSyncAt = this.deps.now();
        limit = undefined;
      } else if (result.status === 'split') {
        if (batch.length === 1) this.buffer.settle(batch);
        else limit = Math.max(1, Math.floor(batch.length / 2));
      } else if (result.status === 'repair') {
        this.p.needsRepair = true;
        break;
      } else {
        return this.fail();
      }
    }
    if (!this.p.needsRepair && this.p.lastSyncAt === null) this.p.lastSyncAt = this.deps.now();
    return this.finish();
  }

  private async finish(): Promise<void> {
    this.offline = false;
    this.backoffMs = 0;
    this.backoffUntil = 0;
    await this.save();
    await this.saveRecords();
    this.changed();
  }

  private async fail(): Promise<void> {
    this.offline = true;
    this.backoffMs = Math.min(BACKOFF_MAX_MS, this.backoffMs ? this.backoffMs * 2 : BACKOFF_START_MS);
    this.backoffUntil = this.deps.now() + this.backoffMs;
    await this.save();
    await this.saveRecords();
    this.changed();
  }

  /** Returns false if the server couldn't be reached. */
  private async refresh(server: string, token: string): Promise<boolean> {
    const settings = await getSettings(this.deps.fetch, server, token, this.p.settingsEtag);
    if (settings.status === 'retry') return false;
    if (settings.status === 'repair') {
      this.p.needsRepair = true;
      return true;
    }
    let config = false;
    if (settings.status === 'ok') {
      this.p.settings = settings.settings;
      this.p.settingsEtag = settings.etag;
      this.buffer.purge(this.tombstones());
      config = true;
    }

    const manifest = await getManifest(this.deps.fetch, server, token);
    if (manifest) {
      const current: Record<string, string | undefined> = {};
      for (const id of Object.keys(this.deps.bundled)) {
        const remote = this.p.definitions[id];
        const shipped = this.deps.bundled[id].version;
        current[id] = remote && compareDefinitionVersions(remote.version, shipped) > 0 ? remote.version : shipped;
      }
      const result = await verifyDefinitionUpdate({
        manifest, publicKey: this.deps.publicKeys, current, bundled: this.deps.bundled,
        coreVersion: this.deps.collectorVersion,
        fetchFile: id => getDefinitionFile(this.deps.fetch, server, token, id),
      });
      for (const { def, raw } of result.accepted) {
        this.p.definitions[def.id] = { version: def.version, raw };
        config = true;
      }
    }
    this.p.lastRefreshAt = this.deps.now();
    if (config) this.changed(true);
    return true;
  }
}
