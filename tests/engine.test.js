/**
 * Filter engine tests in Chromium and WebKit against sites/instagram/fixtures/mock.html.
 * Also covers the mobile injection script and URL helpers.
 *
 *   npm test            (from the repo root)
 */
const path = require('path');
const { chromium, webkit } = require('playwright');
const { IG, IG_URL, FIXTURE, engineSource, serveFixture, createReporter, gotoSafe, hidden, text, toast } = require('./helpers');

const { buildInjectScript, buildToastScript, buildUpdateScript, buildForegroundScript } = require('./.compiled/utils/filterBridge.js');
const mobile = require('./.compiled/utils/filters.js');

const EXT_BOOT = engineSource() + '\n;window.__INSTA_INJECTOR.initFilters(window.__INSTA_FILTERS, {}, {});';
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

async function suiteDesktop(browser, tag) {
  const S = `${tag} desktop`;
  const { context, page, errors } = await newPage(browser);

  await gotoSafe(page, `${IG}/`);
  check(S, 'home redirects to Following feed', page.url() === `${IG}/?variant=following`, page.url());
  let from = await redirectedFrom(page);
  check(S, 'Following redirect marks the page it came from', from.attr === '/' && from.snap === '/', JSON.stringify(from));

  for (const sel of ['#post-sponsored', '#post-spanish-ad', '#post-suggested', '#post-reel', '#carousel',
    '#cutoff-heading', '#post-after-cutoff-1', '#post-after-cutoff-2', '#side-sugg', '#likes',
    '#stories [role="list"]', '#ring', '#nav-reels', '#nav-explore', '#threads-link', '#dm-badge', '#notif-dot']) {
    await expectHidden(S, page, sel, true);
  }
  for (const sel of ['#post-normal', '#post-caption-sponsored', '#post-after-suggested', '#post-before-cutoff',
    '#hashtag', '#nav-dm', '#nav-home']) {
    await expectHidden(S, page, sel, false);
  }
  check(S, 'comment count removed', (await text(page, '#comments')) === 'View all comments', await text(page, '#comments'));
  check(S, 'hashtag text kept', (await text(page, '#hashtag')) === '#cats', await text(page, '#hashtag'));
  check(S, 'tab title count stripped', (await page.title()) === 'Instagram', await page.title());

  // The state snapshot, and which filter hid what
  const inspect = () => page.evaluate(() => window.__INSTA_INJECTOR.inspect());
  const snap = await inspect();
  check(S, 'inspect names the states', snap.version === 1 && snap.site === 'instagram' && snap.engine === 'running' &&
    snap.page === 'allowed' && snap.layout === 'wide' && snap.limit.state === 'counting' &&
    snap.redirects.following === 'on', JSON.stringify(snap));
  check(S, 'inspect counts per filter', snap.filters.ads.enabled && snap.filters.ads.hidden === 2 &&
    snap.filters.reels.hidden >= 1 && snap.hiddenTotal >= snap.filters.ads.hidden, JSON.stringify(snap.filters));
  check(S, 'inspect total matches the filters', snap.hiddenTotal ===
    Object.values(snap.filters).reduce((sum, f) => sum + f.hidden, 0), JSON.stringify(snap));
  const owner = sel => page.evaluate(q => document.querySelector(q).getAttribute('data-ind-hidden'), sel);
  check(S, 'hidden ad names its filter', (await owner('#post-sponsored')) === 'ads', await owner('#post-sponsored'));
  check(S, 'hidden suggestion names its filter', (await owner('#post-suggested')) === 'suggestedPosts', await owner('#post-suggested'));
  check(S, 'post after cutoff names its filter', (await owner('#post-after-cutoff-1')) === 'suggestedPosts', await owner('#post-after-cutoff-1'));

  // New content arriving after load
  await page.evaluate(() => {
    const feed = document.getElementById('feed');
    const add = (id, html) => {
      const wrap = document.createElement('div');
      wrap.innerHTML = `<article id="${id}">${html}</article>`;
      feed.appendChild(wrap);
    };
    add('late-ad', '<header><span>Sponsored</span></header>');
    add('late-after-cutoff', '<p>more suggestions</p>');
    document.querySelector('#comments').firstChild.nodeValue = 'View all 300 comments';
  });
  await page.waitForTimeout(300);
  await expectHidden(S, page, '#late-ad', true);
  await expectHidden(S, page, '#late-after-cutoff', true);
  check(S, 'updated comment count removed again', (await text(page, '#comments')) === 'View all comments', await text(page, '#comments'));

  // A stories list that exists empty and gets its avatars later
  await page.evaluate(() => {
    const tray = document.createElement('div');
    tray.innerHTML = '<div role="list" id="late-list"></div>';
    document.getElementById('feed').prepend(tray);
  });
  await page.waitForTimeout(150);
  await expectHidden(S, page, '#late-list', false);
  await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 66;
    c.height = 66;
    document.getElementById('late-list').appendChild(c);
  });
  await page.waitForTimeout(150);
  await expectHidden(S, page, '#late-list', true);

  // A new unread badge is hidden right away, not on the slow sweep
  await page.evaluate(() => {
    const b = document.createElement('div');
    b.className = 'badge';
    b.id = 'dm-badge-2';
    b.textContent = '5';
    document.getElementById('nav-dm').appendChild(b);
  });
  await page.waitForTimeout(250);
  await expectHidden(S, page, '#dm-badge-2', true);

  // Hashtag link is stopped before the router sees it
  const rendersBefore = await page.evaluate(() => window.__renders);
  await page.click('#hashtag');
  await page.waitForTimeout(200);
  check(S, 'hashtag click blocked', page.url() === `${IG}/?variant=following` &&
    (await page.evaluate(() => window.__renders)) === rendersBefore, page.url());
  check(S, 'hashtag toast', (await toast(page)) === 'Explore is blocked', await toast(page));

  // Home on the Following feed scrolls instead of leaving it
  await page.click('#nav-home');
  await page.waitForTimeout(300);
  check(S, 'home click stays on Following feed', page.url() === `${IG}/?variant=following`, page.url());

  // Autoplay: blocked after a click elsewhere, allowed right after tapping the video
  const autoPaused = await page.evaluate(async () => {
    const v = document.getElementById('feed-video');
    v.play().catch(() => {});
    await new Promise(r => setTimeout(r, 150));
    return v.paused;
  });
  check(S, 'autoplay paused without a tap on the post', autoPaused === true, `paused=${autoPaused}`);
  await page.click('#feed-video');
  const tapPaused = await page.evaluate(async () => {
    const v = document.getElementById('feed-video');
    v.play().catch(() => {});
    await new Promise(r => setTimeout(r, 150));
    return v.paused;
  });
  check(S, 'video plays after tap', tapPaused === false, `paused=${tapPaused}`);

  // Toggling filters off reveals content, on hides it again
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ ads: false, suggestedPosts: false }, {}));
  await expectHidden(S, page, '#post-sponsored', false);
  await expectHidden(S, page, '#post-suggested', false);
  await expectHidden(S, page, '#post-after-cutoff-1', false);
  await expectHidden(S, page, '#post-reel', true);
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({}, {}));
  await expectHidden(S, page, '#post-sponsored', true);
  await expectHidden(S, page, '#post-after-cutoff-1', true);

  // Profile page via in-app navigation
  await page.click('a[href="/alice/"]');
  await page.waitForTimeout(500);
  check(S, 'profile reached', page.url() === `${IG}/alice/`, page.url());
  for (const sel of ['#followers-count', '#following-count', '#profile-reels-tab', '#profile-ring', '#grid-reel']) {
    await expectHidden(S, page, sel, true);
  }
  await expectHidden(S, page, '#profile-posts-tab', false);
  await expectHidden(S, page, '#grid-post', false);

  // Inbox: notes hidden, chats visible, shared reels blocked
  await page.click('#nav-dm');
  await page.waitForTimeout(500);
  check(S, 'inbox reached', page.url() === `${IG}/direct/inbox/`, page.url());
  await expectHidden(S, page, '#notes-row', true);
  await expectHidden(S, page, '#threads', false);
  await expectHidden(S, page, '#dm-reel-link', false);
  await page.click('#dm-reel-link');
  await page.waitForTimeout(200);
  check(S, 'reel link in chat is blocked on click', page.url() === `${IG}/direct/inbox/`, page.url());
  check(S, 'reel link toast', (await toast(page)) === 'Reels are blocked', await toast(page));
  await page.click('#dm-reel-btn');
  try { await page.waitForURL(`${IG}/direct/inbox/`, { timeout: 4000 }); } catch (e) {}
  await page.waitForTimeout(700);
  check(S, 'shared reel bounced back to inbox', page.url() === `${IG}/direct/inbox/`, page.url());
  check(S, 'reel toast', (await toast(page)) === 'Reels are blocked', await toast(page));
  check(S, 'page visible after bounce', await page.evaluate(() => getComputedStyle(document.body).visibility === 'visible'), 'body hidden');
  await expectHidden(S, page, '#threads', false);

  // Blocked pages loaded directly
  await gotoSafe(page, `${IG}/reels/`);
  check(S, '/reels/ goes home', page.url() === `${IG}/?variant=following`, page.url());
  check(S, '/reels/ toast after reload', (await toast(page)) === 'Reels are blocked', await toast(page));
  const fromReels = await redirectedFrom(page);
  check(S, 'a blocked page marks where it sent you from', fromReels.attr === '/reels/' && fromReels.snap === '/reels/', JSON.stringify(fromReels));
  await gotoSafe(page, `${IG}/explore/`);
  check(S, 'wide /explore/ goes home', page.url() === `${IG}/?variant=following`, page.url());
  await gotoSafe(page, `${IG}/stories/alice/123/`);
  check(S, '/stories/ goes home', page.url() === `${IG}/?variant=following`, page.url());
  await gotoSafe(page, `${IG}/explore/search/`);
  check(S, '/explore/search/ allowed', page.url() === `${IG}/explore/search/`, page.url());
  const fromNowhere = await redirectedFrom(page);
  check(S, 'a page you chose carries no redirect mark', fromNowhere.attr === null && fromNowhere.snap === null, JSON.stringify(fromNowhere));
  await expectHidden(S, page, '#search-input', false);

  // Daily limit
  await page.evaluate(date => {
    localStorage.setItem('ind-usage-v1', JSON.stringify({ date, seconds: 31 * 60, extraMinutes: 0 }));
  }, todayKey());
  await gotoSafe(page, `${IG}/?variant=following`);
  const limitText = await text(page, '[data-ind-ui="limit"]');
  check(S, 'limit overlay shown', limitText && limitText.includes("Time's up") && limitText.includes('31 minutes'), limitText);
  const reached = (await inspect()).limit;
  check(S, 'inspect reports the limit reached', reached.state === 'reached' && reached.usedSeconds === 31 * 60 &&
    reached.allowedSeconds === 30 * 60, JSON.stringify(reached));
  await gotoSafe(page, `${IG}/direct/inbox/`);
  check(S, 'no limit overlay in messages', !(await page.$('[data-ind-ui="limit"]')), 'overlay present');
  check(S, 'inspect reports messages as exempt', (await inspect()).limit.state === 'exempt', JSON.stringify((await inspect()).limit));
  await gotoSafe(page, `${IG}/?variant=following`);
  await page.click('text=5 more minutes');
  await page.waitForTimeout(200);
  check(S, '5 more minutes hides overlay', !(await page.$('[data-ind-ui="limit"]')), 'overlay present');
  const extra = await page.evaluate(() => JSON.parse(localStorage.getItem('ind-usage-v1')).extraMinutes);
  check(S, '5 more minutes saved', extra === 5, `extra=${extra}`);
  await page.evaluate(() => {
    const u = JSON.parse(localStorage.getItem('ind-usage-v1'));
    u.seconds = 999 * 60;
    localStorage.setItem('ind-usage-v1', JSON.stringify(u));
  });
  await page.waitForTimeout(1300);
  check(S, 'overlay returns when extra time is used', !!(await page.$('[data-ind-ui="limit"]')), 'no overlay');
  // Far past the limit, as after lowering the minutes mid-day
  await page.click('text=5 more minutes');
  await page.waitForTimeout(1300);
  check(S, '5 more minutes works far past the limit', !(await page.$('[data-ind-ui="limit"]')), 'overlay came back');
  const granted = (await inspect()).limit;
  check(S, 'and grants five minutes from now', granted.state === 'counting' &&
    granted.allowedSeconds - granted.usedSeconds > 4 * 60 && granted.allowedSeconds - granted.usedSeconds <= 5 * 60,
    JSON.stringify(granted));
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ dailyLimit: false }, {}));
  check(S, 'overlay removed when limit is turned off', !(await page.$('[data-ind-ui="limit"]')), 'overlay present');
  check(S, 'inspect reports the limit off', (await inspect()).limit.state === 'off', JSON.stringify((await inspect()).limit));
  const idle = await page.evaluate(() => {
    window.__INSTA_INJECTOR.destroyFilters();
    return window.__INSTA_INJECTOR.inspect();
  });
  check(S, 'inspect is idle after destroy', idle.engine === 'idle' && idle.site === null && idle.hiddenTotal === 0 &&
    Object.keys(idle.filters).length === 0, JSON.stringify(idle));

  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

