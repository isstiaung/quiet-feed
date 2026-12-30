/** The README: every list has its link, and every link is a list. */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('../scripts/lists');
const { ROOT, createReporter } = require('./pages');

const reporter = createReporter();
const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const linked = [...readme.matchAll(/https:\/\/raw\.githubusercontent\.com\/[^\s)]+/g)].map(m => m[0]);
const files = L.topicFiles();
for (const file of files) reporter.check('docs', 'the README links to ' + file, linked.includes(L.RAW_BASE + file), 'missing');
for (const url of new Set(linked)) reporter.check('docs', url + ' is a list', url.startsWith(L.RAW_BASE) && files.includes(url.slice(L.RAW_BASE.length)), 'no such list');
// The "Needs the site in English" column is worked out from the rules.
for (const file of files) {
  const row = readme.split('\n').find(l => l.startsWith('|') && l.includes('(' + L.RAW_BASE + file + ')'));
  const cells = row ? row.split('|').map(c => c.trim()) : [];
  const want = L.needsEnglish(L.readList(file).rules);
  reporter.check('docs', file + ': the README says "' + want + '" under Needs the site in English', cells[3] === want, 'says ' + cells[3]);
  const says = /needs? the site in English/i.test(L.readList(file).meta.description);
  reporter.check('docs', file + ': its own description mentions English exactly when it needs it', says === (want !== 'No'), L.readList(file).meta.description);
}
const manifest = require('../helper/manifest.json');
reporter.check('docs', 'the helper names a version', /^\d+\.\d+\.\d+$/.test(manifest.version), manifest.version);
for (const file of ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'LICENSE']) reporter.check('docs', file + ' exists', fs.existsSync(path.join(ROOT, file)), 'missing');
reporter.finish('docs');
