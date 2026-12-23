/**
 * Checks site definitions fetched from the user's Rot Report server before
 * the collector may use them. A definition says which parts of a page the
 * collector reads, so an unchecked one could make it read a private page.
 *
 * The steps are Rot Report's (its spec/signing.md):
 *   1. The list of sites is signed with the key shipped in this build.
 *   2. Each file matches the hash in that signed list.
 *   3. A new definition keeps every private page the shipped one lists.
 * Anything that fails is left out, and the shipped definition is used.
 *
 * The collector checks each definition's full shape itself and reports any
 * it refuses; see `dropDefinition` in reporter.ts.
 */
import { base64Decode, toHex, utf8Decode, utf8Encode } from './bytes';

export interface ManifestEntry {
  id: string;
  version: string;
  sha256: string;
  min_core: string;
}

export interface DefinitionsManifest {
  sites: ManifestEntry[];
  signature: string;
}

export interface SiteDefinitionLike {
  id: string;
  version: string;
  min_core: string;
  hosts: string[];
  private_surfaces?: unknown[];
  [key: string]: unknown;
}

/**
 * The signature and hash code is loaded when first needed, not when the app
 * starts. If the phone's JavaScript engine can't run it, remote definitions
 * are refused and the shipped ones are used; the app itself is unaffected.
 */
function ed25519Verify(signature: Uint8Array, message: Uint8Array, key: Uint8Array): boolean {
  const lib = require('@noble/curves/ed25519.js') as typeof import('@noble/curves/ed25519.js');
  return lib.ed25519.verify(signature, message, key);
}

/** Keys sorted at every level, no spaces. What the signature covers. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(v => canonicalJson(v === undefined ? null : v)).join(',')}]`;
  const o = value as Record<string, unknown>;
  const keys = Object.keys(o).filter(k => o[k] !== undefined).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
}

export function sha256Hex(bytes: Uint8Array): string {
  const lib = require('@noble/hashes/sha2.js') as typeof import('@noble/hashes/sha2.js');
  return toHex(lib.sha256(bytes));
}

export function isPlaceholderKey(key: string): boolean {
  return !key || !key.trim() || key.trim() === 'REPLACE_WITH_PUBLIC_KEY';
}

/**
 * True if any one of the given keys signed the manifest. A build carries the
 * current key and a standby, so a lost key can be retired without a reinstall.
 */
export function verifyManifestSignature(manifest: unknown, publicKeys: string | readonly string[]): manifest is DefinitionsManifest {
  const keys = (typeof publicKeys === 'string' ? [publicKeys] : publicKeys).filter(k => !isPlaceholderKey(k));
  if (!keys.length) return false;
  const m = manifest as DefinitionsManifest;
  if (!m || !Array.isArray(m.sites) || typeof m.signature !== 'string') return false;
  if (!m.sites.every(isManifestEntry)) return false;
  const signature = base64Decode(m.signature);
  if (!signature || signature.length !== 64) return false;
  const message = utf8Encode(canonicalJson(m.sites));
  return keys.some(text => {
    try {
      const key = base64Decode(text);
      return !!key && key.length === 32 && ed25519Verify(signature, message, key);
    } catch {
      return false;
    }
  });
}

function isManifestEntry(e: unknown): e is ManifestEntry {
  const x = e as ManifestEntry;
  return !!x && typeof x.id === 'string' && /^[a-z0-9_]+$/.test(x.id) && typeof x.version === 'string' &&
    typeof x.sha256 === 'string' && typeof x.min_core === 'string';
}

/** a <= b for plain x.y.z versions. */
export function semverLte(a: string, b: string): boolean {
  const pa = a.split('.').map(n => parseInt(n, 10) || 0);
  const pb = b.split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x < y;
  }
  return true;
}

/** Compares `YYYY.MM.DD-n`: the date as text, then n as a number. */
export function compareDefinitionVersions(a: string, b: string): number {
  const [da = '', na = '0'] = a.split('-');
  const [db = '', nb = '0'] = b.split('-');
  if (da !== db) return da < db ? -1 : 1;
  return (parseInt(na, 10) || 0) - (parseInt(nb, 10) || 0);
}

