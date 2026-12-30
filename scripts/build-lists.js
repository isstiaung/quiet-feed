/**
 * Writes helper/lists.js, the helper popup's list of lists, from lists/.
 * `--check` writes nothing and fails if that file is out of date.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { RAW_BASE, topicFiles, readList, siteOf } = require('./lists');

const check = process.argv.includes('--check');
// The helper's popup offers each list's link to copy.
const entries = topicFiles().map(file => ({
  file,
  site: siteOf(file),
  name: readList(file).meta.title.replace(/^Quiet Feed: /, ''),
  what: readList(file).meta.description.replace(/\. (Some rules need|Needs) the site in English$/i, ''),
  url: RAW_BASE + file,
}));
const helperFile = path.join(__dirname, '..', 'helper', 'lists.js');
const helperWant = '/** Made by "npm run build" from lists/. Do not edit. */\n\'use strict\';\nself.QuietFeedLists = ' + JSON.stringify(entries, null, 2) + ';\n';
if ((fs.existsSync(helperFile) ? fs.readFileSync(helperFile, 'utf8') : null) !== helperWant) {
  if (check) { console.error('helper/lists.js is out of date. Run "npm run build".'); process.exit(1); }
  fs.writeFileSync(helperFile, helperWant);
  console.log('wrote helper/lists.js');
}
