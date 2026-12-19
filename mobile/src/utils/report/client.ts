/**
 * The calls this app makes to the user's own Rot Report server (its
 * spec/api.md). Every call goes to the address the user typed, over https,
 * with a send-only token. Nothing here reads the user's data back.
 */
import type { CaptureRecord } from './buffer';

export interface HttpResponse {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type Fetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<HttpResponse>;

/** How long any one call may take. The phone's own network layer never gives up. */
export const CALL_TIMEOUT_MS = 30_000;

/**
 * A fetch that fails when the server hasn't answered in time, so a
 * connection that is accepted and then left hanging can't stop all sending.
 * Reading the body has the same limit.
 */
export function withTimeout(fetch: Fetch, ms: number = CALL_TIMEOUT_MS): Fetch {
  const limit = <T>(work: Promise<T>): Promise<T> => new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out')), ms);
    work.then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); },
    );
  });
  return async (url, init) => {
    const response = await limit(fetch(url, init));
    return {
      status: response.status,
      headers: response.headers,
      text: () => limit(response.text()),
      arrayBuffer: () => limit(response.arrayBuffer()),
    };
  };
}

/**
 * Tidies a typed server address. Only https is accepted: the token and the
 * records travel in the request. Returns null for anything else.
 */
export function normalizeServer(input: string): string | null {
  let text = (input || '').trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = 'https://' + text;
  const m = /^https:\/\/([a-z0-9.-]+(?::\d{1,5})?)((?:\/[A-Za-z0-9._~-]+)*)\/?$/i.exec(text);
  if (!m || !/[a-z0-9]/i.test(m[1]) || m[1].startsWith('.') || m[1].indexOf('..') >= 0) return null;
  return 'https://' + m[1].toLowerCase() + m[2];
}

/** Pairing codes are 10 characters, shown as ABCDE-12345. */
export function normalizeCode(input: string): string | null {
  const code = (input || '').toUpperCase().replace(/[\s-]/g, '');
  return /^[0-9A-Z]{10}$/.test(code) ? code.slice(0, 5) + '-' + code.slice(5) : null;
}

async function json(response: HttpResponse): Promise<any> {
  try {
    return JSON.parse(await response.text());
  } catch {
    return null;
  }
}

export type PairResult =
  | { ok: true; token: string; deviceName: string }
  | { ok: false; reason: 'bad_code' | 'too_many' | 'unreachable' | 'unexpected' };

export async function pair(fetch: Fetch, server: string, code: string, deviceName?: string): Promise<PairResult> {
  const name = (deviceName || '').replace(/[^\x20-\x7e]/g, '').trim().slice(0, 60);
  let response: HttpResponse;
  try {
    response = await fetch(server + '/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(name ? { code, device_name: name } : { code }),
    });
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
  if (response.status === 400) return { ok: false, reason: 'bad_code' };
  if (response.status === 429) return { ok: false, reason: 'too_many' };
  const body = await json(response);
  if (response.status !== 201 || !body || typeof body.token !== 'string' || !/^idt_[A-Za-z0-9_-]{8,}$/.test(body.token)) {
    return { ok: false, reason: 'unexpected' };
  }
  return { ok: true, token: body.token, deviceName: typeof body.device_name === 'string' ? body.device_name.slice(0, 80) : '' };
}

function auth(token: string): Record<string, string> {
  return { Authorization: 'Bearer ' + token };
}

export type IngestResult =
  | { status: 'ok'; rejected: string[] }
  | { status: 'repair' }
  | { status: 'split' }
  | { status: 'retry' };

export async function ingest(fetch: Fetch, server: string, token: string, records: CaptureRecord[]): Promise<IngestResult> {
  let response: HttpResponse;
  try {
    response = await fetch(server + '/ingest', {
      method: 'POST',
      headers: { ...auth(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ records }),
    });
  } catch {
    return { status: 'retry' };
  }
  if (response.status === 401) return { status: 'repair' };
  if (response.status === 413) return { status: 'split' };
  if (response.status !== 200) return { status: 'retry' };
  const body = await json(response);
  const rejected = body && Array.isArray(body.rejected)
    ? body.rejected.map((r: any) => (r && typeof r.id === 'string' ? r.id : '')).filter(Boolean)
    : [];
  return { status: 'ok', rejected };
}

export type SettingsResult =
  | { status: 'ok'; settings: Record<string, any>; etag: string | null }
  | { status: 'unchanged' }
  | { status: 'repair' }
  | { status: 'retry' };

export async function getSettings(fetch: Fetch, server: string, token: string, etag: string | null): Promise<SettingsResult> {
  let response: HttpResponse;
  try {
    const headers = auth(token);
    if (etag) headers['If-None-Match'] = etag;
    response = await fetch(server + '/settings', { method: 'GET', headers });
  } catch {
    return { status: 'retry' };
  }
  if (response.status === 304) return { status: 'unchanged' };
  if (response.status === 401) return { status: 'repair' };
  if (response.status !== 200) return { status: 'retry' };
  const body = await json(response);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { status: 'retry' };
  return { status: 'ok', settings: body, etag: response.headers.get('ETag') };
}

/** The signed list of site definitions, or null if it couldn't be had. */
export async function getManifest(fetch: Fetch, server: string, token: string): Promise<unknown | null> {
  try {
    const response = await fetch(server + '/definitions/manifest.json', { method: 'GET', headers: auth(token) });
    return response.status === 200 ? await json(response) : null;
  } catch {
    return null;
  }
}

/** The exact bytes of one site definition. Throws if it couldn't be had. */
export async function getDefinitionFile(fetch: Fetch, server: string, token: string, id: string): Promise<Uint8Array> {
  if (!/^[a-z0-9_]+$/.test(id)) throw new Error('bad id');
  const response = await fetch(`${server}/definitions/${id}.json`, { method: 'GET', headers: auth(token) });
  if (response.status !== 200) throw new Error('status ' + response.status);
  return new Uint8Array(await response.arrayBuffer());
}
