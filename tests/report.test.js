/**
 * Reporting to Rot Report, without a phone or a server: the checks on site
 * definitions, the buffer of waiting records, the server calls, and the
 * reporter that ties them together. Storage, network and clock are fakes.
 */
const crypto = require('crypto');
const path = require('path');

// The compiled app code needs the app's own packages.
process.env.NODE_PATH = path.resolve(__dirname, '../mobile/node_modules');
require('module').Module._initPaths();

const { createReporter } = require('./helpers');
const bytes = require('./.compiled/utils/report/bytes.js');
const defs = require('./.compiled/utils/report/definitions.js');
const { RecordBuffer, tombstoneCovers, MAX_BATCH_RECORDS, MAX_BUFFERED, MAX_BUFFERED_BYTES } = require('./.compiled/utils/report/buffer.js');
const client = require('./.compiled/utils/report/client.js');
const { Reporter, BACKOFF_START_MS, REFRESH_EVERY_MS, MAX_PAGE_MESSAGES_PER_MINUTE } = require('./.compiled/utils/report/reporter.js');
const { ulid, isUlid } = require('./.compiled/utils/report/ulid.js');
const rot = require('./.compiled/generated/rotReport.js');
const text = require('./.compiled/utils/report/text.js');
const background = require('./.compiled/utils/report/background.js');
const appFilters = require('./.compiled/utils/filters.js');

const report = createReporter();
const check = report.check;

// ── A signing key and a manifest, made the way Rot Report's publisher does ──
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const PUBLIC_KEY = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
const standby = crypto.generateKeyPairSync('ed25519');
const STANDBY_KEY = standby.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const sign = sites => crypto.sign(null, Buffer.from(defs.canonicalJson(sites)), privateKey).toString('base64');

const BUNDLED = {
  x: { id: 'x', version: '2026.12.17-1', min_core: '0.1.0', hosts: ['x.com'], private_surfaces: [{ path: '^/messages' }, { path: '^/i/chat' }] },
  instagram: { id: 'instagram', version: '2026.12.17-1', min_core: '0.1.0', hosts: ['instagram.com'], private_surfaces: [{ path: '^/direct' }] },
};
const newer = (id, extra = {}) => JSON.stringify({ ...BUNDLED[id], version: '2026.12.18-1', ...extra });
function manifestFor(files, entryExtra = {}) {
  const sites = Object.keys(files).map(id => {
    const d = JSON.parse(files[id]);
    return { id, version: d.version, sha256: sha(files[id]), min_core: d.min_core, ...(entryExtra[id] || {}) };
  });
  return { sites, signature: sign(sites) };
}
const verify = (manifest, files, extra = {}) => defs.verifyDefinitionUpdate({
  manifest, publicKey: PUBLIC_KEY, bundled: BUNDLED, coreVersion: '0.1.0',
  current: { x: BUNDLED.x.version, instagram: BUNDLED.instagram.version },
  fetchFile: async id => new Uint8Array(Buffer.from(files[id])),
  ...extra,
});

function unitBytes() {
  const S = 'bytes';
  const text = 'héllo ✓ 😀   end';
  check(S, 'UTF-8 encodes like the platform', Buffer.from(bytes.utf8Encode(text)).equals(Buffer.from(text)), '');
  check(S, 'UTF-8 decodes back', bytes.utf8Decode(new Uint8Array(Buffer.from(text))) === text, '');
  check(S, 'UTF-8 length without encoding', bytes.utf8Length(text) === Buffer.byteLength(text), String(bytes.utf8Length(text)));
  const raw = crypto.randomBytes(47);
  check(S, 'base64 decodes', Buffer.from(bytes.base64Decode(raw.toString('base64'))).equals(raw), '');
  check(S, 'base64 refuses other text', bytes.base64Decode('not base64!') === null, '');
  check(S, 'hex', bytes.toHex(new Uint8Array([0, 15, 255])) === '000fff', '');
  const id = ulid(1765900000000, () => 0.5);
  check(S, 'device id is a ULID', isUlid(id) && id.length === 26 && isUlid(ulid()), id);
  check(S, 'ULIDs sort by time', ulid(1000, () => 0.9) < ulid(2000, () => 0.1), '');
}