// One item at a time: off by default, a full screen per post when on.
async function suitePaged(browser, tag) {
  const S = `${tag} paged`;
  const boot = on => engineSource() + `\n;window.__INSTA_INJECTOR.initFilters(window.__INSTA_FILTERS, ${JSON.stringify(on ? { pagedFeed: true } : {})}, {});`;
  const mode = page => page.evaluate(() => ({
    attr: document.documentElement.getAttribute('data-ind-feed-mode'),
    snap: window.__INSTA_INJECTOR.inspect().feedMode,
    button: !!document.querySelector('[data-ind-ui="skip"]'),
  }));

  let { context, page } = await newPage(browser, { initScripts: [boot(false)] });
  await gotoSafe(page, `${IG}/`);
  let m = await mode(page);
  check(S, 'off unless switched on', m.attr === null && m.snap === 'normal' && !m.button, JSON.stringify(m));
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ pagedFeed: true }, {}));
  m = await mode(page);
  check(S, 'switching it on takes effect without a reload', m.attr === 'paged' && m.snap === 'paged' && m.button, JSON.stringify(m));
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ pagedFeed: false }, {}));
  m = await mode(page);
  check(S, 'switching it off puts the feed back', m.attr === null && m.snap === 'normal' && !m.button, JSON.stringify(m));
  await context.close();

  ({ context, page } = await newPage(browser, { initScripts: [boot(true)] }));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await gotoSafe(page, `${IG}/`);
  m = await mode(page);
  check(S, 'feed is marked paged', m.attr === 'paged' && m.snap === 'paged' && m.button, JSON.stringify(m));
  check(S, 'the stylesheet is added even when the engine starts before <html> exists', await page.evaluate(() => !!document.getElementById('quiet-feed-styles')), '');
  const layout = await page.evaluate(() => {
    const visible = Array.from(document.querySelectorAll('main article')).filter(a => a.getClientRects().length);
    return {
      snap: getComputedStyle(document.documentElement).scrollSnapType,
      align: getComputedStyle(visible[0]).scrollSnapAlign,
      heights: visible.map(a => Math.round(a.getBoundingClientRect().height)),
      viewport: window.innerHeight,
      ids: visible.map(a => a.id),
    };
  });
  check(S, 'the page snaps from post to post', /y mandatory/.test(layout.snap) && /start/.test(layout.align), JSON.stringify(layout));
  check(S, 'each post fills the screen', layout.heights.length > 1 && layout.heights.every(h => h >= layout.viewport), JSON.stringify(layout));
  check(S, 'hidden posts take no screen', !layout.ids.includes('post-sponsored') && !layout.ids.includes('post-reel'), layout.ids.join(','));

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('[data-ind-ui="skip"]');
  await page.waitForFunction(id => { const el = document.getElementById(id); return el && Math.abs(el.getBoundingClientRect().top) < 3; }, layout.ids[1], { timeout: 4000 }).catch(() => {});
  const skipped = await page.evaluate(ids => ({
    first: document.getElementById(ids[0]).getAttribute('data-ind-action'),
    second: document.getElementById(ids[1]).getAttribute('data-ind-action'),
    top: Math.round(document.getElementById(ids[1]).getBoundingClientRect().top),
  }), layout.ids);
  check(S, 'Skip marks the post and moves to the next one', skipped.first === 'skip' && skipped.second === null && Math.abs(skipped.top) < 3, JSON.stringify(skipped));

  await page.evaluate(id => {
    const a = document.createElement('a'); a.href = '/p/abc/'; a.id = 'paged-link'; a.textContent = 'open';
    // The engine marks the post before the page's own router sees the click.
    // Read the mark right then, and stay on the page.
    a.addEventListener('click', e => {
      window.__openedMark = a.closest('article').getAttribute('data-ind-action');
      e.preventDefault(); e.stopPropagation();
    });
    document.getElementById(id).appendChild(a);
  }, layout.ids[1]);
  await page.click('#paged-link');
  check(S, 'following a link in a post marks it opened', await page.evaluate(() => window.__openedMark) === 'open', '');

  await gotoSafe(page, `${IG}/alice/`);
  m = await mode(page);
  check(S, 'only the home feed is paged', m.attr === null && m.snap === 'normal' && !m.button, JSON.stringify(m));
  await gotoSafe(page, `${IG}/`);
  await page.evaluate(() => window.__INSTA_INJECTOR.destroyFilters());
  const after = await page.evaluate(() => ({
    attr: document.documentElement.getAttribute('data-ind-feed-mode'),
    button: !!document.querySelector('[data-ind-ui="skip"]'),
    actions: document.querySelectorAll('[data-ind-action]').length,
    snap: getComputedStyle(document.documentElement).scrollSnapType,
  }));
  check(S, 'switching the engine off removes every trace', after.attr === null && !after.button && after.actions === 0 && !/mandatory/.test(after.snap), JSON.stringify(after));
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

