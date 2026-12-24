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
check('Instagram adds its four actions from hooks.js', Object.keys(shared.SITES.find(s => s.id === 'instagram').actions).sort().join(',') === 'hideAdPost,hideLabelledPost,hideNotesRow,hideSuggestionBlock', '');
check('the registry names no site', !/instagram|twitter|x\.com/i.test(fs.readFileSync(path.join(bundle.ROOT, 'shared/registry.js'), 'utf8')), '');
check('the engine has no X-only action left', !/cellInnerDiv/.test(bundle.injectorSource()), '');
const engineCode = bundle.injectorSource().split('\n').filter(line => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');
check('the engine has no Instagram-only code left', !/variant=|'instagram'|followingFeed|direct\/t\/|Suggested/.test(engineCode), (engineCode.match(/.*(variant=|'instagram'|followingFeed|direct\/t\/|Suggested).*/) || [''])[0]);
check('each site has its own test file', ids.every(id => fs.existsSync(path.join(bundle.ROOT, 'sites', id, 'site.test.js'))), '');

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
const bare = { exports: {} };
new Function('module', 'exports', bundle.filtersSource() + `
(function (root) { root.__QUIET_FEED.defineSite({ id: 'bare', label: 'Bare', origin: 'https://bare.test', hosts: /bare\\.test$/, matches: ['*://bare.test/*'], homePath: '/', messagesPath: '/m', limitExempt: /^\\/m/, filters: [] }); })(globalThis);`)(bare, bare.exports);
check('a site with no hooks file has no extra actions', Object.keys(bare.exports.SITES.find(s => s.id === 'bare').actions).length === 0, '');
check('hooks for an unknown site are refused', globalThis.__HOOK_THREW === true, '');
const kindOf = id => (shared.FILTERS.find(f => f.id === id) || {}).kind;
check('filters that hide feed items say what kind they hide',
  kindOf('ads') === 'ad' && kindOf('reels') === 'reel' && kindOf('suggestedPosts') === 'suggested_post' &&
  kindOf('stories') === 'story' && kindOf('suggestedAccounts') === 'suggested_account' &&
  kindOf('xAds') === 'ad' && kindOf('xWhoToFollow') === 'suggested_account', '');
check('every kind is in the shared vocabulary', shared.FILTERS.every(f => !f.kind || shared.KINDS.includes(f.kind)), '');
check('filters that hide no feed item have no kind', kindOf('likeCounts') === undefined && kindOf('xBadges') === undefined, '');
let kindThrew = false;
try {
  const bad = { exports: {} };
  new Function('module', 'exports', bundle.filtersSource() + `
(function (root) { root.__QUIET_FEED.defineSite({ id: 'badkind', label: 'B', origin: 'https://b.test', hosts: /b\\.test$/, matches: ['*://b.test/*'], homePath: '/', messagesPath: '/m', limitExempt: /^\\/m/, filters: [{ id: 'bk', label: 'x', description: 'x', kind: 'advert' }] }); })(globalThis);`)(bad, bad.exports);
} catch (e) { kindThrew = /unknown kind/.test(e.message); }
check('a made-up kind is refused', kindThrew, '');

// The extension runs on exactly the pages the sites ask for.
const manifest = JSON.parse(fs.readFileSync(path.join(bundle.ROOT, 'chrome-extension/manifest.json'), 'utf8'));
check('manifest matches come from the sites', manifest.content_scripts[0].matches.join(',') === shared.SITES.flatMap(s => s.matches).join(','), manifest.content_scripts[0].matches.join(','));
// The phone's storage for unsent records can't run here. Its write and its
// move return promises: dropped, the old file could be deleted before the new
// one is whole.
const storeCode = fs.readFileSync(path.join(bundle.ROOT, 'mobile/src/report.ts'), 'utf8');
const dropped = storeCode.split('\n').filter(line => /\.(write|move|copy)\(/.test(line) && !/\bawait\b|\breturn\b/.test(line));
check('the records file is written and moved before the old one goes', /await next\.write\(/.test(storeCode) && /await next\.move\(/.test(storeCode) && dropped.length === 0, dropped.join(' | '));

// The README tells people which certificate signs the app, and the release
// workflow refuses a build signed with another. The two must name the same one.
const statedCerts = ['README.md', '.github/workflows/release.yml'].map(f => (fs.readFileSync(path.join(bundle.ROOT, f), 'utf8').match(/\b[0-9a-f]{64}\b/g) || []).join());
check('the README and the release workflow name the same signing certificate', /^[0-9a-f]{64}$/.test(statedCerts[0]) && statedCerts[0] === statedCerts[1], statedCerts.join(' vs '));
check('each site has a mock page and a README', ids.every(id => fs.existsSync(path.join(bundle.ROOT, 'sites', id, 'fixtures/mock.html')) && fs.existsSync(path.join(bundle.ROOT, 'sites', id, 'README.md'))), '');

report.finish('registry');
