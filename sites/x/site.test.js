/**
 * X (Twitter) filter tests in Chromium and WebKit against fixtures/mock.html.
 */
const { chromium, webkit } = require('playwright');
const { X, X_URL, engineSource, serveXFixture, createReporter, gotoSafe, hidden, text, toast } = require('../../tests/helpers');

const BOOT = engineSource() + '\n;window.__INSTA_INJECTOR.initFilters(window.__INSTA_FILTERS, {}, {});';
const report = createReporter();
const check = report.check;

async function newPage(browser, opts = {}) {
  const { width = 1280, height = 900, before = [] } = opts;
  const context = await browser.newContext({ viewport: { width, height } });
  await context.route(X_URL, serveXFixture);
  for (const s of before) await context.addInitScript(s);
  await context.addInitScript(BOOT);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  return { context, page, errors };
}

async function expectHidden(suite, page, sel, want) {
  const got = await hidden(page, sel);
  check(suite, `${sel} ${want ? 'hidden' : 'visible'}`, got === want, `got ${got}`);
}

async function suiteX(browser, tag) {
  const S = `${tag} x`;
  const { context, page, errors } = await newPage(browser);
  await gotoSafe(page, `${X}/home`);
  check(S, 'stays on /home (no Instagram redirects)', page.url() === `${X}/home`, page.url());

  // Following tab picked, For you hidden
  check(S, 'Following tab selected', await page.evaluate(() =>
    document.getElementById('x-tab-following').getAttribute('aria-selected') === 'true'), 'not selected');
  await expectHidden(S, page, '#x-tab-foryou-wrap', true);
  const from = await page.evaluate(() => ({ attr: document.documentElement.getAttribute('data-ind-redirected-from'), snap: window.__INSTA_INJECTOR.inspect().redirectedFrom }));
  check(S, 'the switch to Following is marked as a redirect', from.attr === 'tab:For you' && from.snap === 'tab:For you', JSON.stringify(from));

  for (const sel of ['#cell-ad-tracked', '#cell-ad-label', '#cell-wtf-heading', '#cell-wtf-user', '#cell-wtf-more',
    '#x-wtf-aside', '#x-trends-section', '#x-grok', '#x-premium', '#x-premium-aside',
    '#x-reply-count', '#x-like-count', '#x-views', '#x-notif-badge']) {
    await expectHidden(S, page, sel, true);
  }
  for (const sel of ['#cell-normal', '#cell-normal-2', '#x-nav-explore', '#x-nav-notif', '#x-nav-dm']) {
    await expectHidden(S, page, sel, false);
  }
  check(S, 'tab title count stripped', (await page.title()) === 'Home / X', await page.title());

  // Late ad
  await page.evaluate(() => {
    const cell = document.createElement('div');
    cell.setAttribute('data-testid', 'cellInnerDiv');
    cell.id = 'cell-late-ad';
    cell.innerHTML = '<article data-testid="tweet"><span>Late brand</span><span>Promoted</span></article>';
    document.querySelector('[aria-label="Timeline: Your Home Timeline"]').appendChild(cell);
  });
  await page.waitForTimeout(250);
  await expectHidden(S, page, '#cell-late-ad', true);

  // Autoplay
  const paused = await page.evaluate(async () => {
    const v = document.getElementById('x-video');
    v.play().catch(() => {});
    await new Promise(r => setTimeout(r, 150));
    return v.paused;
  });
  check(S, 'autoplay paused', paused === true, `paused=${paused}`);

  const snap = await page.evaluate(() => window.__INSTA_INJECTOR.inspect());
  check(S, 'inspect reports X', snap.site === 'x' && snap.engine === 'running' && snap.filters.xAds.hidden >= 1 &&
    !('following' in snap.redirects) && !('ads' in snap.filters), JSON.stringify(snap));
  const adOwner = await page.evaluate(() => document.querySelector('#cell-ad-label').closest('[data-ind-hidden]').getAttribute('data-ind-hidden'));
  check(S, 'hidden promoted post names its filter', adOwner === 'xAds', adOwner);

  // Toggle ads off and on
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ xAds: false }, {}));
  await expectHidden(S, page, '#cell-ad-label', false);
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({}, {}));
  await expectHidden(S, page, '#cell-ad-label', true);

  // Explore keeps search, hides the feed
  await page.click('#x-nav-explore');
  await page.waitForTimeout(400);
  check(S, 'explore reached', page.url() === `${X}/explore`, page.url());
  await expectHidden(S, page, '#x-search', false);
  await expectHidden(S, page, '#cell-explore-trend', true);
  await expectHidden(S, page, '#cell-explore-post', true);

  // Profile counts hidden; follower lists elsewhere untouched
  await page.evaluate(() => window.__app.go('/friend'));
  await page.waitForTimeout(400);
  await expectHidden(S, page, '#x-following-count', true);
  await expectHidden(S, page, '#x-followers-count', true);
  await page.evaluate(() => window.__app.go('/friend/followers'));
  await page.waitForTimeout(400);
  await expectHidden(S, page, '#cell-follower', false);

  // Blocked trend pages
  await gotoSafe(page, `${X}/explore/tabs/trending`);
  check(S, 'trending tab goes home', page.url() === `${X}/home`, page.url());
  check(S, 'trends toast', (await toast(page)) === 'Trends are blocked', await toast(page));

  // Daily limit uses X's own setting, label and messages page
  await page.evaluate(() => {
    const d = new Date();
    const pad = n => (n < 10 ? '0' : '') + n;
    const date = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    localStorage.setItem('ind-usage-v1', JSON.stringify({ date, seconds: 16 * 60, extraMinutes: 0 }));
  });
  await gotoSafe(page, `${X}/home`);
  check(S, 'no overlay below the X limit', !(await page.$('[data-ind-ui="limit"]')), 'overlay present');
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({}, { xDailyLimitMinutes: 15 }));
  const limitText = await text(page, '[data-ind-ui="limit"]');
  check(S, 'overlay at the X limit says X', limitText && limitText.includes('on X today'), limitText);
  await page.click('text=Open messages');
  try { await page.waitForURL(`${X}/messages`, { timeout: 4000 }); } catch (e) {}
  await page.waitForTimeout(400);
  check(S, 'Open messages goes to X messages', page.url() === `${X}/messages`, page.url());
  check(S, 'no overlay in messages', !(await page.$('[data-ind-ui="limit"]')), 'overlay present');

  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

// A site that redraws its tabs back to "For you" after every click must not
// trigger endless clicking.
async function suiteTabLoop(browser, tag) {
  const S = `${tag} x tab loop`;
  const { context, page, errors } = await newPage(browser, { before: ['window.__resetTabsOnClick = true;'] });
  await gotoSafe(page, `${X}/home`);
  await page.waitForTimeout(1500);
  const clicks = await page.evaluate(() => window.__tabClicks);
  check(S, 'automatic tab clicks capped', clicks >= 1 && clicks <= 3, `clicks=${clicks}`);
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

(async () => {
  for (const [tag, type] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await type.launch();
    try {
      await suiteX(browser, tag);
      await suiteTabLoop(browser, tag);
    } catch (e) {
      check(tag, 'suite crashed', false, e.stack);
    }
    await browser.close();
  }
  report.finish('X');
})();