async function unitDefinitions() {
  const S = 'definitions';
  check(S, 'canonical JSON sorts keys and drops spaces', defs.canonicalJson({ b: [1, { z: null, a: 'x' }], a: true }) === '{"a":true,"b":[1,{"a":"x","z":null}]}', defs.canonicalJson({ b: 1 }));
  check(S, 'hash matches the platform', defs.sha256Hex(new Uint8Array(Buffer.from('abc'))) === sha('abc'), '');
  check(S, 'versions compare by date, then number', defs.compareDefinitionVersions('2026.12.17-10', '2026.12.17-9') > 0 &&
    defs.compareDefinitionVersions('2026.12.18-1', '2026.12.17-9') > 0 && defs.compareDefinitionVersions('2026.12.17-1', '2026.12.17-1') === 0, '');
  check(S, 'collector versions compare', defs.semverLte('0.1.0', '0.1.0') && defs.semverLte('0.1.0', '0.2.0') && !defs.semverLte('0.2.0', '0.1.9'), '');

  let files = { x: newer('x') };
  let r = await verify(manifestFor(files), files);
  check(S, 'a signed, newer definition is accepted', r.manifestValid && r.accepted.length === 1 && r.accepted[0].def.version === '2026.12.18-1' && r.accepted[0].raw === files.x, JSON.stringify(r));

  const forged = manifestFor(files);
  forged.sites[0].version = '2026.12.19-1';
  r = await verify(forged, files);
  check(S, 'a manifest changed after signing is refused', !r.manifestValid && r.accepted.length === 0, JSON.stringify(r));

  const other = crypto.generateKeyPairSync('ed25519');
  const wrongKey = manifestFor(files);
  wrongKey.signature = crypto.sign(null, Buffer.from(defs.canonicalJson(wrongKey.sites)), other.privateKey).toString('base64');
  r = await verify(wrongKey, files);
  check(S, 'a manifest signed with another key is refused', !r.manifestValid, JSON.stringify(r));

  const byStandby = manifestFor(files);
  byStandby.signature = crypto.sign(null, Buffer.from(defs.canonicalJson(byStandby.sites)), standby.privateKey).toString('base64');
  r = await verify(byStandby, files);
  check(S, 'the standby key alone is not trusted unless the build carries it', !r.manifestValid, '');
  r = await verify(byStandby, files, { publicKey: [PUBLIC_KEY, STANDBY_KEY] });
  check(S, 'a manifest signed with the standby key is accepted', r.manifestValid && r.accepted.length === 1, JSON.stringify(r));
  r = await verify(manifestFor(files), files, { publicKey: [PUBLIC_KEY, STANDBY_KEY] });
  check(S, 'and so is one signed with the current key', r.manifestValid && r.accepted.length === 1, JSON.stringify(r));
  r = await verify(wrongKey, files, { publicKey: [PUBLIC_KEY, STANDBY_KEY] });
  check(S, 'a third key is still refused', !r.manifestValid, '');
  r = await verify(manifestFor(files), files, { publicKey: ['REPLACE_WITH_PUBLIC_KEY', ''] });
  check(S, 'placeholder keys trust nothing', !r.manifestValid, '');
  r = await verify(manifestFor(files), files, { publicKey: 'REPLACE_WITH_PUBLIC_KEY' });
  check(S, 'nothing is accepted while the key is a placeholder', !r.manifestValid, JSON.stringify(r));
  r = await verify({ sites: 'x', signature: 5 }, files);
  check(S, 'a malformed manifest is refused', !r.manifestValid, '');

  r = await verify(manifestFor(files), { x: files.x.replace('x.com', 'evil.test') });
  check(S, 'a file that doesn\'t match its hash is refused', r.accepted.length === 0 && r.rejected[0].reason === 'sha256 mismatch', JSON.stringify(r));

  files = { x: newer('x', { private_surfaces: [{ path: '^/messages' }] }) };
  r = await verify(manifestFor(files), files);
  check(S, 'a definition that drops a private page is refused', r.accepted.length === 0 && /private/.test(r.rejected[0].reason), JSON.stringify(r));
  files = { x: newer('x', { private_surfaces: [{ path: '^/i/chat' }, { path: '^/messages' }, { path: '^/settings' }] }) };
  r = await verify(manifestFor(files), files);
  check(S, 'a definition may add private pages', r.accepted.length === 1, JSON.stringify(r));

  files = { x: JSON.stringify(BUNDLED.x) };
  r = await verify(manifestFor(files), files);
  check(S, 'the version already in use is not fetched again', r.accepted.length === 0 && r.rejected.length === 0, JSON.stringify(r));
  files = { x: newer('x', { min_core: '9.0.0' }) };
  r = await verify(manifestFor(files), files);
  check(S, 'a definition for a newer collector waits', r.accepted.length === 0 && r.skipped.length === 1, JSON.stringify(r));
  files = { hn: JSON.stringify({ id: 'hn', version: '2026.12.18-1', min_core: '0.1.0', hosts: ['news.ycombinator.com'] }) };
  r = await verify(manifestFor(files), files);
  check(S, 'a site this app doesn\'t show is ignored', r.manifestValid && r.accepted.length === 0 && r.rejected.length === 0, JSON.stringify(r));
  files = { x: newer('x') };
  r = await verify(manifestFor(files, { x: { min_core: '0.0.1' } }), files);
  check(S, 'a file that disagrees with its manifest entry is refused', r.accepted.length === 0 && /manifest entry/.test(r.rejected[0].reason), JSON.stringify(r));
  files = { x: '["not", "a definition"]' };
  const odd = { sites: [{ id: 'x', version: '2026.12.18-1', sha256: sha(files.x), min_core: '0.1.0' }] };
  odd.signature = sign(odd.sites);
  r = await verify(odd, files);
  check(S, 'a file that isn\'t a definition is refused', r.accepted.length === 0 && r.rejected.length === 1, JSON.stringify(r));
  r = await verify(manifestFor({ x: newer('x') }), {}, { fetchFile: async () => { throw new Error('offline'); } });
  check(S, 'a file that can\'t be fetched is refused, not fatal', r.manifestValid && r.rejected[0].reason === 'fetch failed', JSON.stringify(r));

  const bare = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'report-bare.js')], { env: process.env, encoding: 'utf8' });
  check(S, 'the checks work without WebCrypto, TextDecoder or atob, which the phone lacks', bare.stdout === 'OK', bare.stdout + bare.stderr.slice(0, 300));
  const bare2 = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'report-bare.js'), 'no-encoder'], { env: process.env, encoding: 'utf8' });
  check(S, 'if the signature code can\'t load, nothing is accepted and nothing breaks', bare2.stdout === 'SAFE', bare2.stdout + bare2.stderr.slice(0, 300));

  const shipped = rot.DEFINITIONS_PUBLIC_KEYS;
  // Written out here on purpose. The keys come from mobile/vendor/rot-report,
  // and the list of hashes that guards those files sits beside them, so one
  // change could swap a key and its hash together. It can't also be this
  // line without anyone reading it. When Rot Report changes a key, change it
  // here in the same pull request and say so.
  check(S, 'the keys a site definition may be signed with are the two named in this test',
    shipped.join(' ') === 'FcJf1lcUdxF8NP9GqMD0nw0LEEwSqZ8/t1j8Jj/7P2Y= Gu55quy4afD+pbtwqHGoYWmvDyh3BWfIcLOYuqF19RM=', shipped.join(' '));
  check(S, 'the build ships two different real Ed25519 public keys', shipped.length === 2 && shipped[0] !== shipped[1] &&
    shipped.every(k => !defs.isPlaceholderKey(k) && (bytes.base64Decode(k) || []).length === 32), JSON.stringify(shipped));
  check(S, 'the shipped definitions are for the app\'s two sites', Object.keys(rot.BUNDLED_DEFINITIONS).sort().join() === 'instagram,x' &&
    Object.values(rot.BUNDLED_DEFINITIONS).every(defs.looksLikeDefinition), '');
  check(S, 'the shipped definitions protect messages', rot.BUNDLED_DEFINITIONS.x.private_surfaces.length > 0 && rot.BUNDLED_DEFINITIONS.instagram.private_surfaces.length > 0, '');
}

const visit = (id, extra = {}) => ({ type: 'visit', id, source: 'quietfeed-android', device_id: 'DEV', domain: 'x.com', url: 'https://x.com/home', started_at: 1000, utc_offset_min: 0, ...extra });
const item = (id, extra = {}) => ({ type: 'item', id, device_id: 'DEV', visit_id: 'v1', platform: 'x', platform_item_id: id, author: 'someone', first_seen_at: 1500, utc_offset_min: 0, ...extra });

