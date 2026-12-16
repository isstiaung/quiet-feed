/**
 * Runs every test suite: the engine, each site's own site.test.js, then the
 * extension. A new folder in sites/ is picked up without editing this file.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { ROOT, siteIds } = require('../scripts/shared-bundle');

const only = process.argv[2];
const suites = [
  ['registry', 'tests/registry.test.js'],
  ['engine', 'tests/engine.test.js'],
  ['reporting', 'tests/report.test.js'],
  ['collector', 'tests/collector.test.js'],
  ...siteIds().map(id => [id, `sites/${id}/site.test.js`]).filter(([, file]) => fs.existsSync(path.join(ROOT, file))),
  ['extension', 'tests/extension.test.js'],
].filter(([name]) => !only || name === only);

if (!suites.length) {
  console.error(`No suite called '${only}'.`);
  process.exit(1);
}
let failed = 0;
for (const [name, file] of suites) {
  console.log(`\n── ${name} (${file}) ──`);
  if (spawnSync(process.execPath, [file], { cwd: ROOT, stdio: 'inherit' }).status !== 0) failed++;
}
process.exit(failed ? 1 : 0);
