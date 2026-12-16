/**
 * Checks on how sites register: what `npm run sync` joins from sites/, the
 * order sites and filters come out in, and site hooks. No browser needed.
 */
const fs = require('fs');
const path = require('path');
const { createReporter } = require('./helpers');
const bundle = require('../scripts/shared-bundle');

const report = createReporter();
const check = (name, ok, detail) => report.check('registry', name, ok, detail);

const shared = bundle.load();
const ids = bundle.siteIds();
check('every folder in sites/ defines its site', ids.every(id => shared.SITES.some(s => s.id === id)), ids.join(','));
check('sites come out in their stated order', shared.SITES.map(s => s.id).join(',') === 'instagram,x', shared.SITES.map(s => s.id).join(','));
check('each filter is tagged with its folder', shared.FILTERS.every(f => ids.includes(f.site)), '');
const order = shared.FILTERS.map(f => f.site);
check('filters stay grouped by site, in site order', order.join(',') === order.slice().sort((a, b) => ids.indexOf(a) - ids.indexOf(b)).join(','), order.join(','));
check('a site file does not repeat its own id on filters', ids.every(id => !/^\s+site: '/m.test(fs.readFileSync(path.join(bundle.ROOT, 'sites', id, 'site.js'), 'utf8'))), '');
check('X adds its hideCell action from hooks.js', typeof shared.SITES.find(s => s.id === 'x').actions.hideCell === 'function', '');
check('a site without hooks has no extra actions', Object.keys(shared.SITES.find(s => s.id === 'instagram').actions).length === 0, '');
check('the registry names no site', !/instagram|twitter|x\.com/i.test(fs.readFileSync(path.join(bundle.ROOT, 'shared/registry.js'), 'utf8')), '');
check('the engine has no X-only action left', !/cellInnerDiv/.test(bundle.injectorSource()), '');

// A new folder is enough: join a made-up third site and see it arrive.
const extra = `
(function (root) {
  root.__QUIET_FEED.defineSite({
    id: 'example', order: 0, label: 'Example', origin: 'https://example.test', hosts: /(^|\\.)example\\.test$/,
    matches: ['*://*.example.test/*'], homePath: '/', messagesPath: '/inbox', limitExempt: /^\\/inbox/,
    filters: [{ id: 'exAds', label: 'Ads', description: 'Hide ads', defaultEnabled: true, css: ['.ad'] }],
  });
  root.__QUIET_FEED.defineHooks('example', { actions: { hideRow(el, rule, api) { api.hide(el); } } });
  let threw = false;
  try { root.__QUIET_FEED.defineHooks('nowhere', {}); } catch (e) { threw = true; }
  root.__HOOK_THREW = threw;
})(globalThis);`;
const mod = { exports: {} };
new Function('module', 'exports', bundle.filtersSource() + extra)(mod, mod.exports);
const three = mod.exports;
check('an added site sorts by its order', three.SITES.map(s => s.id).join(',') === 'example,instagram,x', three.SITES.map(s => s.id).join(','));
check('its filters lead the list and carry its id', three.FILTERS[0].id === 'exAds' && three.FILTERS[0].site === 'example', JSON.stringify(three.FILTERS[0]));
check('siteForHost finds it', (three.siteForHost('www.example.test') || {}).id === 'example', '');
check('its defaults resolve like any other site', three.resolveEnabled({}).exAds === true, '');
check('its hook action is attached', typeof three.SITES[0].actions.hideRow === 'function', '');
check('hooks for an unknown site are refused', globalThis.__HOOK_THREW === true, '');

// The extension runs on exactly the pages the sites ask for.
const manifest = JSON.parse(fs.readFileSync(path.join(bundle.ROOT, 'chrome-extension/manifest.json'), 'utf8'));
check('manifest matches come from the sites', manifest.content_scripts[0].matches.join(',') === shared.SITES.flatMap(s => s.matches).join(','), manifest.content_scripts[0].matches.join(','));
check('each site has a mock page and a README', ids.every(id => fs.existsSync(path.join(bundle.ROOT, 'sites', id, 'fixtures/mock.html')) && fs.existsSync(path.join(bundle.ROOT, 'sites', id, 'README.md'))), '');

report.finish('registry');