async function suitePhone(browser, tag) {
  const S = `${tag} phone`;
  const { context, page, errors } = await newPage(browser, { width: 390, height: 844 });
  await gotoSafe(page, `${IG}/?variant=following`);
  await expectHidden(S, page, '#nav-explore', false);
  await page.click('#nav-explore');
  try { await page.waitForURL(`${IG}/explore/search/`, { timeout: 4000 }); } catch (e) {}
  check(S, 'search button opens search, not the grid', page.url() === `${IG}/explore/search/`, page.url());
  await gotoSafe(page, `${IG}/explore/`);
  check(S, '/explore/ redirects to search', page.url() === `${IG}/explore/search/`, page.url());
  const fromExplore = await redirectedFrom(page);
  check(S, 'the search redirect marks /explore/', fromExplore.attr === '/explore/', JSON.stringify(fromExplore));
  await gotoSafe(page, `${IG}/explore/tags/cats/`);
  check(S, 'hashtag page blocked', page.url() === `${IG}/?variant=following`, page.url());
  await gotoSafe(page, `${IG}/explore/search/keyword/?q=cats`);
  check(S, 'keyword results blocked', page.url() === `${IG}/?variant=following`, page.url());
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

// Simulates Instagram undoing a redirect with a client-side redirect of its own.
function bouncingHandler(fromUrl, toPath) {
  return route => {
    if (route.request().url() === fromUrl) {
      return route.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace('${toPath}')</script>` });
    }
    return serveFixture(route);
  };
}

async function countNavigations(page) {
  let navigations = 0;
  page.on('framenavigated', f => { if (f === page.mainFrame()) navigations++; });
  return () => navigations;
}

async function suiteFollowingLoop(browser, tag) {
  const S = `${tag} following loop guard`;
  const { context, page, errors } = await newPage(browser, { handler: bouncingHandler(`${IG}/?variant=following`, '/') });
  const navigations = await countNavigations(page);
  await gotoSafe(page, `${IG}/`);
  await page.waitForTimeout(2500);
  const before = navigations();
  await page.waitForTimeout(1500);
  check(S, 'reload loop stops', navigations() === before && before < 12, `navigations=${navigations()}`);
  check(S, 'ends on a working feed', page.url() === `${IG}/` && !(await hidden(page, '#post-normal')), page.url());
  const tripped = await page.evaluate(() => window.__INSTA_INJECTOR.inspect().redirects);
  check(S, 'inspect reports the redirect tripped', tripped.following === 'tripped', JSON.stringify(tripped));
  await page.evaluate(() => { window.__sameDocument = true; });
  await page.click('a[href="/alice/"]');
  await page.waitForTimeout(300);
  await page.click('#nav-home');
  await page.waitForTimeout(800);
  check(S, 'Home navigates in-app after giving up',
    await page.evaluate(() => window.__sameDocument === true) && page.url() === `${IG}/`, page.url());
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

async function suiteSearchLoop(browser, tag) {
  const S = `${tag} search loop guard`;
  const { context, page, errors } = await newPage(browser, {
    width: 390, height: 844, handler: bouncingHandler(`${IG}/explore/search/`, '/explore/'),
  });
  const navigations = await countNavigations(page);
  await gotoSafe(page, `${IG}/explore/`);
  await page.waitForTimeout(3000);
  const before = navigations();
  await page.waitForTimeout(1500);
  check(S, 'reload loop stops', navigations() === before && before < 20, `navigations=${navigations()}`);
  check(S, 'falls back to blocking Explore', page.url() === `${IG}/?variant=following`, page.url());
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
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
  await page.evaluate(buildUpdateScript(mobile.getDefaults(), mobile.getSettingDefaults()));
  await expectHidden(S, page, '#post-sponsored', true);
  await page.evaluate(buildUpdateScript({ ...mobile.getDefaults(), ads: false }, mobile.getSettingDefaults()));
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
  check(S, 'native toast shows', (await toast(page)) === 'Hello from the app', await toast(page));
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
  check(S, 'saved choices kept, new filters get defaults', merged.reels === false && merged.dailyLimit === true, JSON.stringify(merged));
  const allOff = mobile.withDefaults(Object.fromEntries(OLD.map(k => [k, false])));
  check(S, 'everything-off user keeps new filters off', !allOff.dailyLimit && !allOff.followingFeed && !allOff.autoplay, JSON.stringify(allOff));
  const partial = mobile.withDefaults({ ads: false, suggestedPosts: false });
  check(S, 'partial update keeps other defaults', partial.reels === true && partial.ads === false, JSON.stringify(partial));
  const settings = mobile.withSettingDefaults({ dailyLimitMinutes: 'x' });
  check(S, 'bad setting falls back to default', settings.dailyLimitMinutes === 30, JSON.stringify(settings));
}

(async () => {
  unitChecks();
  for (const [tag, type] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await type.launch();
    try {
      await suiteDesktop(browser, tag);
      await suitePaged(browser, tag);
      await suitePhone(browser, tag);
      await suiteFollowingLoop(browser, tag);
      await suiteSearchLoop(browser, tag);
      await suiteMobileBridge(browser, tag);
    } catch (e) {
      check(tag, 'suite crashed', false, e.stack);
    }
    await browser.close();
  }
  report.finish('engine');
})();
