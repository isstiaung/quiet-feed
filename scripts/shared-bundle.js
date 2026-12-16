/**
 * Joins the registry and every folder in sites/ into the one filters.js the
 * extension and the app load. Used by sync-shared.js and by the tests.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/** Site folders, in name order. A folder counts once it has a site.js. */
function siteIds() {
  return fs.readdirSync(path.join(ROOT, 'sites'), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && fs.existsSync(path.join(ROOT, 'sites', entry.name, 'site.js')))
    .map(entry => entry.name)
    .sort();
}

function filtersSource() {
  const parts = [read('shared/registry.js')];
  for (const id of siteIds()) {
    parts.push(`// ── sites/${id}/site.js ──\n` + read(`sites/${id}/site.js`));
    const hooks = `sites/${id}/hooks.js`;
    if (fs.existsSync(path.join(ROOT, hooks))) parts.push(`// ── ${hooks} ──\n` + read(hooks));
  }
  return parts.join('\n');
}

const injectorSource = () => read('shared/injector.js');

/** The bundle's exports: { FILTERS, SITES, siteForHost, resolveEnabled, resolveSettings }. */
function load() {
  const mod = { exports: {} };
  // eslint-disable-next-line no-new-func
  new Function('module', 'exports', filtersSource())(mod, mod.exports);
  return mod.exports;
}

module.exports = { ROOT, siteIds, filtersSource, injectorSource, load };