function unitBuffer() {
  const S = 'buffer';
  let b = new RecordBuffer();
  check(S, 'takes records', b.add(visit('v1')) && b.add(item('i1')) && b.size === 2, String(b.size));
  check(S, 'refuses what isn\'t a record', !b.add({ type: 'visit' }) && !b.add({ type: 'cookie', id: 'x' }) && !b.add(null) && b.size === 2, '');
  check(S, 'refuses an oversized record', !b.add(item('big', { text: 'x'.repeat(60000) })), '');
  b.add(visit('v1', { open_ms: 9000 }));
  check(S, 'a newer copy replaces the older one', b.size === 2 && b.snapshot().records.find(r => r.id === 'v1').open_ms === 9000, '');

  const batch = b.nextBatch();
  b.add(visit('v1', { open_ms: 12000 }));
  b.settle(batch);
  check(S, 'a record updated while it was being sent is kept', b.size === 1 && b.snapshot().records[0].open_ms === 12000, JSON.stringify(b.snapshot().records));

  b = new RecordBuffer();
  for (let i = 0; i < 1200; i++) b.add(item('i' + i));
  check(S, 'a batch holds at most 500 records', b.nextBatch().length === MAX_BATCH_RECORDS && b.nextBatch(7).length === 7, String(b.nextBatch().length));
  b = new RecordBuffer();
  for (let i = 0; i < 400; i++) b.add(item('i' + i, { text: 'y'.repeat(4000) }));
  const size = Buffer.byteLength(JSON.stringify({ records: b.nextBatch().map(e => e.record) }));
  check(S, 'a batch stays under 1 MB', size < 1_000_000 && b.nextBatch().length < 400 && b.nextBatch().length > 100, String(size));
  b = new RecordBuffer();
  for (let i = 0; i < MAX_BUFFERED + 50; i++) b.add(item('i' + i));
  check(S, 'the oldest records go when the buffer is full', b.size === MAX_BUFFERED && !b.snapshot().records.some(r => r.id === 'i0') && b.snapshot().records.some(r => r.id === 'i' + (MAX_BUFFERED + 49)), String(b.size));
  // Few records, but huge ones: the size is capped too.
  const heavy = new RecordBuffer();
  const pad = 'x'.repeat(40_000);
  for (let i = 0; i < 300; i++) heavy.add(item('big' + i, { text: pad }));
  const heavyBytes = JSON.stringify(heavy.snapshot().records).length;
  check(S, 'the oldest records go when the buffer is too big, however few they are', heavy.size < 300 && heavy.size > 100 && heavyBytes <= MAX_BUFFERED_BYTES + 50_000 && heavy.snapshot().records.some(r => r.id === 'big299') && !heavy.snapshot().records.some(r => r.id === 'big0'), `${heavy.size} records, ${heavyBytes} bytes`);
  heavy.settle(heavy.nextBatch(1000));
  for (let i = 0; i < 100; i++) heavy.add(item('small' + i));
  check(S, 'and room freed by sending is room again', heavy.snapshot().records.filter(r => /^small/.test(r.id)).length === 100, String(heavy.size));

  const T = (target_type, target, at = 5000) => ({ target_type, target, at });
  check(S, 'deleting a visit covers it and its items', tombstoneCovers(visit('v1'), T('visit', 'v1', 0)) && tombstoneCovers(item('i1'), T('visit', 'v1', 0)) && !tombstoneCovers(visit('v2'), T('visit', 'v1', 0)), '');
  check(S, 'deleting a domain covers its subdomains', tombstoneCovers(visit('v1', { domain: 'mobile.x.com' }), T('domain', 'www.x.com')) && !tombstoneCovers(visit('v1', { domain: 'notx.com' }), T('domain', 'x.com')), '');
  check(S, 'a deletion doesn\'t reach records made after it', !tombstoneCovers(visit('v1', { started_at: 6000 }), T('domain', 'x.com')) && !tombstoneCovers(visit('v1', { started_at: 6000 }), T('all')), '');
  check(S, 'deleting an account covers its posts', tombstoneCovers(item('i1'), T('account', 'X:Someone')) && !tombstoneCovers(item('i1', { author: 'other' }), T('account', 'x:someone')), '');
  check(S, 'deleting a day uses the record\'s own time zone', tombstoneCovers(visit('v1', { started_at: Date.UTC(2026, 11, 16, 23, 30), utc_offset_min: 60 }), T('day', '2026-12-17', Date.UTC(2026, 11, 18))) &&
    !tombstoneCovers(visit('v1', { started_at: Date.UTC(2026, 11, 16, 23, 30), utc_offset_min: 0 }), T('day', '2026-12-17', Date.UTC(2026, 11, 18))), '');
  check(S, 'deleting everything covers everything before it', tombstoneCovers(item('i1'), T('all')) && tombstoneCovers(visit('v1'), T('all')), '');

  b = new RecordBuffer();
  b.add(visit('v1')); b.add(item('i1')); b.add(visit('v2', { domain: 'instagram.com' })); b.add(item('i2', { visit_id: 'v2', platform: 'instagram' }));
  const gone = b.purge([T('domain', 'x.com')]);
  check(S, 'a domain deletion removes waiting visits and their items', gone === 2 && b.snapshot().records.map(r => r.id).sort().join() === 'i2,v2', JSON.stringify(b.snapshot().records.map(r => r.id)));
  check(S, 'a deleted target is refused from then on', !b.add(visit('v3', { domain: 'x.com' }), [T('domain', 'x.com')]) && b.add(visit('v4', { domain: 'x.com', started_at: 9000 }), [T('domain', 'x.com')]), '');

  const copy = new RecordBuffer();
  copy.restore(JSON.parse(JSON.stringify(b.snapshot())));
  check(S, 'survives being saved and read back', copy.size === b.size && !copy.dirty && copy.purge([T('domain', 'instagram.com')]) === 2, String(copy.size));
  copy.restore('garbage');
  check(S, 'a damaged file leaves it empty', copy.size === 0, '');
}

// ── A pretend Rot Report server ──
function fakeServer() {
  const s = {
    calls: [], code: 'ABCDE-12345', token: 'idt_test_token_1234', settings: { version: 1, thresholds: { wpm: 201 }, tombstones: [] }, etag: '"1"',
    files: {}, received: [], ingestStatus: 200, settingsStatus: null, rejectIds: [], maxRecords: Infinity,
  };
  const reply = (status, body, headers = {}) => ({
    status, headers: { get: name => headers[name] || null },
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    arrayBuffer: async () => { const b = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); },
  });
  s.fetch = async (url, init) => {
    s.calls.push({ url, init });
    if (s.down) throw new Error('network down');
    const u = new URL(url);
    const authed = init.headers.Authorization === 'Bearer ' + s.token;
    if (u.pathname === '/pair') return JSON.parse(init.body).code === s.code ? reply(201, { token: s.token, token_id: 't1', device_name: 'Pixel' }) : reply(400, { error: 'invalid_or_expired_code' });
    if (!authed) return reply(401, { error: 'unauthorized' });
    if (u.pathname === '/settings') {
      if (s.settingsStatus) return reply(s.settingsStatus, {});
      return init.headers['If-None-Match'] === s.etag ? reply(304, '') : reply(200, s.settings, { ETag: s.etag });
    }
    if (u.pathname === '/definitions/manifest.json') return Object.keys(s.files).length ? reply(200, manifestFor(s.files)) : reply(404, {});
    const file = /^\/definitions\/(\w+)\.json$/.exec(u.pathname);
    if (file) return s.files[file[1]] ? reply(200, s.files[file[1]]) : reply(404, {});
    if (u.pathname === '/ingest') {
      if (s.ingestStatus !== 200) return reply(s.ingestStatus, {});
      const records = JSON.parse(init.body).records;
      if (records.length > s.maxRecords) return reply(413, {});
      s.received.push(...records);
      return reply(200, { accepted: records.length, rejected: s.rejectIds.map(id => ({ id, reason: 'test' })) });
    }
    return reply(404, {});
  };
  return s;
}

function memory() {
  const m = { value: null };
  m.get = async () => m.value;
  m.set = async v => { m.value = v; };
  m.remove = async () => { m.value = null; };
  return m;
}

function setup(server = fakeServer()) {
  const stores = { state: memory(), token: memory(), records: memory() };
  const clock = { now: 1_765_900_000_000 };
  const make = () => new Reporter({
    fetch: server.fetch, now: () => clock.now, ...stores,
    collectorVersion: '0.1.0', publicKeys: [PUBLIC_KEY, STANDBY_KEY], bundled: BUNDLED, deviceLabel: 'Quiet Feed on Pixel 8 \u2028',
    isSiteUrl: url => /^https:\/\/([a-z.]+\.)?(x|instagram)\.com(\/|$)/.test(url),
  });
  return { server, stores, clock, make, reporter: make() };
}
const message = record => JSON.stringify({ rr: 1, kind: 'record', record });
const X_ORIGIN = 'https://x.com';

