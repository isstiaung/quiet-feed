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
import { SiteDefinitionLike, compareDefinitionVersions, looksLikeDefinition, privacyFloorOk, semverLte, verifyDefinitionUpdate } from './definitions';
import { RateLimit, recordAllowed } from './gate';
import { isUlid, ulid } from './ulid';

export const SOURCE = 'quietfeed-android';
export const REFRESH_EVERY_MS = 6 * 60 * 60_000;
export const BACKOFF_START_MS = 30_000;
export const BACKOFF_MAX_MS = 30 * 60_000;
/** The most messages taken from pages in a minute: far more than reading makes. */
export const MAX_PAGE_MESSAGES_PER_MINUTE = 1_200;
/** The settings the collector in a page uses. Nothing else the server sent goes into a page. */
export const PAGE_SETTINGS = ['thresholds', 'exclusions', 'text_policy', 'caps'];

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
  /** The signing keys this build trusted when those definitions were accepted. */
  definitionsKeys: string | null;
  /**
   * The newest version taken for each site, kept through pairing again and
   * through a definition being dropped, so an older signed one can't be put
   * back in its place. Disconnect forgets it with everything else.
   */
  definitionsSeen: Record<string, string>;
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
  private syncingForced = false;
  /** Goes up on pair and disconnect, so a call that was out when either happened is ignored. */
  private generation = 0;
  private snapshot: ReportState | null = null;
  private loading: Promise<void> | null = null;
  /** Saves that have already started a send of their own. */
  private savesSent = new Set<string>();
  private pageMessages = new RateLimit(MAX_PAGE_MESSAGES_PER_MINUTE, 60_000);
  /** The definitions the pages run with, worked out once per change. */
  private gate: { version: number; definitions: SiteDefinitionLike[] } | null = null;

  constructor(private deps: ReporterDeps) {
    this.p = this.blank();
  }

  private blank(): Persisted {
    return {
      enabled: false, server: null, deviceId: '', deviceName: '', paired: false, needsRepair: false,
      settings: null, settingsEtag: null, definitions: {}, definitionsKeys: null, definitionsSeen: {}, lastSyncAt: null, lastRefreshAt: null,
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
    if (!this.p.definitionsSeen || typeof this.p.definitionsSeen !== 'object') this.p.definitionsSeen = {};
    try {
      this.recheckDefinitions();
    } catch {
      // Stored definitions that can't even be checked are dropped; the ones
      // this build ships are used.
      this.p.definitions = {};
    }
    // Paired means a token is really there. A read that fails says nothing
    // either way, so the pairing is left alone.
    if (this.p.paired) {
      const stored = await this.readToken();
      if (stored.read && !stored.token) this.p.paired = false;
    }
    if (this.collecting) {
      try {
        this.buffer.restore(JSON.parse((await this.deps.records.get()) || 'null'));
      } catch { /* a damaged file is dropped */ }
    } else {
      // Off, unpaired or refused by the server: nothing may be left waiting.
      await this.dropRecords();
    }
    this.changed(true);
  }

  private keysMark(): string {
    return this.deps.publicKeys.join(',');
  }

  /** The stored definition for a site, if this build would still accept it. */
  private storedDefinition(id: string): SiteDefinitionLike | null {
    const bundled = this.deps.bundled[id];
    const remote = Object.prototype.hasOwnProperty.call(this.p.definitions, id) ? this.p.definitions[id] : null;
    if (!bundled || !remote || this.p.definitionsKeys !== this.keysMark()) return null;
    if (compareDefinitionVersions(remote.version, bundled.version) <= 0) return null;
    try {
      const parsed = JSON.parse(remote.raw);
      if (!looksLikeDefinition(parsed) || parsed.id !== id || parsed.version !== remote.version) return null;
      if (!semverLte(parsed.min_core, this.deps.collectorVersion)) return null;
      // The private pages this build ships are a floor an update may not go under.
      return privacyFloorOk(parsed, bundled) ? parsed : null;
    } catch {
      return null;
    }
  }

  /**
   * A definition was checked when it was downloaded, by the build that was
   * installed then. After an app update the shipped private pages, the
   * trusted keys or the collector may differ, so what is stored is checked
   * again and dropped if this build would not have taken it.
   */
  private recheckDefinitions(): void {
    // Versions seen under other keys say nothing about what these keys sign.
    if (this.p.definitionsKeys !== this.keysMark()) this.p.definitionsSeen = {};
    for (const id of Object.keys(this.p.definitions)) {
      if (!this.storedDefinition(id)) delete this.p.definitions[id];
    }
    this.p.definitionsKeys = this.keysMark();
  }

  private async dropRecords(): Promise<void> {
    this.buffer.clear();
    this.buffer.dirty = false;
    await this.safe(() => this.deps.records.remove());
  }

  /** The stored token, and whether the storage could be read at all. */
  private async readToken(): Promise<{ read: boolean; token: string | null }> {
    try {
      return { read: true, token: (await this.deps.token.get()) || null };
    } catch {
      return { read: false, token: null };
    }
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

  /** Whether pages may collect: on, paired, and the server still takes this phone. */
  private get collecting(): boolean {
    return this.active && !this.p.needsRepair;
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
    try {
      if (this.buffer.size) await this.deps.records.set(JSON.stringify(this.buffer.snapshot()));
      else await this.deps.records.remove();
    } catch {
      // The write failed (storage full): try again on the next save.
      this.buffer.dirty = true;
    }
  }

  /**
   * Switching off stops collection at once and deletes whatever was still
   * waiting, so "off" means nothing more leaves the phone. The pairing stays.
   */
  async setEnabled(enabled: boolean): Promise<void> {
    if (this.p.enabled === enabled) return;
    this.p.enabled = enabled;
    // A refresh already on its way stops at its next step.
    if (!enabled) this.generation++;
    // The file is removed whether or not anything is in memory: records
    // can be on disk that were never read back in.
    if (!enabled) await this.dropRecords();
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
    this.generation++;
    // Whatever was waiting was gathered for the pairing before this one.
    await this.dropRecords();
    this.p = {
      ...this.p, server, deviceName: result.deviceName, paired: true, needsRepair: false,
      settings: null, settingsEtag: null, definitions: {}, definitionsKeys: this.keysMark(), lastRefreshAt: null, lastSyncAt: null,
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
    this.generation++;
    await this.safe(() => this.deps.token.remove());
    await this.dropRecords();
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
    if (!this.collecting || !isUlid(this.p.deviceId)) return null;
    const definitions = Object.keys(this.deps.bundled).map(id => this.storedDefinition(id) || this.deps.bundled[id]);
    // The server's settings also list what you have deleted (sites,
    // accounts, days). The app applies those itself; a page has no use for
    // them, and the site could read them there.
    const all = this.p.settings || {};
    const settings: Record<string, any> = {};
    for (const key of PAGE_SETTINGS) if (Object.prototype.hasOwnProperty.call(all, key)) settings[key] = all[key];
    return { deviceId: this.p.deviceId, settings, definitions };
  }

  private gateDefinitions(): SiteDefinitionLike[] {
    if (!this.gate || this.gate.version !== this.configVersion) {
      const config = this.collectorConfig();
      this.gate = { version: this.configVersion, definitions: config ? config.definitions : [] };
    }
    return this.gate.definitions;
  }

  /**
   * A message from a page. Only records from the sites this app shows, made
   * for this device, about the site the page is on, are kept. Whatever a
   * page sends, this returns true or false and nothing else happens.
   */
  accept(data: string, sourceUrl: string): boolean {
    try {
      return this.take(data, sourceUrl);
    } catch {
      return false;
    }
  }

  private take(data: string, sourceUrl: string): boolean {
    if (!this.collecting || !this.deps.isSiteUrl(sourceUrl)) return false;
    if (typeof data !== 'string' || !this.pageMessages.allow(this.deps.now())) return false;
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
    if (!recordAllowed(record, { pageUrl: sourceUrl, definitions: this.gateDefinitions(), bundled: this.deps.bundled, now: this.deps.now() })) return false;
    const kept = this.buffer.add(record, this.tombstones());
    if (kept) this.changed();
    // A saved post is something you look for on the dashboard straight
    // away, so it is sent now instead of at the next round, and so is taking
    // the save back. Later copies of the same one don't start another send.
    const savedOrBack = typeof record.saved_at === 'number' ? record.saved_at : record.unsaved_at;
    if (kept && record.type === 'item' && typeof savedOrBack === 'number') {
      const mark = String(record.id) + ':' + savedOrBack;
      if (!this.savesSent.has(mark)) {
        if (this.savesSent.size >= 200) this.savesSent.clear();
        this.savesSent.add(mark);
        void this.sync().catch(() => undefined);
      }
    }
    return kept;
  }

  /** The collector refused these remote definitions: go back to the shipped ones. */
  private async dropDefinitions(ids: unknown[]): Promise<void> {
    let dropped = false;
    for (const id of ids) {
      if (typeof id === 'string' && Object.prototype.hasOwnProperty.call(this.p.definitions, id)) {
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
      this.syncingForced = force;
      this.syncing = this.runSync(force).finally(() => { this.syncing = null; });
      return this.syncing;
    }
    // A forced call (Send now, pairing, switching on) is not swallowed by an
    // ordinary one that happens to be running: it runs straight after it.
    if (force && !this.syncingForced) return this.syncing.then(() => this.sync(true), () => this.sync(true));
    return this.syncing;
  }

  private async runSync(force: boolean): Promise<void> {
    if (!this.active || this.p.needsRepair || !this.p.server) return;
    const generation = this.generation;
    const stale = () => generation !== this.generation;
    const stored = await this.readToken();
    if (stale()) return;
    // Storage that can't be read right now: try again at the next sync.
    if (!stored.read) return;
    const token = stored.token;
    if (!token) {
      this.p.paired = false;
      await this.dropRecords();
      await this.save();
      this.changed(true);
      return;
    }
    const now = this.deps.now();
    // A wait that ends further off than the longest wait there is came from a
    // clock that has since been set back.
    if (!force && now < this.backoffUntil && this.backoffUntil - now <= BACKOFF_MAX_MS) return;
    const server = this.p.server;

    // A last refresh in the future is the same: the clock moved, so refresh.
    const last = this.p.lastRefreshAt;
    if (force || last === null || last > now || now - last >= REFRESH_EVERY_MS) {
      const refreshed = await this.refresh(server, token, stale);
      if (refreshed === 'stale') return;
      if (refreshed === 'retry') return this.fail();
      if (this.p.needsRepair) {
        await this.dropRecords();
        return this.finish();
      }
    }

    let limit: number | undefined;
    for (let round = 0; round < 40; round++) {
      // Stop if the user switched off or disconnected while a call was out.
      if (stale() || !this.active || this.p.server !== server) return;
      const batch = this.buffer.nextBatch(limit);
      if (!batch.length) break;
      const result = await ingest(this.deps.fetch, server, token, batch.map(b => b.record));
      if (stale()) return;
      if (result.status === 'ok') {
        // Refused records go too: the server will never take them.
        this.buffer.settle(batch);
        this.p.lastSyncAt = this.deps.now();
        limit = undefined;
      } else if (result.status === 'split') {
        if (batch.length === 1) this.buffer.settle(batch);
        else limit = Math.max(1, Math.floor(batch.length / 2));
      } else if (result.status === 'repair') {
        // The server no longer takes this phone: stop collecting, keep nothing.
        this.p.needsRepair = true;
        await this.dropRecords();
        this.changed(true);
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

  /**
   * 'retry' if the server couldn't be reached; 'stale' if the phone was
   * disconnected or paired again while a call was out, in which case nothing
   * the server sent is kept.
   */
  private async refresh(server: string, token: string, stale: () => boolean): Promise<'ok' | 'retry' | 'stale'> {
    const settings = await getSettings(this.deps.fetch, server, token, this.p.settingsEtag);
    if (stale()) return 'stale';
    if (settings.status === 'retry') return 'retry';
    if (settings.status === 'repair') {
      this.p.needsRepair = true;
      this.changed(true);
      return 'ok';
    }
    let config = false;
    if (settings.status === 'ok') {
      this.p.settings = settings.settings;
      this.p.settingsEtag = settings.etag;
      this.buffer.purge(this.tombstones());
      config = true;
    }

    const manifest = await getManifest(this.deps.fetch, server, token);
    if (stale()) return 'stale';
    if (manifest) {
      const current: Record<string, string | undefined> = {};
      for (const id of Object.keys(this.deps.bundled)) {
        const stored = this.storedDefinition(id);
        current[id] = stored ? stored.version : this.deps.bundled[id].version;
        // Nothing older than, or the same as, the newest one ever taken.
        const seen = this.p.definitionsSeen[id];
        if (typeof seen === 'string' && compareDefinitionVersions(seen, current[id] as string) > 0) current[id] = seen;
      }
      const result = await verifyDefinitionUpdate({
        manifest, publicKey: this.deps.publicKeys, current, bundled: this.deps.bundled,
        coreVersion: this.deps.collectorVersion,
        fetchFile: id => getDefinitionFile(this.deps.fetch, server, token, id),
      });
      if (stale()) return 'stale';
      for (const { def, raw } of result.accepted) {
        this.p.definitions[def.id] = { version: def.version, raw };
        this.p.definitionsSeen[def.id] = def.version;
        config = true;
      }
      this.p.definitionsKeys = this.keysMark();
    }
    this.p.lastRefreshAt = this.deps.now();
    if (config) this.changed(true);
    return 'ok';
  }
}
