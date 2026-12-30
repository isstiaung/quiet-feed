/** Sets the version in package.json, package-lock.json and the helper's manifest. */
'use strict';
const fs = require('fs');
const path = require('path');
const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version || '')) { console.error('usage: npm run set-version 2.0.1'); process.exit(1); }
const root = path.join(__dirname, '..');
for (const [file, edit] of [
  ['package.json', j => { j.version = version; }],
  ['package-lock.json', j => { j.version = version; if (j.packages && j.packages['']) j.packages[''].version = version; }],
  ['helper/manifest.json', j => { j.version = version; }],
]) {
  const p = path.join(root, file);
  const json = JSON.parse(fs.readFileSync(p, 'utf8'));
  edit(json);
  fs.writeFileSync(p, JSON.stringify(json, null, 2) + '\n');
}
console.log('version ' + version);
