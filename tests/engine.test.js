/**
 * Tests that belong to no one site: the mobile app's injection script and
 * its URL helpers, run in Chromium and WebKit against Instagram's mock page.
 * Each site's own checks are in sites/<id>/site.test.js.
 *
 *   npm test            (from the repo root)
 */
const path = require('path');
const { chromium, webkit } = require('playwright');
const { IG, IG_URL, FIXTURE, engineSource, serveFixture, createReporter, gotoSafe, hidden, text, toast, browsersToTest } = require('./helpers');

const { buildInjectScript, buildToastScript, buildUpdateScript, buildForegroundScript, buildStateScript } = require('./.compiled/utils/filterBridge.js');
const view = require('./.compiled/utils/settingsView.js');
const mobile = require('./.compiled/utils/filters.js');
const { readLink } = require('./.compiled/utils/incomingLink.js');
const theme = require('./.compiled/utils/theme.js');

// The daily limit is off to start; these suites switch it on to test it.
const EXT_BOOT = engineSource() + '\n;window.__INSTA_INJECTOR.initFilters(window.__INSTA_FILTERS, { dailyLimit: true, xDailyLimit: true }, {});';
const redirectedFrom = page => page.evaluate(() => ({ attr: document.documentElement.getAttribute('data-ind-redirected-from'), snap: window.__INSTA_INJECTOR.inspect().redirectedFrom }));
const report = createReporter();
const check = report.check;

async function newPage(browser, opts = {}) {
  const { width = 1280, height = 900, initScripts = [EXT_BOOT], handler } = opts;
  const context = await browser.newContext({ viewport: { width, height } });
  await context.route(IG_URL, handler || serveFixture);
  await context.route(/threads\.(com|net)/, route => route.abort());
  for (const s of initScripts) await context.addInitScript(s);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  return { context, page, errors };
}

async function expectHidden(suite, page, sel, want) {
  const got = await hidden(page, sel);
  check(suite, `${sel} ${want ? 'hidden' : 'visible'}`, got === want, `got ${got}`);
}

