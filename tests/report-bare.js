/**
 * Run by report.test.js in its own process: checks a signed manifest with
 * the globals the phone's JavaScript engine lacks taken away first, so the
 * signature check can't quietly depend on them.
 */
const crypto = require('crypto');
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const key = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const signWith = bytes => crypto.sign(null, bytes, privateKey).toString('base64');

// TextEncoder stays: the phone's engine (Hermes) has it, and the signature
// library uses it while loading.
// With 'no-encoder' it goes too: the signature code then can't load at all,
// and the right result is a refusal, not a crash.
const NO_ENCODER = process.argv[2] === 'no-encoder';
for (const name of ['crypto', 'TextDecoder', 'atob', 'btoa'].concat(NO_ENCODER ? ['TextEncoder'] : [])) {
  Object.defineProperty(globalThis, name, { value: undefined, configurable: true, writable: true });
}

const defs = require('./.compiled/utils/report/definitions.js');
const bundled = { x: { id: 'x', version: '2026.12.17-1', min_core: '0.1.0', hosts: ['x.com'], private_surfaces: [{ path: '^/messages' }] } };
const file = JSON.stringify({ ...bundled.x, version: '2026.12.18-1', name: 'Ünïcode ✓' });
const sites = [{ id: 'x', version: '2026.12.18-1', sha256: hash(file), min_core: '0.1.0' }];
const manifest = { sites, signature: signWith(Buffer.from(defs.canonicalJson(sites))) };

defs.verifyDefinitionUpdate({
  manifest, publicKey: key, bundled, coreVersion: '0.1.0', current: { x: bundled.x.version },
  fetchFile: async () => new Uint8Array(Buffer.from(file)),
}).then(result => {
  if (NO_ENCODER) return process.stdout.write(!result.manifestValid && result.accepted.length === 0 ? 'SAFE' : 'UNSAFE');
  const good = result.manifestValid && result.accepted.length === 1 && result.accepted[0].def.name === 'Ünïcode ✓';
  manifest.signature = signWith(Buffer.from('something else'));
  const bad = defs.verifyManifestSignature(manifest, key);
  process.stdout.write(good && !bad ? 'OK' : 'FAIL ' + JSON.stringify(result));
}).catch(e => process.stdout.write('FAIL ' + e.message));