async function unitClient() {
  const S = 'server calls';
  const n = client.normalizeServer;
  check(S, 'a bare host gets https', n(' rotreport.example.com ') === 'https://rotreport.example.com' && n('https://Rot.Example.com/') === 'https://rot.example.com', n('rot.example.com'));
  check(S, 'a path and port are kept', n('https://example.com:8443/rot/') === 'https://example.com:8443/rot', n('https://example.com:8443/rot/'));
  check(S, 'http is refused', n('http://example.com') === null, '');
  check(S, 'odd addresses are refused', [n(''), n('https://'), n('https://a b.com'), n('https://example.com/?x=1'), n('https://user:pw@example.com'), n('javascript://x'), n('https://ex..com')].every(v => v === null), '');
  check(S, 'pairing codes are tidied', client.normalizeCode('abcde 12345') === 'ABCDE-12345' && client.normalizeCode('ABCDE-12345') === 'ABCDE-12345' && client.normalizeCode('abc') === null, '');

  const server = fakeServer();
  let r = await client.pair(server.fetch, 'https://rot.test', 'ABCDE-12345');
  check(S, 'pairing returns the token', r.ok && r.token === server.token && r.deviceName === 'Pixel', JSON.stringify(r));
  r = await client.pair(server.fetch, 'https://rot.test', 'ZZZZZ-00000');
  check(S, 'a wrong code is reported as such', !r.ok && r.reason === 'bad_code', JSON.stringify(r));
  server.down = true;
  r = await client.pair(server.fetch, 'https://rot.test', 'ABCDE-12345');
  check(S, 'an unreachable server is reported as such', !r.ok && r.reason === 'unreachable', JSON.stringify(r));
  r = await client.pair(async () => ({ status: 201, headers: { get: () => null }, text: async () => '{"token":"<html>"}', arrayBuffer: async () => new ArrayBuffer(0) }), 'https://rot.test', 'ABCDE-12345');
  check(S, 'a reply that isn\'t a token is refused', !r.ok && r.reason === 'unexpected', JSON.stringify(r));
}