function todayKey() {
  const d = new Date();
  const pad = n => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

async function suiteMobileBridge(browser, tag) {
  const S = `${tag} mobile bridge`;
  const script = buildInjectScript(mobile.getDefaults(), mobile.getSettingDefaults());
  const { context, page, errors } = await newPage(browser, { width: 390, height: 844, initScripts: [script] });
  await gotoSafe(page, mobile.startUrl('instagram', mobile.getDefaults()));

  // The WebView injects again after load with the same settings: no work.
  const reveals = await page.evaluate(async code => {
    let count = 0;
    const mo = new MutationObserver(ms => ms.forEach(m => {
      if (!m.target.hasAttribute('data-ind-hidden')) count++;
    }));
    mo.observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ['data-ind-hidden'] });
    (0, eval)(code);
    await new Promise(r => setTimeout(r, 100));
    mo.disconnect();
    return count;
  }, script);
  check(S, 'second identical injection does no work', reveals === 0, `reveals=${reveals}`);
  check(S, 'engine running', await page.evaluate(() => !!window.__INSTA_INJECTOR), 'no injector');
  await expectHidden(S, page, '#post-sponsored', true);
  await expectHidden(S, page, '#post-normal', false);

  await page.evaluate(buildInjectScript({ ...mobile.getDefaults(), ads: false }, mobile.getSettingDefaults()));
  await expectHidden(S, page, '#post-sponsored', false);

  // Changed choices reach the open page without reloading it
  await page.evaluate(() => { window.__samePage = true; });
  await page.evaluate(buildUpdateScript({ ...mobile.getDefaults(), dailyLimit: true }, mobile.getSettingDefaults()));
  await expectHidden(S, page, '#post-sponsored', true);
  await page.evaluate(buildUpdateScript({ ...mobile.getDefaults(), dailyLimit: true, ads: false }, mobile.getSettingDefaults()));
  await expectHidden(S, page, '#post-sponsored', false);
  check(S, 'live update keeps the page', await page.evaluate(() => window.__samePage === true), 'page reloaded');

  // A site covered by Settings or by the other site: no time counted, no playback
  const usedNow = () => page.evaluate(() => window.__INSTA_INJECTOR.inspect().limit.usedSeconds);
  await page.waitForTimeout(2200);
  const usedBefore = await usedNow();
  check(S, 'time counts while on screen', usedBefore >= 1, `used=${usedBefore}`);
  await page.evaluate(buildForegroundScript(false));
  const covered = await page.evaluate(() => window.__INSTA_INJECTOR.inspect());
  check(S, 'covered page reports paused', covered.foreground === false && covered.limit.state === 'paused', JSON.stringify(covered.limit));
  await page.waitForTimeout(2200);
  check(S, 'no time counted while covered', (await usedNow()) === usedBefore, `before=${usedBefore} after=${await usedNow()}`);
  const playedCovered = await page.evaluate(async () => {
    const v = document.querySelector('video');
    if (!v) return 'no video';
    v.dispatchEvent(new Event('play'));
    document.body.click();
    v.play().catch(() => {});
    await new Promise(r => setTimeout(r, 150));
    return v.paused;
  });
  check(S, 'nothing plays while covered', playedCovered === true, `paused=${playedCovered}`);
  await page.evaluate(buildForegroundScript(true));
  await page.waitForTimeout(2200);
  const uncovered = await page.evaluate(() => window.__INSTA_INJECTOR.inspect());
  check(S, 'counting resumes on screen', uncovered.foreground === true && uncovered.limit.state === 'counting' &&
    uncovered.limit.usedSeconds > usedBefore && uncovered.limit.usedSeconds <= usedBefore + 4, JSON.stringify(uncovered.limit));
  check(S, 'phone layout reported', await page.evaluate(() => window.__INSTA_INJECTOR.inspect().layout) === 'narrow', '');

  await page.evaluate(buildToastScript('Hello from the app'));
  check(S, 'native toast shows', (await toast(page)) === 'Quiet Feed: Hello from the app', await toast(page));
  // Settings asks the page what it is doing, for its counts.
  await page.evaluate(() => { window.__posted = []; window.ReactNativeWebView = { postMessage: m => window.__posted.push(m) }; });
  await page.evaluate(buildStateScript());
  const posted = await page.evaluate(() => window.__posted);
  const state = posted.length === 1 && view.isStateMessage(posted[0]) ? view.readState(posted[0], 'instagram') : null;
  const truth = await page.evaluate(() => { const s = window.__INSTA_INJECTOR.inspect(); return { total: s.hiddenTotal, ads: s.filters.ads }; });
  check(S, 'a page answers Settings with what it has hidden', !!state && state.hiddenTotal === truth.total && state.hiddenTotal > 0
    && state.hidden.ads === (truth.ads.enabled ? truth.ads.hidden : 0), JSON.stringify({ posted: posted.length, state: state && { t: state.hiddenTotal, h: state.hidden }, truth }));
  check(S, 'the answer is not read as another site\'s', posted.length === 1 && view.readState(posted[0], 'x') === null, '');
  const card = state ? view.statusCard('instagram', true, state) : null;
  check(S, 'Settings shows the count for the open page', !!card && card.tone !== 'idle' && card.number === String(truth.total) && /hidden on this page/.test(card.main), JSON.stringify(card));
  const shared = state ? JSON.parse(view.diagnosticsText('9.9.9', state)) : {};
  check(S, 'diagnostics carry the version and the engine\'s whole snapshot', shared.quietFeed === '9.9.9' && !!shared.state && shared.state.site === 'instagram' && shared.state.engine === 'running' && typeof shared.state.path === 'string', JSON.stringify(shared).slice(0, 200));
  check(S, 'with no reporting, diagnostics say nothing about it, and no save has been pressed', shared.report === null && shared.state.lastSave === null, JSON.stringify([shared.report, shared.state.lastSave]));
  // With reporting on, the page adds what its collector sees.
  await page.evaluate(() => { window.__posted = []; });
  await page.evaluate(buildStateScript('({ running: true, posts: 4, site: "instagram", deep: { deeper: { gone: 1 } }, long: "' + 'z'.repeat(400) + '" })'));
  const withReport = view.readState((await page.evaluate(() => window.__posted))[0] || '', 'instagram');
  check(S, 'diagnostics carry a trimmed summary of reporting on the page', !!withReport && withReport.report.running === true && withReport.report.posts === 4
    && withReport.report.deep.deeper === null && withReport.report.long.length <= 201 && JSON.parse(view.diagnosticsText('1', withReport)).report.posts === 4, JSON.stringify(withReport && withReport.report).slice(0, 200));

  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

