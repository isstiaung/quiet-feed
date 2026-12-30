/** Runs every test file, one after the other, and fails if any failed. */
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
let failed = 0;
for (const file of ['../scripts/build-lists.js --check', 'docs.test.js', 'lists.test.js', 'helper.test.js']) {
  const [script, ...args] = file.split(' ');
  console.log('\n== ' + path.basename(script) + ' ' + args.join(' '));
  const run = spawnSync(process.execPath, [path.join(__dirname, script), ...args], { stdio: 'inherit' });
  if (run.status !== 0) failed++;
}
process.exit(failed ? 1 : 0);