async function unitReporter() {
  const S = 'reporter';
  let { server, stores, clock, reporter, make } = setup();
  await reporter.load();
  check(S, 'starts off', reporter.getState().status === 'off' && reporter.collectorConfig() === null, JSON.stringify(reporter.getState()));
  check(S, 'no background job while off', background.wantsBackgroundSend(reporter.getState()) === false, '');
  check(S, 'takes nothing from a page while off', reporter.accept(message(visit('v1')), X_ORIGIN) === false, '');
  await reporter.sync(true);
  check(S, 'makes no network call while off', server.calls.length === 0, String(server.calls.length));

  await reporter.setEnabled(true);
  check(S, 'no background job while unpaired', background.wantsBackgroundSend(reporter.getState()) === false, '');
  check(S, 'on but not paired: still nothing collected or sent', reporter.getState().status === 'unpaired' && reporter.collectorConfig() === null && server.calls.length === 0, JSON.stringify(reporter.getState()));
  check(S, 'a bad address is caught before any call', (await reporter.pair('http://rot.test', 'ABCDE-12345')) === 'bad_server' && (await reporter.pair('rot.test', 'nope')) === 'bad_code_format' && server.calls.length === 0, '');
  check(S, 'a wrong code doesn\'t pair', (await reporter.pair('rot.test', 'ZZZZZ-00000')) === 'bad_code' && reporter.getState().status === 'unpaired', '');

  check(S, 'pairs', (await reporter.pair('rot.test', 'abcde12345')) === 'ok', '');
  const sentPair = JSON.parse(server.calls.filter(c => c.url.endsWith('/pair')).pop().init.body);
  check(S, 'pairing names the phone, and sends nothing else', Object.keys(sentPair).sort().join() === 'code,device_name' && sentPair.device_name === 'Quiet Feed on Pixel 8', JSON.stringify(sentPair));
  await reporter.sync();
  const config = reporter.collectorConfig();
  check(S, 'paired: the pages get a device id, settings and the shipped definitions', reporter.getState().status === 'ready' && isUlid(config.deviceId) && config.settings.thresholds.wpm === 201 && config.definitions.length === 2 && config.definitions[0] === BUNDLED.x, JSON.stringify(reporter.getState()));
  check(S, 'the token is kept only in the encrypted store', stores.token.value === server.token && !stores.state.value.includes('idt_') && !JSON.stringify(config).includes('idt_'), '');
  check(S, 'every call goes to the paired server over https', server.calls.every(c => c.url.startsWith('https://rot.test/')), server.calls.map(c => c.url).join());

  const DEV = config.deviceId;
  check(S, 'keeps a record from a site page', reporter.accept(message(visit('v1', { device_id: DEV })), X_ORIGIN) && reporter.getState().waiting === 1, '');
  check(S, 'refuses a record from any other page', !reporter.accept(message(visit('v2', { device_id: DEV })), 'https://evil.test') && !reporter.accept(message(visit('v2', { device_id: DEV })), 'https://x.com.evil.test'), '');
  check(S, 'refuses a record for another device or source', !reporter.accept(message(visit('v2')), X_ORIGIN) && !reporter.accept(message(visit('v2', { device_id: DEV, source: 'extension' })), X_ORIGIN), '');
  check(S, 'refuses other messages', !reporter.accept('hello', X_ORIGIN) && !reporter.accept('{"kind":"record"}', X_ORIGIN) && reporter.getState().waiting === 1, '');
  reporter.accept(message(item('i1', { device_id: DEV, platform: 'instagram' })), 'https://www.instagram.com');

  await reporter.sync(true);
  const ingest = server.calls.filter(c => c.url.endsWith('/ingest'));
  check(S, 'sends waiting records with the token', server.received.length === 2 && ingest[0].init.headers.Authorization === 'Bearer ' + server.token && reporter.getState().waiting === 0 && reporter.getState().lastSyncAt === clock.now, JSON.stringify(reporter.getState()));

  // A saved post is sent at once, not at the next round.
  const settled = async () => { for (let i = 0; i < 100 && (reporter.getState().waiting > 0 || i < 3); i++) await new Promise(r => setTimeout(r, 10)); };
  let sentSoFar = server.received.length;
  let ingestSoFar = server.calls.filter(c => c.url.endsWith('/ingest')).length;
  const savedPost = item('i2', { device_id: DEV, action: 'save', saved_at: clock.now, url: 'https://x.com/someone/status/2' });
  reporter.accept(message(savedPost), X_ORIGIN);
  await settled();
  const sentSave = server.received.slice(sentSoFar);
  check(S, 'a saved post is sent as soon as it is kept', sentSave.length === 1 && sentSave[0].id === 'i2' && sentSave[0].saved_at === clock.now && reporter.getState().waiting === 0, JSON.stringify(sentSave));
  ingestSoFar = server.calls.filter(c => c.url.endsWith('/ingest')).length;
  reporter.accept(message({ ...savedPost, dwell_ms: 900 }), X_ORIGIN);
  reporter.accept(message(item('i3', { device_id: DEV })), X_ORIGIN);
  await new Promise(r => setTimeout(r, 60));
  check(S, 'a later copy of the same save, or a post that is not saved, waits for the next round',
    server.calls.filter(c => c.url.endsWith('/ingest')).length === ingestSoFar && reporter.getState().waiting >= 1, String(reporter.getState().waiting));
  await reporter.sync(true);

  sentSoFar = server.received.length;
  reporter.accept(message({ ...savedPost, action: 'none', saved_at: undefined, unsaved_at: clock.now + 1 }), X_ORIGIN);
  await settled();
  const sentBack = server.received.slice(sentSoFar);
  check(S, 'taking a save back is sent at once too', sentBack.length === 1 && sentBack[0].id === 'i2' && sentBack[0].unsaved_at === clock.now + 1 && reporter.getState().waiting === 0, JSON.stringify(sentBack));

  // Settings are refetched after six hours, with the ETag.
  const before = server.calls.filter(c => c.url.endsWith('/settings')).length;
  await reporter.sync();
  clock.now += REFRESH_EVERY_MS + 1;
  await reporter.sync();
  const settingsCalls = server.calls.filter(c => c.url.endsWith('/settings'));
  check(S, 'settings are refreshed every six hours, not every sync', settingsCalls.length === before + 1 && settingsCalls[settingsCalls.length - 1].init.headers['If-None-Match'] === '"1"', String(settingsCalls.length - before));

  // Deletions made on the server reach the phone's waiting records.
  reporter.accept(message(visit('v5', { device_id: DEV, started_at: clock.now - 10 })), X_ORIGIN);
  reporter.accept(message(visit('v6', { device_id: DEV, domain: 'instagram.com', url: 'https://www.instagram.com/', started_at: clock.now - 10 })), 'https://www.instagram.com');
  server.settings = { version: 2, tombstones: [{ target_type: 'domain', target: 'x.com', at: clock.now }] };
  server.etag = '"2"';
  server.ingestStatus = 500;
  await reporter.sync(true);
  check(S, 'a deletion on the server removes matching waiting records', reporter.getState().waiting === 1, String(reporter.getState().waiting));
  check(S, 'and later records it covers are refused', !reporter.accept(message(visit('v7', { device_id: DEV, started_at: clock.now - 5 })), X_ORIGIN), '');

  // Failures back off, doubling.
  check(S, 'a failed send is kept and marked', reporter.getState().offline && reporter.getState().waiting === 1, JSON.stringify(reporter.getState()));
  let n = server.calls.length;
  await reporter.sync();
  check(S, 'no retry before 30 seconds', server.calls.length === n, '');
  clock.now += BACKOFF_START_MS + 1;
  await reporter.sync();
  check(S, 'retries after 30 seconds', server.calls.length > n, '');
  n = server.calls.length;
  clock.now += BACKOFF_START_MS + 1;
  await reporter.sync();
  check(S, 'then waits twice as long', server.calls.length === n, '');
  server.ingestStatus = 200;
  clock.now += BACKOFF_START_MS * 2;
  await reporter.sync();
  check(S, 'recovers when the server is back', !reporter.getState().offline && reporter.getState().waiting === 0 && server.received.some(r => r.id === 'v6') && !server.received.some(r => r.id === 'v5'), JSON.stringify(reporter.getState()));

  // Too large: split.
  for (let i = 0; i < 9; i++) reporter.accept(message(item('s' + i, { device_id: DEV, first_seen_at: clock.now + 1 })), X_ORIGIN);
  server.maxRecords = 2;
  await reporter.sync(true);
  check(S, 'a batch the server finds too large is split', reporter.getState().waiting === 0 && server.received.filter(r => /^s\d$/.test(r.id)).length === 9, String(reporter.getState().waiting));
  server.maxRecords = Infinity;

  // Saved and read back by a fresh start.
  reporter.accept(message(visit('v8', { device_id: DEV, started_at: clock.now + 1 })), X_ORIGIN);
  await reporter.saveRecords();
  const again = make();
  await again.load();
  check(S, 'a restart keeps the pairing and waiting records', again.getState().status === 'ready' && again.getState().waiting === 1 && again.collectorConfig().deviceId === DEV, JSON.stringify(again.getState()));
  check(S, 'waiting records on disk hold no token', !stores.records.value.includes('idt_'), '');

  // A remote definition is adopted only after the checks, and dropped if the collector refuses it.
  server.files = { x: newer('x') };
  await again.sync(true);
  check(S, 'a verified newer definition replaces the shipped one', again.collectorConfig().definitions.find(d => d.id === 'x').version === '2026.12.18-1' && again.collectorConfig().definitions.find(d => d.id === 'instagram') === BUNDLED.instagram, '');
  again.accept(JSON.stringify({ rr: 1, kind: 'rejected', ids: ['x'] }), X_ORIGIN);
  await new Promise(r => setTimeout(r, 10));
  check(S, 'a definition the collector refuses falls back to the shipped one', again.collectorConfig().definitions.find(d => d.id === 'x') === BUNDLED.x, '');
  server.files = { x: newer('x', { private_surfaces: [] }) };
  clock.now += 1;
  await again.sync(true);
  check(S, 'a definition that weakens privacy is never used', again.collectorConfig().definitions.find(d => d.id === 'x') === BUNDLED.x, '');
  server.files = {};

  // The app and the background job share one load.
  const shared = make();
  await Promise.all([shared.ensureLoaded(), shared.ensureLoaded()]);
  const kept = shared.getState().waiting;
  shared.accept(message(visit('v8b', { device_id: DEV, started_at: clock.now + 1 })), X_ORIGIN);
  await shared.ensureLoaded();
  check(S, 'a second load doesn\'t overwrite records taken in since the first', shared.getState().waiting === kept + 1, `${kept} -> ${shared.getState().waiting}`);
  check(S, 'the background job is wanted while reporting is ready', background.wantsBackgroundSend(shared.getState()) === true, shared.getState().status);

  // Off deletes what is waiting and goes quiet.
  again.accept(message(visit('v9', { device_id: DEV, started_at: clock.now + 1 })), X_ORIGIN);
  n = server.calls.length;
  await again.setEnabled(false);
  await again.sync(true);
  check(S, 'switching off deletes waiting records and stops all calls', again.getState().status === 'off' && again.getState().waiting === 0 && stores.records.value === null && server.calls.length === n && again.collectorConfig() === null, JSON.stringify(again.getState()));
  check(S, 'switching off keeps the pairing', stores.token.value === server.token, '');
  await again.setEnabled(true);
  check(S, 'switching back on needs no new code', again.getState().status === 'ready', again.getState().status);

  // The server stops accepting the token.
  again.accept(message(visit('v10', { device_id: DEV, started_at: clock.now + 1 })), X_ORIGIN);
  server.token = 'idt_rotated_token_999';
  await again.sync(true);
  n = server.calls.length;
  await again.sync(true);
  check(S, 'a refused token stops sending and asks to pair again', again.getState().status === 'repair' && server.calls.length === n, JSON.stringify(again.getState()));
  check(S, 'no background job while the phone needs pairing again', background.wantsBackgroundSend(again.getState()) === false, '');

  await again.disconnect();
  check(S, 'Disconnect removes the token, the waiting records and the server\'s settings', stores.token.value === null && stores.records.value === null && again.getState().status === 'off' && again.collectorConfig() === null && !/tombstones|2026\.12\.18/.test(stores.state.value), stores.state.value);
  server.code = 'FGHIJ-67890';
  await again.setEnabled(true);
  check(S, 'pairing again works and keeps the device id', (await again.pair('rot.test', 'FGHIJ-67890')) === 'ok' && again.collectorConfig().deviceId === DEV, '');

  // A reporter whose token store is empty is not paired, whatever the state says.
  ({ server, stores, clock, reporter, make } = setup());
  stores.state.value = JSON.stringify({ enabled: true, paired: true, server: 'https://rot.test', deviceId: ulid() });
  await reporter.load();
  check(S, 'no token means not paired, whatever was saved', reporter.getState().status === 'unpaired' && reporter.collectorConfig() === null, reporter.getState().status);
  stores.state.value = '{broken';
  const fresh = make();
  await fresh.load();
  check(S, 'damaged saved state starts off', fresh.getState().status === 'off', fresh.getState().status);
}