function unitChecks() {
  const S = 'unit';
  const all = mobile.getDefaults();
  const cases = [
    [`${IG}/reels/`, all, 'Reels are blocked'],
    [`${IG}/reel/abc/?igsh=1`, all, 'Reels are blocked'],
    [`${IG}/alice/reels/`, all, 'Reels are blocked'],
    [`${IG}/explore/`, all, null],
    [`${IG}/explore/search/`, all, null],
    [`${IG}/explore/search/keyword/`, all, 'Explore is blocked'],
    [`${IG}/explore/tags/cats/`, all, 'Explore is blocked'],
    [`${IG}/stories/alice/1/`, all, 'Stories are blocked'],
    [`${IG}/alice/`, all, null],
    [`${IG}/direct/inbox/`, all, null],
    ['https://instagram.com/reels/', all, 'Reels are blocked'],
    ['https://example.com/reels/', all, null],
    ['https://x.com/explore/tabs/trending', all, 'Trends are blocked'],
    ['https://twitter.com/i/trends', all, 'Trends are blocked'],
    ['https://x.com/explore', all, null],
    ['https://x.com/home', all, null],
    ['https://x.com/reels/', all, null],
    ['https://www.instagram.com/explore/tabs/trending', all, 'Explore is blocked'],
    [`${IG}/reels/`, { ...all, reels: false }, null],
  ];
  for (const [url, map, want] of cases) {
    const got = mobile.blockedMessageFor(url, map);
    check(S, `blockedMessageFor ${url}${map.reels === false ? ' (reels off)' : ''}`, got === want, `got ${got}`);
  }
  check(S, 'startUrl following', mobile.startUrl('instagram', all) === `${IG}/?variant=following`, mobile.startUrl('instagram', all));
  check(S, 'startUrl plain', mobile.startUrl('instagram', { ...all, followingFeed: false }) === `${IG}/`, '');
  check(S, 'startUrl X', mobile.startUrl('x', all) === 'https://x.com/home', mobile.startUrl('x', all));

  const OLD = ['reels', 'ads', 'explore', 'suggestedPosts', 'stories', 'shopping', 'likeCounts',
    'suggestedAccounts', 'threadsPromos', 'notificationBadges'];
  const v1User = Object.fromEntries(OLD.map(k => [k, k !== 'reels']));
  const merged = mobile.withDefaults(v1User);
  check(S, 'saved choices kept, new filters get defaults', merged.reels === false && merged.autoplay === true && merged.dailyLimit === false, JSON.stringify(merged));
  const allOff = mobile.withDefaults(Object.fromEntries(OLD.map(k => [k, false])));
  check(S, 'everything-off user keeps new filters off', !allOff.dailyLimit && !allOff.followingFeed && !allOff.autoplay, JSON.stringify(allOff));
  const partial = mobile.withDefaults({ ads: false, suggestedPosts: false });
  check(S, 'partial update keeps other defaults', partial.reels === true && partial.ads === false, JSON.stringify(partial));
  const settings = mobile.withSettingDefaults({ dailyLimitMinutes: 'x' });
  check(S, 'bad setting falls back to default', settings.dailyLimitMinutes === 30, JSON.stringify(settings));
  const defaults = mobile.getDefaults();
  check(S, 'the daily limit and One at a Time start off, everything else on',
    Object.keys(defaults).filter(id => !defaults[id]).sort().join(',') === 'dailyLimit,pagedFeed,xDailyLimit,xPagedFeed', JSON.stringify(defaults));

  // The app's Settings: one site at a time, in the popup's sections.
  const igSections = view.sectionsFor('instagram');
  const xSections = view.sectionsFor('x');
  const idsOf = sections => sections.flatMap(section => section.data.map(f => f.id));
  check(S, 'Settings lists each site\'s filters once, under the popup\'s headings',
    igSections.map(s => s.title).join('|') === 'On the page|Your feed|Time' && xSections.map(s => s.title).join('|') === 'On the page|Your feed|Time'
    && idsOf(igSections).sort().join() === mobile.filtersForSite('instagram').map(f => f.id).sort().join()
    && idsOf(xSections).sort().join() === mobile.filtersForSite('x').map(f => f.id).sort().join()
    && !idsOf(igSections).some(id => idsOf(xSections).includes(id)), JSON.stringify([igSections.map(s => s.title), xSections.map(s => s.title)]));
  check(S, 'Settings opens on the site you were on, or the first if it doesn\'t know it',
    view.siteToShow('x') === 'x' && view.siteToShow('instagram') === 'instagram' && view.siteToShow('') === 'instagram' && view.siteToShow('nope') === 'instagram' && view.siteToShow(undefined) === 'instagram', '');
  const mine = { ...defaults, ads: false, xAds: false, dailyLimit: true };
  const mySettings = { ...mobile.getSettingDefaults(), dailyLimitMinutes: 60, xDailyLimitMinutes: 15 };
  const igOff = view.withSiteOff('instagram', mine);
  check(S, '"Turn all off" turns off the shown site only',
    view.siteAllOff('instagram', igOff) && !view.siteAllOff('x', igOff) && mobile.filtersForSite('x').every(f => igOff[f.id] === mine[f.id]) && !view.siteAllOff('instagram', mine), JSON.stringify(igOff));
  const igBack = view.withSiteDefaults('instagram', mine, mySettings);
  check(S, '"Back to defaults" resets the shown site only, with its settings',
    view.siteAtDefaults('instagram', igBack.enabledMap, igBack.settings) && !view.siteAtDefaults('instagram', mine, mySettings)
    && igBack.enabledMap.ads === true && igBack.enabledMap.dailyLimit === false && igBack.settings.dailyLimitMinutes === mobile.getSettingDefaults().dailyLimitMinutes
    && igBack.enabledMap.xAds === false && igBack.settings.xDailyLimitMinutes === 15 && !view.siteAtDefaults('x', igBack.enabledMap, igBack.settings), JSON.stringify(igBack));
  // What a page may say about itself: a page can post anything.
  const say = state => JSON.stringify({ qf: 1, kind: 'state', state });
  const honest = { site: 'instagram', engine: 'running', hiddenTotal: 3, filters: { ads: { enabled: true, hidden: 2 }, reels: { enabled: false, hidden: 9 }, xAds: { enabled: true, hidden: 5 }, made: { enabled: true, hidden: 1 } }, limit: { state: 'counting', usedSeconds: 600, allowedSeconds: 1800 } };
  const read = view.readState(say(honest), 'instagram');
  check(S, 'a page\'s answer gives counts for that site\'s switched-on filters only',
    !!read && read.hiddenTotal === 3 && read.hidden.ads === 2 && read.hidden.reels === 0 && !('xAds' in read.hidden) && !('made' in read.hidden), JSON.stringify(read && read.hidden));
  const odd = view.readState(say({ ...honest, hiddenTotal: '<b>7</b>', filters: { ads: { enabled: true, hidden: -4 }, reels: 'x' }, limit: { state: 'nonsense', usedSeconds: 'a' } }), 'instagram');
  check(S, 'anything that is not a plain count reads as zero', !!odd && odd.hiddenTotal === 0 && odd.hidden.ads === 0 && odd.limit.state === 'off', JSON.stringify(odd && [odd.hiddenTotal, odd.hidden.ads, odd.limit]));
  check(S, 'an answer for another site, from an engine not running, or not an answer at all is dropped',
    view.readState(say(honest), 'x') === null && view.readState(say({ ...honest, engine: 'idle' }), 'instagram') === null
    && view.readState('{"rr":1,"kind":"record"}', 'instagram') === null && view.readState('not json', 'instagram') === null && view.readState(say(null), 'instagram') === null
    && view.readState('{"qf":1,"kind":"state","state":' + ' '.repeat(200001) + '{}}', 'instagram') === null, '');
  check(S, 'the collector\'s records are not taken for an answer', view.isStateMessage(say(honest)) && !view.isStateMessage('{"rr":1,"kind":"record","record":{"qf":1}}') && !view.isStateMessage(''), '');
  // How a save went with Rot Report reaches the app as one word, and is
  // added to what diagnostics say of reporting.
  const note = how => JSON.stringify({ qf: 1, kind: 'save', how });
  check(S, 'a page\'s word on how a save went is read only if it is one short plain word',
    view.readSaveNote(note('kept')) === 'kept' && view.readSaveNote(note('page-excluded')) === 'page-excluded' && view.readSaveNote(note('<b>x</b>')) === null
    && view.readSaveNote(note('a'.repeat(60))) === null && view.readSaveNote(note(7)) === null && view.readSaveNote(say(honest)) === null && view.readSaveNote('nope') === null
    && view.isStateMessage(note('kept')) && view.readState(note('kept'), 'instagram') === null, '');
  const notedState = view.withSaveNote(read, 'kept');
  check(S, 'the word is added to the diagnostics, and nothing is added without one',
    notedState.report.lastSave === 'kept' && view.withSaveNote(read, null) === read && JSON.parse(view.diagnosticsText('1', notedState)).report.lastSave === 'kept' && notedState.hiddenTotal === read.hiddenTotal, JSON.stringify(notedState.report));
  // What can be shared from a page's answer is trimmed: a page can post anything.
  const stuffed = view.readState(say({ ...honest, path: 'p'.repeat(5000), extra: { deep: { deeper: { deepest: { more: { most: { gone: 1 } } } } } }, fn: undefined, list: Array.from({ length: 5000 }, (_, i) => i) }), 'instagram');
  const sharedText = stuffed ? view.diagnosticsText('1.0.0', stuffed) : '';
  check(S, 'a shared snapshot is cut to short texts and a bounded size', !!stuffed && stuffed.raw.path.length <= 201 && sharedText.length < 30000 && stuffed.raw.site === 'instagram' && stuffed.raw.hiddenTotal === 3, String(sharedText.length));
  // Where a link has led the WebView.
  const away = { 'https://www.youtube.com/watch?v=1': 'www.youtube.com', 'http://news.example': 'news.example', 'https://x.com.evil.example/home': 'x.com.evil.example', 'https://user@EVIL.example:8443/x': 'evil.example',
    'https://www.instagram.com/p/abc/': null, 'https://x.com/home': null, 'https://help.instagram.com/': null, 'https://l.instagram.com/?u=1': null, 'https://mobile.twitter.com/a': null, 'about:blank': null, '': null };
  for (const [url, host] of Object.entries(away)) check(S, `off-site host of ${url || '(empty)'}`, mobile.offSiteHost(url) === host, String(mobile.offSiteHost(url)));
  // A page can be made by another page and have no address of its own. One
  // made off the sites is off the sites, so the bar that says where you are stays.
  const made = { 'blob:https://evil.example/0a1b-2c3d': 'evil.example', 'blob:null/0a1b': mobile.NO_ADDRESS, 'BLOB:https://x.com.evil.example/1': 'x.com.evil.example', 'blob:blob:https://evil.example/1': 'evil.example',
    'data:text/html,<h1>Log in to Instagram</h1>': mobile.NO_ADDRESS, 'DATA:text/html;base64,AAAA': mobile.NO_ADDRESS, 'blob:https://www.instagram.com/0a1b-2c3d': null, 'blob:https://x.com/9': null, 'blob:http://x.com/9': mobile.NO_ADDRESS };
  for (const [url, host] of Object.entries(made)) check(S, `off-site host of ${url.slice(0, 40)}`, mobile.offSiteHost(url) === host, String(mobile.offSiteHost(url)));
  const loads = [
    ['https://evil.example/next', 'https://evil.example/', true], ['data:text/html,<h1>Log in</h1>', 'https://evil.example/', false], ['blob:https://evil.example/1', 'https://evil.example/', false],
    ['data:text/html,x', 'data:text/html,y', false], ['blob:https://www.instagram.com/1', 'https://www.instagram.com/', true], ['data:image/png;base64,AAAA', 'https://x.com/home', true],
    ['about:blank', 'https://evil.example/', true], ['instagram://user?username=a', 'https://www.instagram.com/', false], ['intent://x.com/#Intent;end', 'https://x.com/home', false], ['https://www.instagram.com/', '', true],
  ];
  for (const [url, from, want] of loads) check(S, `${want ? 'may' : 'may not'} load ${url.slice(0, 32)} from ${from.slice(0, 28) || '(the start)'}`, mobile.mayLoad(url, from) === want, String(mobile.mayLoad(url, from)));
  check(S, 'only a web address is offered to the phone\'s browser', mobile.isWebAddress('https://evil.example/') && mobile.isWebAddress('HTTP://a.example') && !mobile.isWebAddress('blob:https://evil.example/1') && !mobile.isWebAddress('data:text/html,x') && !mobile.isWebAddress(''), '');
  check(S, 'the app\'s scripts are kept to the sites\' own hosts', mobile.SITE_HOSTS.slice().sort().join() === 'instagram.com,mobile.twitter.com,mobile.x.com,twitter.com,www.instagram.com,www.twitter.com,www.x.com,x.com', mobile.SITE_HOSTS.join());
  const counting = view.statusCard('instagram', true, read);
  const reached = view.statusCard('instagram', true, view.readState(say({ ...honest, limit: { state: 'reached', usedSeconds: 1900, allowedSeconds: 1800 } }), 'instagram'));
  check(S, 'the card shows the count and today\'s minutes', counting.tone === 'live' && counting.number === '3' && counting.sub === '10 of 30 minutes used today' && Math.abs(counting.share - 1 / 3) < 0.001, JSON.stringify(counting));
  const nearly = view.statusCard('instagram', true, view.readState(say({ ...honest, limit: { state: 'counting', usedSeconds: 1799, allowedSeconds: 1800 } }), 'instagram'));
  check(S, 'a limit not reached yet is not shown as all used', nearly.sub === '29 of 30 minutes used today', String(nearly.sub));
  check(S, 'the card warns when today\'s minutes are used up', reached.tone === 'warn' && /used up/.test(reached.sub) && reached.share === 1, JSON.stringify(reached));
  const one = view.statusCard('instagram', true, view.readState(say({ ...honest, hiddenTotal: 1, limit: { state: 'off' } }), 'instagram'));
  check(S, 'one thing hidden reads as one thing', one.number === '1' && one.main === 'thing hidden on this page' && one.sub === null && one.share === null, JSON.stringify(one));
  const unopened = view.statusCard('x', false, null);
  const silent = view.statusCard('x', true, null);
  check(S, 'a site that isn\'t loaded, or hasn\'t answered, shows no count', unopened.tone === 'idle' && unopened.number === null && /Open X/.test(unopened.sub) && silent.number === null && silent.sub !== unopened.sub
    && view.statusCard('x', true, read).number === null, JSON.stringify([unopened, silent]));

  // Links handed to the app from outside: tapped in another app, or shared.
  const link = text => { const found = readLink(text); return found ? found.siteId + ' ' + found.url + ' ' + found.path : null; };
  check(S, 'a tapped Instagram link opens on Instagram, without the part that says who shared it',
    link('https://www.instagram.com/reel/AbC_1-x/?igsh=MWx5&img_index=2') === 'instagram https://www.instagram.com/reel/AbC_1-x/?img_index=2 /reel/AbC_1-x/' &&
    link('https://instagram.com/p/XYZ/?utm_source=ig_web_copy_link&igshid=abc') === 'instagram https://www.instagram.com/p/XYZ/ /p/XYZ/', link('https://www.instagram.com/reel/AbC_1-x/?igsh=MWx5&img_index=2'));
  check(S, 'an X link opens on X, whichever of its names it uses',
    link('https://twitter.com/someone/status/123?s=20&t=AbCd') === 'x https://x.com/someone/status/123 /someone/status/123' &&
    link('https://mobile.twitter.com/someone') === 'x https://x.com/someone /someone' &&
    link('https://x.com/search?q=cats&f=live&s=20') === 'x https://x.com/search?q=cats&f=live /search' &&
    link('HTTPS://X.COM/someone#top') === 'x https://x.com/someone /someone', link('https://twitter.com/someone/status/123?s=20&t=AbCd'));
  check(S, 'shared words with a link in them give the link, without the full stop after it',
    link('Look at this https://x.com/a/status/9. It is good') === 'x https://x.com/a/status/9 /a/status/9' &&
    link('(see https://www.instagram.com/p/XYZ/)') === 'instagram https://www.instagram.com/p/XYZ/ /p/XYZ/' &&
    link('first https://example.com/a then https://x.com/b') === 'x https://x.com/b /b', link('Look at this https://x.com/a/status/9. It is good'));
  const refused = [
    'http://x.com/a', 'x.com/a', 'javascript:alert(1)', 'intent://x.com/a#Intent;scheme=https;end', 'twitter://user?screen_name=a',
    'me.quietfeed://expo-sharing', 'https://x.com.evil.example/a', 'https://evil.example/?u=https://x.com/a', 'https://evilx.com/a',
    'https://someone@x.com/a', 'https://x.com:8443/a', 'https://x.com\\@evil.example/a', 'https://x.com/a\\b',
    'https://help.instagram.com/123', 'https://about.x.com/', 'https://x.com/\u00e9', 'https://x.com/a\u0000b',
    'https://x.com/' + 'a'.repeat(2100), 'x'.repeat(4001) + ' https://x.com/a', '', null, undefined, 7, { url: 'https://x.com/a' },
  ].filter(text => readLink(text) !== null);
  check(S, 'anything that is not a plain https link to one of the sites is refused', refused.length === 0, JSON.stringify(refused));
  const many = readLink(Array.from({ length: 9 }, (_, i) => 'https://example.com/' + i).join(' ') + ' https://x.com/late');
  check(S, 'only the first few addresses in shared text are looked at', many === null, JSON.stringify(many));
  const passScript = buildInjectScript(mobile.getDefaults(), mobile.getSettingDefaults(), '/reel/a"b/');
  check(S, 'the page script tells the engine about a link before it starts, and says nothing without one',
    passScript.indexOf('api.setPass("/reel/a\\"b/")') !== -1 && passScript.indexOf('api.setPass(') < passScript.indexOf('api.initFilters(') &&
    buildInjectScript(mobile.getDefaults(), mobile.getSettingDefaults()).indexOf('api.setPass(') === -1 &&
    buildInjectScript(mobile.getDefaults(), mobile.getSettingDefaults(), null) === buildInjectScript(mobile.getDefaults(), mobile.getSettingDefaults()), '');

  // The app's light and dark colours: every text can be read on its background.
  check(S, 'the app follows the phone: dark when it says dark, light otherwise',
    theme.themeFor('dark').scheme === 'dark' && theme.themeFor('light').scheme === 'light' && theme.themeFor(null).scheme === 'light', '');
  for (const scheme of ['light', 'dark']) {
    const weak = theme.textPairs(theme.themeFor(scheme)).map(([name, fg, bg]) => [name, theme.contrast(fg, bg)]).filter(([, c]) => c < 4.5);
    check(S, `every text colour in the ${scheme} theme has enough contrast`, weak.length === 0, weak.map(([n, c]) => `${n} ${c.toFixed(2)}`).join(', '));
  }
  check(S, 'contrast is measured the standard way', Math.abs(theme.contrast('#000000', '#ffffff') - 21) < 0.01 && Math.abs(theme.contrast('#777777', '#ffffff') - 4.48) < 0.02, String(theme.contrast('#777777', '#ffffff')));
}

(async () => {
  unitChecks();
  for (const [tag, type] of browsersToTest({ chromium, webkit })) {
    const browser = await type.launch();
    try {
      await suiteMobileBridge(browser, tag);
    } catch (e) {
      check(tag, 'suite crashed', false, e.stack);
    }
    await browser.close();
  }
  report.finish('engine');
})();
