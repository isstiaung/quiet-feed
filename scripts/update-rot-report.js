#!/usr/bin/env node
/**
 * Copies Rot Report's collector into mobile/vendor/rot-report/.
 *
 *   node scripts/update-rot-report.js <path to the info-diet repo>
 *
 * Build the collector there first (RELEASE=1 npm run build -w @info-diet/core).
 * Then run `npm run sync` here, which turns the copies into
 * mobile/src/generated/rotReport.ts.
 *
 * Copied: the collector script, the two bundled site definitions, and the
 * public key that remote definitions must be signed with. Read the diff
 * before committing: this is code that runs inside the sites' pages.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const from = process.argv[2];
if (!from) {
  console.error('usage: node scripts/update-rot-report.js <path to the info-diet repo>');
  process.exit(1);
}
const to = path.resolve(__dirname, '../mobile/vendor/rot-report');
const files = {
  'packages/core/dist/collector.iife.js': 'collector.iife.js',
  'sites/x/site.json': 'x.site.json',
  'sites/instagram/site.json': 'instagram.site.json',
  'sites/definitions-public-key.txt': 'definitions-public-key.txt',
};

fs.mkdirSync(to, { recursive: true });
const sums = {};
for (const [src, dest] of Object.entries(files)) {
  const bytes = fs.readFileSync(path.join(from, src));
  fs.writeFileSync(path.join(to, dest), bytes);
  sums[dest] = crypto.createHash('sha256').update(bytes).digest('hex');
}

const key = fs.readFileSync(path.join(to, 'definitions-public-key.txt'), 'utf8').trim();
if (!/^[A-Za-z0-9+/]{43}=$/.test(key)) {
  console.error('definitions-public-key.txt is not a base64 Ed25519 public key. Nothing else was checked.');
  process.exit(1);
}

let commit = 'unknown';
try {
  commit = execFileSync('git', ['-C', from, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
} catch (e) { /* not a git checkout */ }

fs.writeFileSync(path.join(to, 'SOURCE.json'), JSON.stringify({ commit, sha256: sums }, null, 2) + '\n');
console.log(`copied ${Object.keys(files).length} files from ${from} (commit ${commit})`);
console.log('now run: npm run sync');