// Found by an adversarial review, each first reproduced against the old code.
async function unitReporterHardening() {
  const S = 'reporter hardening';
  const pairUp = async ctx => {
    await ctx.reporter.load();
    await ctx.reporter.setEnabled(true);
    await ctx.reporter.pair('rot.test', 'ABCDE-12345');
    await ctx.reporter.sync(true);
    return ctx.reporter.collectorConfig().deviceId;
  };

  // A definition taken by an older build is checked again by this one.
  let ctx = setup();
  let DEV = await pairUp(ctx);
  ctx.server.files = { x: newer('x') };
  ctx.clock.now += 1;
  await ctx.reporter.sync(true);
  check(S, 'a verified definition is stored', ctx.reporter.collectorConfig().definitions.find(d => d.id === 'x').version === '2026.12.18-1', '');
  const stricter = { ...BUNDLED, x: { ...BUNDLED.x, private_surfaces: [...BUNDLED.x.private_surfaces, { path: '^/i/grok' }] } };
  const upgraded = new Reporter({
    fetch: ctx.server.fetch, now: () => ctx.clock.now, ...ctx.stores, collectorVersion: '0.1.0',
    publicKeys: [PUBLIC_KEY, STANDBY_KEY], bundled: stricter, isSiteUrl: () => true,
  });
  await upgraded.load();
  check(S, 'after an update that adds a private page, a stored definition without it is dropped before any page runs', upgraded.collectorConfig().definitions.find(d => d.id === 'x') === stricter.x, '');
  const rekeyed = new Reporter({
    fetch: ctx.server.fetch, now: () => ctx.clock.now, ...ctx.stores, collectorVersion: '0.1.0',
    publicKeys: [STANDBY_KEY], bundled: BUNDLED, isSiteUrl: () => true,
  });
  ctx.stores.state.value = JSON.stringify({ ...JSON.parse(ctx.stores.state.value), definitions: { x: { version: '2026.12.18-1', raw: newer('x') } }, definitionsKeys: [PUBLIC_KEY, STANDBY_KEY].join(',') });
  await rekeyed.load();
  check(S, 'after an update that drops a signing key, definitions stored under the old keys are dropped', rekeyed.collectorConfig().definitions.find(d => d.id === 'x') === BUNDLED.x, '');

  // Off leaves nothing on disk, even when the records were never read back in.
  ctx = setup();
  DEV = await pairUp(ctx);
  ctx.reporter.accept(message(visit('old1', { device_id: DEV })), X_ORIGIN);
  await ctx.reporter.saveRecords();
  const keptToken = ctx.stores.token.value;
  ctx.stores.token.value = null;
  let cold = ctx.make();
  await cold.load();
  check(S, 'a start with the token gone leaves no records on disk', cold.getState().status === 'unpaired' && ctx.stores.records.value === null, String(ctx.stores.records.value));
  ctx.stores.records.value = JSON.stringify([{ record: visit('old2', { device_id: DEV }), addedAt: 1 }]);
  await cold.setEnabled(false);
  check(S, 'switching off removes the records file even when nothing is in memory', ctx.stores.records.value === null, String(ctx.stores.records.value));
  ctx.stores.token.value = keptToken;

  // A call that never answers gives up.
  const hung = client.withTimeout(() => new Promise(() => {}), 30);
  const timedOut = await hung('https://rot.test/settings', { method: 'GET', headers: {} }).then(() => 'answered', () => 'gave up');
  check(S, 'a call the server never answers gives up', timedOut === 'gave up', timedOut);
  const slowBody = client.withTimeout(async () => ({ status: 200, headers: { get: () => null }, text: () => new Promise(() => {}), arrayBuffer: () => new Promise(() => {}) }), 30);
  const body = await (await slowBody('https://rot.test/settings', { method: 'GET', headers: {} })).text().then(() => 'read', () => 'gave up');
  check(S, 'a body that never arrives gives up too', body === 'gave up', body);
  const quick = client.withTimeout(ctx.server.fetch, 1000);
  const fine = await quick('https://rot.test/pair', { method: 'POST', headers: {}, body: JSON.stringify({ code: 'ABCDE-12345' }) });
  check(S, 'a call that answers in time is passed through', fine.status === 201 && JSON.parse(await fine.text()).token === ctx.server.token, String(fine.status));

  // A forced send is not swallowed by an ordinary one already running.
  ctx = setup();
  DEV = await pairUp(ctx);
  ctx.clock.now += REFRESH_EVERY_MS + 1;
  ctx.server.settings = { version: 2, thresholds: { wpm: 202 }, tombstones: [] };
  ctx.server.etag = '"2"';
  ctx.server.down = true;
  await ctx.reporter.sync();
  ctx.server.down = false;
  const ordinary = ctx.reporter.sync();
  const forced = ctx.reporter.sync(true);
  await Promise.all([ordinary, forced]);
  check(S, 'a forced send runs even when an ordinary one was waiting out a failure', ctx.reporter.collectorConfig().settings.thresholds.wpm === 202, JSON.stringify(ctx.reporter.collectorConfig().settings));

  // Records gathered for one server never go to the next.
  ctx = setup();
  DEV = await pairUp(ctx);
  ctx.reporter.accept(message(visit('forA', { device_id: DEV })), X_ORIGIN);
  ctx.server.token = 'idt_revoked_token_0000';
  await ctx.reporter.sync(true);
  check(S, 'once the server refuses the phone, nothing more is collected and nothing is kept', ctx.reporter.getState().status === 'repair' && ctx.reporter.collectorConfig() === null &&
    !ctx.reporter.accept(message(visit('late', { device_id: DEV })), X_ORIGIN) && ctx.reporter.getState().waiting === 0 && ctx.stores.records.value === null, JSON.stringify(ctx.reporter.getState()));
  const other = fakeServer();
  ctx.reporter.accept(message(visit('late2', { device_id: DEV })), X_ORIGIN);
  const swapped = new Reporter({
    fetch: other.fetch, now: () => ctx.clock.now, ...ctx.stores, collectorVersion: '0.1.0',
    publicKeys: [PUBLIC_KEY, STANDBY_KEY], bundled: BUNDLED, isSiteUrl: () => true,
  });
  ctx.stores.records.value = JSON.stringify([{ record: visit('forA2', { device_id: DEV }), addedAt: 1 }]);
  await swapped.load();
  await swapped.pair('b.test', 'ABCDE-12345');
  await swapped.sync(true);
  check(S, 'pairing with another server sends it nothing gathered before', other.received.length === 0, JSON.stringify(other.received.map(r => r.id)));

  // Disconnect while a call is out: what comes back is not kept.
  ctx = setup();
  await ctx.reporter.load();
  await ctx.reporter.setEnabled(true);
  await ctx.reporter.pair('rot.test', 'ABCDE-12345');
  await ctx.reporter.sync(true);
  ctx.server.settings = { version: 3, tombstones: [{ target_type: 'domain', target: 'secret.example', at: 5 }] };
  ctx.server.etag = '"3"';
  let release;
  const realFetch = ctx.server.fetch;
  const gated = new Reporter({
    fetch: async (url, init) => { if (url.endsWith('/settings')) await new Promise(r => { release = r; }); return realFetch(url, init); },
    now: () => ctx.clock.now, ...ctx.stores, collectorVersion: '0.1.0', publicKeys: [PUBLIC_KEY, STANDBY_KEY], bundled: BUNDLED, isSiteUrl: () => true,
  });
  await gated.load();
  const out = gated.sync(true);
  await new Promise(r => setTimeout(r, 10));
  await gated.disconnect();
  release();
  await out;
  await gated.setEnabled(true);
  check(S, 'a reply that arrives after Disconnect is not kept', !/secret\.example/.test(ctx.stores.state.value) && gated.getState().status === 'unpaired', ctx.stores.state.value);

  // "Rejected" messages can only name a stored definition.
  ctx = setup();
  DEV = await pairUp(ctx);
  const before = ctx.reporter.getState().configVersion;
  let writes = 0;
  const realSet = ctx.stores.state.set;
  ctx.stores.state.set = async v => { writes++; return realSet(v); };
  for (let i = 0; i < 5; i++) ctx.reporter.accept(JSON.stringify({ rr: 1, kind: 'rejected', ids: ['constructor', 'toString', '__proto__'] }), X_ORIGIN);
  await new Promise(r => setTimeout(r, 10));
  check(S, 'a "rejected" message naming built-in properties changes nothing', writes === 0 && ctx.reporter.getState().configVersion === before, `${writes} writes`);
  ctx.stores.state.set = realSet;

  // A clock that was ahead and then corrected doesn't freeze refreshing.
  ctx = setup();
  await ctx.reporter.load();
  await ctx.reporter.setEnabled(true);
  await ctx.reporter.pair('rot.test', 'ABCDE-12345');
  ctx.clock.now += 400 * 86_400_000;
  await ctx.reporter.sync(true);
  ctx.clock.now -= 400 * 86_400_000;
  ctx.server.settings = { version: 9, thresholds: { wpm: 209 }, tombstones: [] };
  ctx.server.etag = '"9"';
  await ctx.reporter.sync();
  check(S, 'settings still refresh after the phone\'s clock is set back', ctx.reporter.collectorConfig().settings.thresholds.wpm === 209, JSON.stringify(ctx.reporter.collectorConfig().settings));
  ctx.server.down = true;
  ctx.clock.now += 400 * 86_400_000;
  await ctx.reporter.sync(true);
  ctx.clock.now -= 400 * 86_400_000;
  ctx.server.down = false;
  ctx.reporter.accept(message(visit('skew', { device_id: ctx.reporter.collectorConfig().deviceId })), X_ORIGIN);
  await ctx.reporter.sync();
  check(S, 'a wait set by a wrong clock doesn\'t hold sending for a year', ctx.server.received.some(r => r.id === 'skew'), JSON.stringify(ctx.server.received.map(r => r.id)));

  // A failed write of waiting records is tried again.
  ctx = setup();
  DEV = await pairUp(ctx);
  ctx.reporter.accept(message(visit('w1', { device_id: DEV })), X_ORIGIN);
  const realRecordsSet = ctx.stores.records.set;
  ctx.stores.records.set = async () => { throw new Error('disk full'); };
  await ctx.reporter.saveRecords();
  ctx.stores.records.set = realRecordsSet;
  await ctx.reporter.saveRecords();
  check(S, 'a failed write of waiting records is tried again', !!ctx.stores.records.value && ctx.stores.records.value.includes('w1'), String(ctx.stores.records.value));

  // Encrypted storage that can't be read for a moment says nothing about
  // the pairing: the phone stays paired and what is waiting is kept.
  ctx = setup();
  DEV = await pairUp(ctx);
  ctx.reporter.accept(message(visit('k1', { device_id: DEV })), X_ORIGIN);
  await ctx.reporter.saveRecords();
  const realTokenGet = ctx.stores.token.get;
  ctx.stores.token.get = async () => { throw new Error('keystore busy'); };
  let again = ctx.make();
  await again.load();
  await again.sync(true);
  check(S, 'a failed read of the stored token does not unpair the phone', again.getState().status === 'ready' && !!ctx.stores.records.value && ctx.stores.records.value.includes('k1'), JSON.stringify(again.getState()));
  ctx.stores.token.get = realTokenGet;
  ctx.stores.token.value = null;
  again = ctx.make();
  await again.load();
  check(S, 'a token that is really gone does unpair it', again.getState().status === 'unpaired', JSON.stringify(again.getState()));

  // Saved state that can't be checked must not stop the app from opening.
  ctx = setup();
  await pairUp(ctx);
  const broken = JSON.parse(ctx.stores.state.value);
  broken.definitions = { x: { version: 7, raw: 12 }, instagram: null, made: 'up' };
  broken.definitionsKeys = [PUBLIC_KEY, STANDBY_KEY].join(',');
  ctx.stores.state.value = JSON.stringify(broken);
  again = ctx.make();
  let threw = false;
  try { await again.load(); } catch (e) { threw = true; }
  const usable = again.collectorConfig();
  check(S, 'damaged stored definitions are dropped, not fatal', !threw && !!usable && usable.definitions.length === Object.keys(BUNDLED).length, `${threw} ${usable && usable.definitions.length}`);

  // The collector runs in the site's page, so the site can hand the app
  // anything and call it a record. Each is held to what a true one is.
  ctx = setup();
  ctx.server.settings = { version: 4, thresholds: { wpm: 204 }, exclusions: { extra_hosts: ['kept.example'] }, client_updates: { extension: { latest: '9.9.9' } },
    tombstones: [{ target_type: 'domain', target: 'deleted.example', at: 5 }, { target_type: 'day', target: '2020-01-01', at: ctx.clock.now }] };
  DEV = await pairUp(ctx);
  const pageGets = ctx.reporter.collectorConfig().settings;
  check(S, 'a page is given the settings its collector uses, and not the list of what you deleted', Object.keys(pageGets).sort().join() === 'exclusions,thresholds' && !/deleted\.example|tombstones|9\.9\.9/.test(JSON.stringify(ctx.reporter.collectorConfig())), JSON.stringify(pageGets));
  const from = (record, page = X_ORIGIN) => {
    try { return ctx.reporter.accept(message({ ...record, device_id: DEV }), page); } catch (e) { return 'threw ' + e.message; }
  };
  const T0 = ctx.clock.now;
  const refused = list => list.map(([record, page]) => from(record, page)).join();
  check(S, 'a record about another site than the page is on is refused',
    refused([[visit('g1', { domain: 'bank.example', url: 'https://bank.example/accounts' })], [visit('g2', { url: 'https://bank.example/' })], [visit('g3', { domain: 'instagram.com', url: 'https://www.instagram.com/' })],
      [visit('g3b', { url: 'http://x.com/home' })], [item('g4', { platform: 'instagram' })], [item('g5', { url: 'https://bank.example/p/1', saved_at: T0 })], [item('g5b'), 'https://www.instagram.com/']]) === 'false,false,false,false,false,false,false', '');
  check(S, 'a record about a private page is refused, whatever the page says',
    refused([[visit('g6', { url: 'https://x.com/messages/123' })], [visit('g6b', { url: 'https://x.com/i/chat' })], [item('g7', { url: 'https://x.com/messages/9', saved_at: T0 })]]) === 'false,false,false', '');
  check(S, 'a record with a time no calendar holds is refused, and stops nothing',
    refused([[visit('g8', { started_at: 1e300 })], [visit('g9', { started_at: 'soon' })], [item('g10', { first_seen_at: -5 })], [visit('g11', { utc_offset_min: 1e9 })], [visit('g12', { started_at: T0 + 3 * 86400000 })],
      [item('g12b', { saved_at: 1e300 })], [visit('g12c', { started_at: undefined })]]) === 'false,false,false,false,false,false,false', '');
  check(S, 'true records are still kept', from(visit('g13', { started_at: T0 - 5000 })) === true && from(item('g14', { first_seen_at: T0, saved_at: T0, url: 'https://x.com/someone/status/14' })) === true
    && from(visit('g15', { domain: 'www.instagram.com', url: 'https://www.instagram.com/?variant=following' }), 'https://www.instagram.com/') === true
    && from(item('g16', { platform: 'instagram', first_seen_at: T0 }), 'https://www.instagram.com/p/abc/') === true && ctx.reporter.getState().waiting === 4, String(ctx.reporter.getState().waiting));
  // A flood from a page is cut off, and reading goes on a minute later.
  let taken = 0;
  for (let i = 0; i < MAX_PAGE_MESSAGES_PER_MINUTE + 300; i++) if (from(item('r' + i, { first_seen_at: T0 })) === true) taken++;
  ctx.clock.now += 61_000;
  check(S, 'a page that floods the app is cut off for a while', taken > 1000 && taken < MAX_PAGE_MESSAGES_PER_MINUTE && from(item('after', { first_seen_at: T0 })) === true, String(taken));

  // A signed definition can't point the collector at another site.
  ctx = setup();
  DEV = await pairUp(ctx);
  const xNow = () => ctx.reporter.collectorConfig().definitions.find(d => d.id === 'x');
  ctx.server.files = { x: newer('x', { hosts: ['x.com', 'bank.example'] }) };
  ctx.clock.now += 1;
  await ctx.reporter.sync(true);
  check(S, 'a definition that names another site is never used', xNow() === BUNDLED.x, xNow().version);
  // Nor can an older signed one be put back by pairing the phone again.
  ctx.server.files = { x: newer('x', { version: '2026.12.20-1' }) };
  ctx.clock.now += 1;
  await ctx.reporter.sync(true);
  const tookNewest = xNow().version === '2026.12.20-1';
  await ctx.reporter.pair('rot.test', 'ABCDE-12345');
  ctx.server.files = { x: newer('x') };
  ctx.clock.now += 1;
  await ctx.reporter.sync(true);
  check(S, 'pairing again can\'t put back an older definition than one already taken', tookNewest && xNow() === BUNDLED.x, xNow().version);
  ctx.server.files = { x: newer('x', { version: '2026.12.21-1' }) };
  ctx.clock.now += 1;
  await ctx.reporter.sync(true);
  check(S, 'a newer one than any taken is still taken', xNow().version === '2026.12.21-1', xNow().version);

  // Switching off stops a refresh that is already on its way.
  ctx = setup();
  await pairUp(ctx);
  ctx.clock.now += 7 * 3600_000;
  const callsBefore = ctx.server.calls.length;
  const serverFetch = ctx.server.fetch;
  let letGo;
  const holdGate = new Promise(resolve => { letGo = resolve; });
  let askedCount = 0;
  ctx.server.fetch = async (url, init) => { askedCount++; if (askedCount === 1) await holdGate; return serverFetch(url, init); };
  const reopened = ctx.make();
  await reopened.load();
  const inFlight = reopened.sync(true);
  await new Promise(resolve => setTimeout(resolve, 20));
  await reopened.setEnabled(false);
  letGo();
  await inFlight;
  check(S, 'switching off stops a refresh already on its way', askedCount === 1 && ctx.server.calls.length - callsBefore <= 1, `askedCount=${askedCount} calls=${ctx.server.calls.length - callsBefore}`);
}