/**
 * A new definition may add private pages, never drop one the build ships.
 * Nor may it name a host the build doesn't: the hosts decide which pages
 * get a collector at all.
 */
export function privacyFloorOk(candidate: SiteDefinitionLike, bundled: SiteDefinitionLike | undefined): boolean {
  if (!bundled) return true;
  const known = new Set(bundled.hosts.map(h => h.toLowerCase()));
  if (!candidate.hosts.length || !candidate.hosts.every(h => known.has(h.toLowerCase()))) return false;
  const have = new Set((candidate.private_surfaces || []).map(canonicalJson));
  return (bundled.private_surfaces || []).every(c => have.has(canonicalJson(c)));
}

/** The least a definition must have for this app to hand it on. */
export function looksLikeDefinition(value: unknown): value is SiteDefinitionLike {
  const d = value as SiteDefinitionLike;
  return !!d && typeof d === 'object' && !Array.isArray(d) &&
    typeof d.id === 'string' && typeof d.version === 'string' && typeof d.min_core === 'string' &&
    Array.isArray(d.hosts) && d.hosts.every(h => typeof h === 'string') &&
    (d.private_surfaces === undefined || Array.isArray(d.private_surfaces));
}

export interface VerifyOptions {
  manifest: unknown;
  /** One key, or the current and standby keys. */
  publicKey: string | readonly string[];
  /** Returns the exact bytes of `/definitions/<id>.json`. */
  fetchFile: (id: string) => Promise<Uint8Array>;
  /** Version already in use for each site (last accepted, or shipped). */
  current: Record<string, string | undefined>;
  /** Definitions shipped with the build. Only these sites are accepted. */
  bundled: Record<string, SiteDefinitionLike | undefined>;
  /** Version of the collector in this build. */
  coreVersion: string;
}

export interface VerifyResult {
  manifestValid: boolean;
  accepted: Array<{ def: SiteDefinitionLike; raw: string }>;
  rejected: Array<{ id: string; reason: string }>;
  skipped: Array<{ id: string; reason: string }>;
}

export async function verifyDefinitionUpdate(o: VerifyOptions): Promise<VerifyResult> {
  const result: VerifyResult = { manifestValid: false, accepted: [], rejected: [], skipped: [] };
  if (!verifyManifestSignature(o.manifest, o.publicKey)) return result;
  result.manifestValid = true;
  for (const entry of o.manifest.sites) {
    // This app shows two sites. A definition for any other is of no use here.
    if (!o.bundled[entry.id]) continue;
    const have = o.current[entry.id];
    if (have !== undefined && compareDefinitionVersions(entry.version, have) <= 0) continue;
    if (!semverLte(entry.min_core, o.coreVersion)) {
      result.skipped.push({ id: entry.id, reason: `needs collector ${entry.min_core}` });
      continue;
    }
    let bytes: Uint8Array;
    try {
      bytes = await o.fetchFile(entry.id);
    } catch (e) {
      result.rejected.push({ id: entry.id, reason: 'fetch failed' });
      continue;
    }
    let hash: string;
    try {
      hash = sha256Hex(bytes);
    } catch {
      result.rejected.push({ id: entry.id, reason: 'could not hash' });
      continue;
    }
    if (hash !== entry.sha256.toLowerCase()) {
      result.rejected.push({ id: entry.id, reason: 'sha256 mismatch' });
      continue;
    }
    const raw = utf8Decode(bytes);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      result.rejected.push({ id: entry.id, reason: 'not JSON' });
      continue;
    }
    if (!looksLikeDefinition(parsed)) {
      result.rejected.push({ id: entry.id, reason: 'not a site definition' });
      continue;
    }
    if (parsed.id !== entry.id || parsed.version !== entry.version || parsed.min_core !== entry.min_core) {
      result.rejected.push({ id: entry.id, reason: 'file does not match its manifest entry' });
      continue;
    }
    if (!privacyFloorOk(parsed, o.bundled[entry.id])) {
      result.rejected.push({ id: entry.id, reason: 'removes a private page the build protects, or names another site' });
      continue;
    }
    result.accepted.push({ def: parsed, raw });
  }
  return result;
}
