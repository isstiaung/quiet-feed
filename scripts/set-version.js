#!/usr/bin/env node
/**
 * Keeps the version the same everywhere it is written down.
 *
 *   node scripts/set-version.js 1.2.0          write 1.2.0 to every file
 *   node scripts/set-version.js --check 1.2.0  exit 1 unless every file says 1.2.0
 *
 * The release workflow runs --check against the pushed tag, so a tag can't
 * ship files that claim another version.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const CHECK = args.includes('--check');
const version = args.find(a => !a.startsWith('--'));

if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('Usage: node scripts/set-version.js [--check] <major.minor.patch>');
  process.exit(1);
}

// Android installs an update only over a lower or equal number.
const [major, minor, patch] = version.split('.').map(Number);
if (minor > 99 || patch > 99) {
  console.error('minor and patch must be below 100 so the Android version code stays ordered');
  process.exit(1);
}
const versionCode = major * 10000 + minor * 100 + patch;

// Each entry: file, then the places inside it that hold the version.
const TARGETS = [
  ['package.json', json => [[json, 'version', version]]],
  ['package-lock.json', json => [[json, 'version', version], [json.packages[''], 'version', version]]],
  ['chrome-extension/manifest.json', json => [[json, 'version', version]]],
  ['mobile/package.json', json => [[json, 'version', version]]],
  ['mobile/package-lock.json', json => [[json, 'version', version], [json.packages[''], 'version', version]]],
  ['mobile/app.json', json => {
    json.expo.android = json.expo.android || {};
    return [[json.expo, 'version', version], [json.expo.android, 'versionCode', versionCode]];
  }],
];

let wrong = 0;
for (const [rel, places] of TARGETS) {
  const file = path.join(ROOT, rel);
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  let changed = false;
  for (const [holder, key, want] of places(json)) {
    if (holder[key] === want) continue;
    if (CHECK) {
      console.error(`MISMATCH    ${rel}: ${key} is ${JSON.stringify(holder[key])}, expected ${JSON.stringify(want)}`);
      wrong++;
    } else {
      holder[key] = want;
      changed = true;
    }
  }
  if (changed) fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  if (!CHECK) console.log(`${changed ? 'wrote      ' : 'up to date '} ${rel}`);
}

if (wrong) {
  console.error(`\nRun: node scripts/set-version.js ${version}`);
  process.exit(1);
}
if (CHECK) console.log(`every file is at ${version}`);