function unitWords() {
  const S = 'wording';
  const ok = appFilters.isSiteUrl;
  check(S, 'site pages are recognised', ok('https://x.com') && ok('https://www.instagram.com/p/1/') && ok('https://mobile.x.com/home?x=1'), '');
  check(S, 'look-alike and insecure addresses are not', ![
    'http://x.com/', 'https://x.com.evil.test/', 'https://evil.test/x.com', 'https://x.com@evil.test/', 'https://notx.com/', 'about:blank', '', 'https://evil.test/?https://x.com/',
  ].some(ok), '');
  const base = { status: 'ready', enabled: true, server: 'https://rot.test', deviceName: '', lastSyncAt: null, waiting: 0, offline: false, configVersion: 1 };
  const now = 10 * 3600_000;
  check(S, 'says plainly when nothing is collected', /Nothing is collected or sent/.test(text.syncLine({ ...base, status: 'off' }, now)) && /Nothing is collected or sent/.test(text.syncLine({ ...base, status: 'unpaired' }, now)), '');
  check(S, 'says when and how much', text.syncLine({ ...base, lastSyncAt: now - 5 * 60_000, waiting: 3 }, now) === 'Last sent 5 minutes ago. 3 records waiting.' &&
    text.syncLine(base, now) === 'Nothing sent yet.' && text.syncLine({ ...base, lastSyncAt: now - 3 * 3600_000, waiting: 1 }, now) === 'Last sent 3 hours ago. 1 record waiting.', text.syncLine({ ...base, lastSyncAt: now - 5 * 60_000, waiting: 3 }, now));
  check(S, 'says when the server can\'t be reached or refuses', /Can't reach/.test(text.syncLine({ ...base, offline: true }, now)) && /Pair it again/.test(text.syncLine({ ...base, status: 'repair' }, now)), '');
  const outcomes = ['bad_server', 'bad_code_format', 'bad_code', 'too_many', 'unreachable', 'unexpected'];
  check(S, 'every pairing failure has its own explanation', new Set(outcomes.map(text.pairMessage)).size === outcomes.length && text.pairMessage('ok') === '', '');
}

(async () => {
  try {
    unitWords();
    unitBytes();
    await unitDefinitions();
    unitBuffer();
    await unitClient();
    await unitReporter();
    await unitReporterHardening();
  } catch (e) {
    check('report', 'suite crashed', false, e.stack);
  }
  report.finish('reporting');
})();
