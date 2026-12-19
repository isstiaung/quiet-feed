/**
 * Tests that belong to no one site: the mobile app's injection script and
 * its URL helpers, run in Chromium and WebKit against Instagram's mock page.
 * Each site's own checks are in sites/<id>/site.test.js.
 *
 *   npm test            (from the repo root)
 */
const path = require('path');
const { chromium, webkit } = require('playwright');
const { IG, IG_URL, FIXTURE, engineSource, serveFixture, createReporter, gotoSafe, hidden, text, toast } = require('./helpers');

const { buildInjectScript, buildToastScript, buildUpdateScript, buildForegroundScript } = require('./.compiled/utils/filterBridge.js');
const mobile = require('./.compiled/utils/filters.js');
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
  for (const [tag, type] of [['chromium', chromium], ['webkit', webkit]]) {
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
