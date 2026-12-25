/**
 * Instagram filter tests in Chromium and WebKit against fixtures/mock.html:
 * what is hidden and blocked on desktop and phone layouts, the Following
 * feed, One at a Time, and the redirect loop guards.
 *
 *   npm test            (from the repo root)
 */
const path = require('path');
const { chromium, webkit } = require('playwright');
const { IG, IG_URL, FIXTURE, engineSource, serveFixture, createReporter, gotoSafe, hidden, text, toast, browsersToTest } = require('../../tests/helpers');

const { buildInjectScript, buildPassScript, buildToastScript, buildUpdateScript, buildForegroundScript } = require('../../tests/.compiled/utils/filterBridge.js');
const view = require('../../tests/.compiled/utils/settingsView.js');
const mobile = require('../../tests/.compiled/utils/filters.js');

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

async function suiteDesktop(browser, tag) {
  const S = `${tag} desktop`;
  const { context, page, errors } = await newPage(browser);

  await gotoSafe(page, `${IG}/`);
  check(S, 'home redirects to Following feed', page.url() === `${IG}/?variant=following`, page.url());
  let from = await redirectedFrom(page);
  check(S, 'Following redirect marks the page it came from', from.attr === '/' && from.snap === '/', JSON.stringify(from));

  for (const sel of ['#post-sponsored', '#post-spanish-ad', '#post-short-ad', '#post-suggested', '#post-reel', '#carousel',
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
  check(S, 'inspect counts per filter', snap.filters.ads.enabled && snap.filters.ads.hidden === 3 &&
    snap.filters.reels.hidden >= 1 && snap.hiddenTotal >= snap.filters.ads.hidden, JSON.stringify(snap.filters));
  check(S, 'inspect total matches the filters', snap.hiddenTotal ===
    Object.values(snap.filters).reduce((sum, f) => sum + f.hidden, 0), JSON.stringify(snap));
  const owner = sel => page.evaluate(q => document.querySelector(q).getAttribute('data-ind-hidden'), sel);
  check(S, 'hidden ad names its filter', (await owner('#post-sponsored')) === 'ads', await owner('#post-sponsored'));
  // The phone layout's label is the two letters "Ad". A post that only has
  // a comment saying the same, and a page of its own, is not an ad.
  check(S, 'a post labelled "Ad" with no page of its own is hidden as an ad', (await owner('#post-short-ad')) === 'ads', await owner('#post-short-ad'));
  await expectHidden(S, page, '#post-comment-ad', false);
  // Comments that say "Sponsored" and "Suggested for you" are in that post
  // too, under its buttons; a label is above them.
  check(S, 'a comment that is the very words of a label hides nothing', (await owner('#post-comment-ad')) === null, String(await owner('#post-comment-ad')));
  // A hashtag called "reel" or "p" is not a reel, and not a post's own page.
  check(S, 'a post whose caption has the hashtag #reel is not taken for a reel', (await owner('#post-before-cutoff')) === null && (await hidden(page, '#tag-reel')) === false, String(await owner('#post-before-cutoff')));
  check(S, 'an ad can\'t pass for a post by adding the hashtag #p', (await owner('#post-short-ad')) === 'ads', String(await owner('#post-short-ad')));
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
  check(S, 'hashtag toast', (await toast(page)) === 'Quiet Feed: Explore is blocked', await toast(page));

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
  // A key press the page makes up is nobody asking to play.
  const fakeKeyPaused = await page.evaluate(async () => {
    const v = document.getElementById('feed-video');
    v.tabIndex = 0;
    v.focus();
    v.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    v.play().catch(() => {});
    await new Promise(r => setTimeout(r, 150));
    v.blur();
    return v.paused;
  });
  check(S, 'a key press made up by the page starts no video', fakeKeyPaused === true, `paused=${fakeKeyPaused}`);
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
  const offKinds = await page.evaluate(() => document.querySelectorAll('#post-sponsored[data-ind-kind], #post-reel:not([data-ind-hidden])[data-ind-kind]').length);
  check(S, 'a revealed item loses its kind', offKinds === 0, String(offKinds));
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({}, {}));
  await expectHidden(S, page, '#post-sponsored', true);
  await expectHidden(S, page, '#post-after-cutoff-1', true);
  const kinds = await page.evaluate(() => {
    const kind = sel => { const el = document.querySelector(sel).closest('[data-ind-hidden]'); return el && el.getAttribute('data-ind-kind'); };
    return { ad: kind('#post-sponsored'), reel: kind('#post-reel'), suggested: kind('#post-after-cutoff-1'), badge: document.querySelectorAll('[data-ind-hidden="notificationBadges"][data-ind-kind]').length };
  });
  check(S, 'a hidden item says what kind it was', kinds.ad === 'ad' && kinds.reel === 'reel' && kinds.suggested === 'suggested_post', JSON.stringify(kinds));
  check(S, 'a hidden non-item has no kind', kinds.badge === 0, JSON.stringify(kinds));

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
  // A friend can send the very words of a heading.
  for (const sel of ['#dm-says-suggested', '#dm-says-posts', '#dm-after', '#dm-chat']) await expectHidden(S, page, sel, false);
  await expectHidden(S, page, '#threads', false);
  await expectHidden(S, page, '#dm-reel-link', false);
  await page.click('#dm-reel-link');
  await page.waitForTimeout(200);
  check(S, 'reel link in chat is blocked on click', page.url() === `${IG}/direct/inbox/`, page.url());
  check(S, 'reel link toast', (await toast(page)) === 'Quiet Feed: Reels are blocked', await toast(page));
  await page.click('#dm-reel-btn');
  try { await page.waitForURL(`${IG}/direct/inbox/`, { timeout: 4000 }); } catch (e) {}
  await page.waitForTimeout(700);
  check(S, 'shared reel bounced back to inbox', page.url() === `${IG}/direct/inbox/`, page.url());
  check(S, 'reel toast', (await toast(page)) === 'Quiet Feed: Reels are blocked', await toast(page));
  check(S, 'page visible after bounce', await page.evaluate(() => getComputedStyle(document.body).visibility === 'visible'), 'body hidden');
  await expectHidden(S, page, '#threads', false);

  // Blocked pages loaded directly
  await gotoSafe(page, `${IG}/reels/`);
  check(S, '/reels/ goes home', page.url() === `${IG}/?variant=following`, page.url());
  check(S, '/reels/ toast after reload', (await toast(page)) === 'Quiet Feed: Reels are blocked', await toast(page));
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
  const stop = await page.evaluate(() => {
    const wrap = document.querySelector('[data-ind-ui="limit"]');
    return {
      says: wrap.textContent.includes('Set by Quiet Feed') && wrap.textContent.includes('midnight'),
      inert: document.body.inert === true,
      focusInside: wrap.contains(document.activeElement),
      opaque: !/rgba\(.*,\s*0?\.\d+\)/.test(getComputedStyle(wrap).backgroundColor),
      tall: Array.from(wrap.querySelectorAll('button')).every(b => b.getBoundingClientRect().height >= 48),
    };
  });
  check(S, 'the stop screen says who set it and when it resets', stop.says, JSON.stringify(stop));
  check(S, 'the page behind the stop screen can\'t be reached, and focus is on the stop screen', stop.inert && stop.focusInside, JSON.stringify(stop));
  check(S, 'nothing shows through the stop screen, and its buttons are big enough to tap', stop.opaque && stop.tall, JSON.stringify(stop));
  const reached = (await inspect()).limit;
  check(S, 'inspect reports the limit reached', reached.state === 'reached' && reached.usedSeconds === 31 * 60 &&
    reached.allowedSeconds === 30 * 60, JSON.stringify(reached));
  await gotoSafe(page, `${IG}/direct/inbox/`);
  check(S, 'no limit overlay in messages', !(await page.$('[data-ind-ui="limit"]')), 'overlay present');
  check(S, 'inspect reports messages as exempt', (await inspect()).limit.state === 'exempt', JSON.stringify((await inspect()).limit));
  await gotoSafe(page, `${IG}/?variant=following`);
  // The page can't press the button for you.
  await page.evaluate(() => Array.prototype.forEach.call(document.querySelectorAll('[data-ind-ui="limit"] button'), b => { if (b.textContent === '5 more minutes') b.click(); }));
  await page.waitForTimeout(200);
  const faked = await page.evaluate(() => ({ overlay: !!document.querySelector('[data-ind-ui="limit"]'), extra: JSON.parse(localStorage.getItem('ind-usage-v1')).extraMinutes || 0, at: location.pathname }));
  check(S, 'a press made up by the page gets no more minutes', faked.overlay && faked.extra === 0 && faked.at === '/', JSON.stringify(faked));
  await page.click('text=5 more minutes');
  await page.waitForTimeout(200);
  check(S, '5 more minutes hides overlay', !(await page.$('[data-ind-ui="limit"]')), 'overlay present');
  check(S, 'the page can be used again once the stop screen is gone', (await page.evaluate(() => document.body.inert)) === false, 'still inert');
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

// Found by an adversarial review, each first reproduced against the old code.
async function suiteReview(browser, tag) {
  const S = `${tag} review`;
  const boot = map => engineSource() + `\n;window.__INSTA_INJECTOR.initFilters(window.__INSTA_FILTERS, ${JSON.stringify(map)}, {});`;

  // One at a Time with a wrapper that hides only sideways overflow.
  let { context, page, errors } = await newPage(browser, { initScripts: [boot({ pagedFeed: true })] });
  await gotoSafe(page, `${IG}/`);
  await page.addStyleTag({ content: '.layout { overflow-x: hidden; }' });
  await page.evaluate(() => { window.__INSTA_INJECTOR.updateFilters({ pagedFeed: false }, {}); window.__INSTA_INJECTOR.updateFilters({ pagedFeed: true }, {}); });
  await page.waitForTimeout(300);
  await page.click('[data-ind-ui="skip"]');
  await page.waitForTimeout(1200);
  const sideways = await page.evaluate(() => ({ y: Math.round(window.scrollY), mark: document.querySelector('.layout').getAttribute('data-ind-unclip') }));
  check(S, 'Skip moves when a wrapper hides only sideways overflow', sideways.y > 400 && sideways.mark === 'xY', JSON.stringify(sideways));

  // Skip with no post on screen marks nothing.
  await page.evaluate(() => {
    document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action'));
    const pad = document.createElement('div'); pad.id = 'tall-top'; pad.style.height = '1500px';
    document.getElementById('feed').before(pad);
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(500);
  await page.click('[data-ind-ui="skip"]');
  await page.waitForTimeout(1200);
  const unseen = await page.evaluate(() => ({ marked: document.querySelectorAll('[data-ind-action]').length, y: Math.round(window.scrollY) }));
  check(S, 'Skip with no post on screen goes to the first post and marks nothing', unseen.marked === 0 && unseen.y > 400, JSON.stringify(unseen));

  // Switching the mode off takes its marks with it.
  await page.click('[data-ind-ui="skip"]');
  await page.waitForTimeout(600);
  const before = await page.evaluate(() => document.querySelectorAll('[data-ind-action]').length);
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ pagedFeed: false }, {}));
  const after = await page.evaluate(() => ({ marks: document.querySelectorAll('[data-ind-action]').length, unclip: document.querySelectorAll('[data-ind-unclip]').length }));
  check(S, 'switching One at a Time off removes what it marked', before > 0 && after.marks === 0 && after.unclip === 0, JSON.stringify({ before, after }));

  // Skip and Save follow a window that changes size.
  await page.evaluate(() => { document.getElementById('tall-top').remove(); window.__INSTA_INJECTOR.updateFilters({ pagedFeed: true }, {}); window.scrollTo(0, 0); });
  await page.waitForTimeout(400);
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.waitForTimeout(300);
  const resized = await page.evaluate(() => Math.round(document.querySelector('[data-ind-ui="skip"]').getBoundingClientRect().bottom));
  check(S, 'Skip stays on screen when the window gets shorter', resized <= 500, String(resized));
  const size = await page.evaluate(() => { const r = document.querySelector('[data-ind-ui="skip"]').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), border: getComputedStyle(document.querySelector('[data-ind-ui="skip"]')).borderTopWidth }; });
  check(S, 'Skip is big enough to tap and has an edge', size.h >= 48 && size.w >= 72 && size.border === '1px', JSON.stringify(size));
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();

  // An element the site reuses is judged again.
  ({ context, page, errors } = await newPage(browser));
  await gotoSafe(page, `${IG}/`);
  await expectHidden(S, page, '#post-sponsored', true);
  await page.evaluate(() => { document.getElementById('post-sponsored').innerHTML = '<header><span>friend</span></header><p>an ordinary post</p>'; });
  await page.waitForTimeout(400);
  await expectHidden(S, page, '#post-sponsored', false);
  await page.evaluate(() => { document.getElementById('post-sponsored').innerHTML = '<header><span>brand</span><span>Sponsored</span></header><p>buy</p>'; });
  await page.waitForTimeout(400);
  await expectHidden(S, page, '#post-sponsored', true);

  // The "Suggested posts" heading is reused for something else: what came
  // after it is shown again. Put back, it hides them again.
  const heading = words => page.evaluate(w => { document.querySelector('#cutoff-heading span').firstChild.nodeValue = w; }, words);
  await expectHidden(S, page, '#post-after-cutoff-1', true);
  await heading('Posts from friends');
  await page.waitForTimeout(400);
  await expectHidden(S, page, '#cutoff-heading', false);
  await expectHidden(S, page, '#post-after-cutoff-1', false);
  await expectHidden(S, page, '#post-sponsored', true);
  await heading('Suggested posts');
  await page.waitForTimeout(400);
  await expectHidden(S, page, '#post-after-cutoff-1', true);
  // A heading the site took off the page changes nothing.
  await page.evaluate(() => document.getElementById('cutoff-heading').remove());
  await page.waitForTimeout(400);
  await expectHidden(S, page, '#post-after-cutoff-1', true);

  // Showing an element again keeps what the site itself had set on it.
  await page.evaluate(() => {
    const a = document.createElement('a'); a.href = '/shop/'; a.id = 'site-hidden-shop'; a.textContent = 'Shop'; a.style.display = 'none';
    document.getElementById('feed').appendChild(a);
  });
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ shopping: false }, {}));
  const kept = await page.evaluate(() => document.getElementById('site-hidden-shop').style.display);
  check(S, 'switching a filter off leaves what the site itself had hidden', kept === 'none', kept);

  // Scrolling with the keyboard is not a request to play.
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({}, {}));
  await page.keyboard.press('ArrowDown');
  const keyPaused = await page.evaluate(async () => {
    const v = document.getElementById('feed-video');
    v.play().catch(() => {});
    await new Promise(r => setTimeout(r, 100));
    return v.paused;
  });
  check(S, 'an arrow key does not let videos autoplay', keyPaused === true, `paused=${keyPaused}`);

  // Messages are left alone.
  await page.evaluate(() => window.__app.go('/direct/inbox/'));
  await page.evaluate(() => {
    const box = document.createElement('div'); box.id = 'chat';
    box.innerHTML = '<div id="msg-app"><span>Get the app</span></div><div id="msg-threads"><span>Join Threads with me</span></div><a id="msg-link" href="https://l.instagram.com/?u=https%3A%2F%2Fwww.threads.net%2F%40friend">a link</a>';
    document.getElementById('main').appendChild(box);
  });
  await page.waitForTimeout(400);
  for (const sel of ['#msg-app', '#msg-threads', '#msg-link']) await expectHidden(S, page, sel, false);
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();

  // help.instagram.com is another site.
  ({ context, page, errors } = await newPage(browser));
  await context.route(/^https:\/\/help\.instagram\.com\//, serveFixture);
  await gotoSafe(page, 'https://help.instagram.com/');
  await page.waitForTimeout(400);
  const help = await page.evaluate(() => ({ url: location.href, hidden: document.querySelectorAll('[data-ind-hidden]').length, engine: window.__INSTA_INJECTOR.inspect().engine }));
  check(S, 'the engine leaves help.instagram.com alone', help.url === 'https://help.instagram.com/' && help.hidden === 0 && help.engine !== 'running', JSON.stringify(help));
  await context.close();

  // Stopped before the page had a body, the engine stays stopped.
  ({ context, page, errors } = await newPage(browser, { initScripts: [engineSource() + `\n;window.__INSTA_INJECTOR.initFilters(window.__INSTA_FILTERS, {}, {}); window.__INSTA_INJECTOR.destroyFilters();`] }));
  await gotoSafe(page, `${IG}/`);
  await page.waitForTimeout(400);
  const stopped = await page.evaluate(() => ({ hidden: document.querySelectorAll('[data-ind-hidden]').length, engine: window.__INSTA_INJECTOR.inspect().engine }));
  check(S, 'an engine stopped before the page loaded does nothing afterwards', stopped.hidden === 0 && stopped.engine !== 'running', JSON.stringify(stopped));
  await context.close();

  // The site can write what it likes in its own storage, where the engine
  // keeps its loop guards. Nonsense there must not stop the engine.
  const junk = `try { sessionStorage.setItem('ind-bounces', '{"length":9}'); sessionStorage.setItem('ind-redirect-log-following', '7'); sessionStorage.setItem('ind-redirect-log-search', '"soon"'); } catch (e) {}`;
  ({ context, page, errors } = await newPage(browser, { initScripts: [junk, EXT_BOOT] }));
  await gotoSafe(page, `${IG}/`);
  await page.waitForTimeout(400);
  const afterJunk = await page.evaluate(() => ({ url: location.pathname + location.search, engine: window.__INSTA_INJECTOR.inspect().engine, ad: document.getElementById('post-sponsored').getAttribute('data-ind-hidden') }));
  check(S, 'nonsense in the redirect log doesn\'t stop the engine', afterJunk.engine === 'running' && afterJunk.ad === 'ads' && afterJunk.url === '/?variant=following' && errors.length === 0, JSON.stringify({ afterJunk, errors }));
  await gotoSafe(page, `${IG}/reels/`);
  await page.waitForTimeout(600);
  const bounced = await page.evaluate(() => ({ url: location.pathname, engine: window.__INSTA_INJECTOR.inspect().engine }));
  check(S, 'nor does nonsense in the count of bounces', bounced.engine === 'running' && bounced.url !== '/reels/' && errors.length === 0, JSON.stringify({ bounced, errors }));
  await context.close();

  // The app keeps today's count in the site's storage. A count that is no
  // sane number is put right, not believed.
  const count = `try { localStorage.setItem('ind-usage-v1', '{"date":"${todayKey()}","seconds":-99999,"extraMinutes":1e99}'); } catch (e) {}`;
  ({ context, page, errors } = await newPage(browser, { initScripts: [count, EXT_BOOT] }));
  await gotoSafe(page, `${IG}/`);
  await page.waitForTimeout(400);
  const limit = (await page.evaluate(() => window.__INSTA_INJECTOR.inspect())).limit;
  check(S, 'a count below nothing, or extra minutes without end, is not believed', limit.usedSeconds >= 0 && limit.usedSeconds < 10 && limit.allowedSeconds <= (30 + 24 * 60) * 60, JSON.stringify(limit));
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

  // What sits above the first post (stories) must stay reachable: the top of
  // the page is a place scrolling can rest.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  const top = await page.evaluate(() => ({
    y: Math.round(window.scrollY),
    stories: Math.round(document.getElementById('stories').getBoundingClientRect().top),
    firstPost: Math.round(document.querySelector('main article').getBoundingClientRect().top),
    marker: !!document.querySelector('[data-ind-ui="feed-top"]'),
  }));
  check(S, 'the top of the feed, above the first post, can be rested on', top.y === 0 && top.stories >= 0 && top.marker, JSON.stringify(top));

  const placed = await page.evaluate(() => {
    const first = Array.from(document.querySelectorAll('main article')).find(a => a.getClientRects().length);
    const skip = document.querySelector('[data-ind-ui="skip"]').getBoundingClientRect();
    const last = Array.from(first.children).filter(c => c.getClientRects().length).pop().getBoundingClientRect();
    return { skipTop: Math.round(skip.top), contentBottom: Math.round(last.bottom), viewport: window.innerHeight, skipRight: Math.round(skip.right), postRight: Math.round(first.getBoundingClientRect().right) };
  });
  check(S, 'Skip sits just under the post, not in the corner of the screen', placed.skipTop >= placed.contentBottom && placed.skipTop - placed.contentBottom < 20 && placed.postRight - placed.skipRight === 16, JSON.stringify(placed));

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  const back = () => page.evaluate(() => {
    const b = document.querySelector('[data-ind-ui="back"]');
    return { shown: !!b && b.getClientRects().length > 0, text: b && b.textContent, to: window.__INSTA_INJECTOR.inspect().backTo, y: Math.round(window.scrollY) };
  });
  let b = await back();
  check(S, 'no Back button at the top of the feed, where there is nothing to go back to', !b.shown && b.to === 'none', JSON.stringify(b));
  await page.click('[data-ind-ui="skip"]');
  await page.waitForFunction(id => { const el = document.getElementById(id); return el && Math.abs(el.getBoundingClientRect().top) < 3; }, layout.ids[1], { timeout: 4000 }).catch(() => {});
  const skipped = await page.evaluate(ids => ({
    first: document.getElementById(ids[0]).getAttribute('data-ind-action'),
    second: document.getElementById(ids[1]).getAttribute('data-ind-action'),
    top: Math.round(document.getElementById(ids[1]).getBoundingClientRect().top),
  }), layout.ids);
  check(S, 'Skip marks the post and moves to the next one', skipped.first === 'skip' && skipped.second === null && Math.abs(skipped.top) < 3, JSON.stringify(skipped));

  // Back: to the post before, taking its skip back; then to the top of the
  // page; then nowhere, and the button goes.
  await page.waitForTimeout(300);
  b = await back();
  const row = await page.evaluate(() => ['back', 'save', 'skip'].map(n => { const r = document.querySelector('[data-ind-ui="' + n + '"]').getBoundingClientRect(); return { n, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top) }; }));
  check(S, 'after a Skip, Back is offered', b.shown && b.text === 'Back' && b.to === 'post', JSON.stringify(b));
  check(S, 'Back, Save and Skip sit in one row without touching', row[0].right < row[1].left && row[1].right < row[2].left && row[0].top === row[2].top && row[0].left >= 0, JSON.stringify(row));
  await page.click('[data-ind-ui="back"]');
  await page.waitForFunction(id => Math.abs(document.getElementById(id).getBoundingClientRect().top) < 3, layout.ids[0], { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(300);
  const wentBack = await page.evaluate(ids => ({
    first: document.getElementById(ids[0]).getAttribute('data-ind-action'),
    top: Math.round(document.getElementById(ids[0]).getBoundingClientRect().top),
  }), layout.ids);
  check(S, 'Back returns to the post before and takes its skip back', wentBack.first === null && Math.abs(wentBack.top) < 3, JSON.stringify(wentBack));
  b = await back();
  check(S, 'on the first post, Back leads to what is above the feed', b.shown && b.to === 'top' && b.y > 4, JSON.stringify(b));
  await page.click('[data-ind-ui="back"]');
  await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(300);
  b = await back();
  check(S, 'at the top of the page Back goes away', !b.shown && b.to === 'none' && b.y === 0, JSON.stringify(b));

  // Save: back on the first post, which has the site's bookmark.
  await page.evaluate(() => { document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action')); window.scrollTo(0, 0); });
  await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
  check(S, 'a Save button sits beside Skip', await page.evaluate(() => { const b = document.querySelector('[data-ind-ui="save"]'); return !!b && b.textContent === 'Save'; }), '');
  await page.click('[data-ind-ui="save"]');
  await page.waitForFunction(id => Math.abs(document.getElementById(id).getBoundingClientRect().top) < 3, layout.ids[1], { timeout: 4000 }).catch(() => {});
  let saved = await page.evaluate(ids => ({
    mark: document.getElementById(ids[0]).getAttribute('data-ind-action'),
    presses: window.__saves || 0,
    label: document.querySelector('#save-normal svg').getAttribute('aria-label'),
    top: Math.round(document.getElementById(ids[1]).getBoundingClientRect().top),
  }), layout.ids);
  check(S, 'Save presses the site\'s own bookmark once, marks the post and moves on', saved.mark === 'save' && saved.presses === 1 && saved.label === 'Remove' && Math.abs(saved.top) < 3, JSON.stringify(saved));
  // The second post is already saved: Save must not press its bookmark, which would unsave it.
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(600);
  saved = await page.evaluate(ids => ({ mark: document.getElementById(ids[1]).getAttribute('data-ind-action'), unsaves: window.__unsaves || 0 }), layout.ids);
  check(S, 'a post that is already saved stays saved', saved.mark === 'save' && saved.unsaves === 0, JSON.stringify(saved));
  // The third post has no bookmark at all.
  await page.waitForFunction(id => Math.abs(document.getElementById(id).getBoundingClientRect().top) < 3, layout.ids[2], { timeout: 4000 }).catch(() => {});
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(400);
  const none = await page.evaluate(ids => ({ mark: document.getElementById(ids[2]).getAttribute('data-ind-action'), top: Math.round(document.getElementById(ids[2]).getBoundingClientRect().top) }), layout.ids);
  check(S, 'a post with no bookmark is not marked saved, and you stay on it', none.mark === null && Math.abs(none.top) < 3 && /Save/.test(await toast(page) || ''), JSON.stringify(none) + ' ' + await toast(page));

  // A host that keeps saves itself (the extension, for Rot Report) is
  // offered the post first; the site's bookmark is pressed only if it says no.
  const plainSave = await page.evaluate(() => { const s = window.__INSTA_INJECTOR.inspect(); return { to: s.saveTo, last: s.lastSave }; });
  check(S, 'saves go to the site when no host keeps them', plainSave.to === 'site' && plainSave.last.host === 'none' && plainSave.last.site === 'no-control', JSON.stringify(plainSave));
  const fresh = (id) => page.evaluate(id => {
    document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action'));
    document.querySelector('#save-normal svg').setAttribute('aria-label', 'Save');
    window.__saves = 0;
    window.__offered = [];
    document.getElementById(id).scrollIntoView({ block: 'start' });
  }, id);
  await page.evaluate(() => {
    window.__answer = () => Promise.resolve(true);
    window.__INSTA_INJECTOR.setSaver(post => { window.__offered.push(post); return window.__answer(); });
  });
  await fresh(layout.ids[0]);
  await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(700);
  const state = (i) => page.evaluate(([ids, i]) => ({
    mark: document.getElementById(ids[i]).getAttribute('data-ind-action'),
    offered: window.__offered,
    presses: window.__saves || 0,
    to: window.__INSTA_INJECTOR.inspect().saveTo,
    last: window.__INSTA_INJECTOR.inspect().lastSave,
    nextTop: ids[i + 1] ? Math.round(document.getElementById(ids[i + 1]).getBoundingClientRect().top) : null,
    written: document.querySelectorAll('[data-ind-item-url], [data-rotreport]').length,
  }), [layout.ids, i]);
  const kept = await state(0);
  check(S, 'a host that keeps saves is given the post\'s address and id, and the bookmark is left alone',
    kept.mark === 'save' && kept.offered.length === 1 && kept.offered[0].url === IG + '/p/abc/' && kept.offered[0].id === 'abc' && kept.presses === 0 && kept.to === 'host' && Math.abs(kept.nextTop) < 3 && /Rot Report/.test(await toast(page) || ''), JSON.stringify(kept));
  check(S, 'the post\'s address is not written on the page', kept.written === 0, String(kept.written));
  // The host says no: the site's bookmark is pressed, so the save isn't lost.
  await page.evaluate(() => { window.__answer = () => Promise.resolve(false); });
  await fresh(layout.ids[0]);
  await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(700);
  const refused = await state(0);
  check(S, 'when the host does not keep the post, Save presses the site\'s bookmark', refused.mark === 'save' && refused.offered.length === 1 && refused.presses === 1 && Math.abs(refused.nextTop) < 3, JSON.stringify(refused));
  check(S, 'the last save is reported: what the host said and what was done on the site',
    kept.last && kept.last.host === 'kept' && kept.last.site === 'not-tried' && refused.last && refused.last.host === 'absent' && refused.last.site === 'pressed' && !/on the site|Rot Report/.test(await toast(page) || ''),
    JSON.stringify([kept.last, refused.last]) + ' ' + await toast(page));
  // The host is keeping saves but couldn't take this one: the save goes to
  // the site, and you are told it did.
  await page.evaluate(() => { window.__answer = () => Promise.resolve('declined'); });
  await fresh(layout.ids[0]);
  await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(700);
  const declined = await state(0);
  check(S, 'when the host declines a post, Save presses the bookmark and says where the save went',
    declined.mark === 'save' && declined.presses === 1 && declined.last.host === 'declined' && declined.last.site === 'pressed' && /Saved on the site$/.test(await toast(page) || ''),
    JSON.stringify(declined) + ' ' + await toast(page));
  // Declined, on a post with no bookmark: nothing was saved anywhere.
  await page.evaluate(ids => {
    const a = document.createElement('a'); a.href = '/p/bare/'; a.id = 'bare-link'; a.textContent = 'link';
    document.getElementById(ids[2]).appendChild(a);
  }, layout.ids);
  await fresh(layout.ids[2]);
  await page.waitForTimeout(400);
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(500);
  const lost = await state(2);
  check(S, 'when the host declines a post that has no bookmark, you are told it was not saved',
    lost.mark === null && lost.last.host === 'declined' && lost.last.site === 'no-control' && /Couldn't save this post to Rot Report/.test(await toast(page) || ''),
    JSON.stringify(lost) + ' ' + await toast(page));
  await page.evaluate(() => { const a = document.getElementById('bare-link'); if (a) a.remove(); });
  // The host fails outright.
  await page.evaluate(() => { window.__answer = () => { throw new Error('gone'); }; });
  await fresh(layout.ids[0]);
  await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(700);
  const failed = await state(0);
  check(S, 'when the host fails, Save presses the site\'s bookmark', failed.mark === 'save' && failed.presses === 1 && failed.last.host === 'failed', JSON.stringify(failed));
  // The host never answers: a second press does nothing, and after three
  // seconds the site's bookmark is pressed once.
  await page.evaluate(() => { window.__answer = () => new Promise(() => {}); });
  await fresh(layout.ids[0]);
  await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(300);
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(300);
  const waiting = await state(0);
  check(S, 'while the host is asked, the post stays put and is offered once', waiting.mark === null && waiting.offered.length === 1 && waiting.presses === 0 && waiting.last.host === 'asked', JSON.stringify(waiting));
  await page.waitForTimeout(3200);
  const late = await state(0);
  check(S, 'a host that doesn\'t answer in three seconds counts as no', late.mark === 'save' && late.offered.length === 1 && late.presses === 1 && Math.abs(late.nextTop) < 3 && late.last.host === 'timeout', JSON.stringify(late));
  // The third post has no link. It is still offered, with no address or
  // id, so a host that is keeping saves can say it didn't take it.
  await page.evaluate(() => { window.__answer = () => Promise.resolve('declined'); });
  await fresh(layout.ids[2]);
  await page.waitForTimeout(400);
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(500);
  const bare = await state(2);
  check(S, 'a post with no address is offered without one, and a host that declines it is named in the message',
    bare.offered.length === 1 && bare.offered[0].id === null && bare.offered[0].url === null && bare.mark === null && bare.last.host === 'no-address' && bare.last.site === 'no-control'
    && /Couldn't save this post to Rot Report/.test(await toast(page) || ''), JSON.stringify(bare) + ' ' + await toast(page));
  // The message sits above the Skip and Save buttons, not over them.
  const stack = await page.evaluate(() => {
    const t = document.querySelector('[data-ind-ui="toast"]').getBoundingClientRect();
    const b = document.querySelector('[data-ind-ui="save"]').getBoundingClientRect();
    return { toastBottom: Math.round(t.bottom), buttonTop: Math.round(b.top) };
  });
  check(S, 'the message does not cover the Save button', stack.toastBottom <= stack.buttonTop, JSON.stringify(stack));
  await page.evaluate(() => window.__INSTA_INJECTOR.setSaver(null));
  check(S, 'without a host, saves go to the site again', (await page.evaluate(() => window.__INSTA_INJECTOR.inspect().saveTo)) === 'site', '');

  // The last post: Skip has nowhere to go. It waits a moment for the site
  // to load more, then says so instead of looking ignored.
  const lastId = await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll('main article')).filter(el => el.getClientRects().length);
    const last = items[items.length - 1];
    if (!last.id) last.id = 'last-post';
    last.scrollIntoView({ block: 'start' });
    return last.id;
  });
  await page.waitForTimeout(400);
  const endBefore = await page.evaluate(() => window.__INSTA_INJECTOR.inspect().feedEnd);
  await page.click('[data-ind-ui="skip"]');
  await page.waitForTimeout(300);
  const endDuring = await page.evaluate(() => window.__INSTA_INJECTOR.inspect().feedEnd);
  await page.waitForTimeout(2000);
  const ended = await page.evaluate(id => ({ end: window.__INSTA_INJECTOR.inspect().feedEnd, mark: document.getElementById(id).getAttribute('data-ind-action') }), lastId);
  check(S, 'Skip on the last post says there are no more posts', endBefore === 'open' && endDuring === 'checking' && ended.end === 'reached' && ended.mark === 'skip' && /No more posts for now/.test(await toast(page) || ''),
    JSON.stringify({ endBefore, endDuring, ended }) + ' ' + await toast(page));
  // More arrives while it waits: it goes on to the new post without a word.
  await page.evaluate(id => { document.getElementById(id).scrollIntoView({ block: 'start' }); }, lastId);
  await page.waitForTimeout(400);
  await page.click('[data-ind-ui="skip"]');
  await page.evaluate(id => {
    const wrap = document.createElement('div');
    wrap.id = 'late-wrap';
    wrap.innerHTML = '<article id="late-post"><p>Loaded late</p></article>';
    document.getElementById(id).parentElement.after(wrap);
  }, lastId);
  await page.waitForFunction(() => { const el = document.getElementById('late-post'); return el && Math.abs(el.getBoundingClientRect().top) < 3; }, null, { timeout: 5000 }).catch(() => {});
  const went = await page.evaluate(() => ({ end: window.__INSTA_INJECTOR.inspect().feedEnd, top: Math.round(document.getElementById('late-post').getBoundingClientRect().top) }));
  check(S, 'when the site loads more in time, Skip goes on to it', went.end === 'open' && Math.abs(went.top) < 3, JSON.stringify(went));
  await page.evaluate(() => { const w = document.getElementById('late-wrap'); if (w) w.remove(); });

  // A post taller than the screen. Wherever you are in it, Skip and Save
  // stay off the post's own bookmark; at its end they rest below the post.
  const tallRun = await page.evaluate(async () => {
    const post = document.getElementById('post-normal');
    const video = document.getElementById('feed-video');
    video.style.display = 'block';
    video.style.height = Math.round(innerHeight * 1.3) + 'px';
    post.scrollIntoView({ block: 'start' });
    const wait = ms => new Promise(r => setTimeout(r, ms));
    await wait(300);
    const own = () => document.getElementById('save-normal').getBoundingClientRect();
    const buttons = () => ['skip', 'save'].map(n => document.querySelector('[data-ind-ui="' + n + '"]').getBoundingClientRect());
    const hits = [];
    let steps = 0;
    const end = () => Math.round(post.getBoundingClientRect().bottom - innerHeight);
    while (end() > 0 && steps < 80) {
      window.scrollBy(0, Math.min(40, end()));
      await wait(70);
      steps++;
      const o = own();
      if (o.bottom < 0 || o.top > innerHeight) continue;
      for (const b of buttons()) {
        if (b.left < o.right && b.right > o.left && b.top < o.bottom && b.bottom > o.top) hits.push({ step: steps, ownTop: Math.round(o.top), buttonTop: Math.round(b.top) });
      }
    }
    await wait(200);
    const o = own();
    const [skip] = buttons();
    const out = { steps, hits, atEnd: { ownBottom: Math.round(o.bottom), skipTop: Math.round(skip.top), skipBottom: Math.round(skip.bottom), screen: innerHeight, postBottom: Math.round(post.getBoundingClientRect().bottom) } };
    video.style.display = '';
    video.style.height = '';
    return out;
  });
  check(S, 'on a post taller than the screen, Skip and Save never cover the post\'s own bookmark', tallRun.steps > 5 && tallRun.hits.length === 0, JSON.stringify(tallRun).slice(0, 600));
  check(S, 'at the end of a tall post, Skip and Save rest below it, clear of the bottom of the screen',
    tallRun.atEnd.skipTop >= tallRun.atEnd.ownBottom && tallRun.atEnd.skipBottom <= tallRun.atEnd.screen - 88 + 1, JSON.stringify(tallRun.atEnd));
  await page.evaluate(ids => { document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action')); document.getElementById(ids[1]).scrollIntoView({ block: 'start' }); }, layout.ids);
  await page.waitForTimeout(300);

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
    button: !!document.querySelector('[data-ind-ui="skip"]') || !!document.querySelector('[data-ind-ui="feed-top"]'),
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

// A link someone sent, opened by the app: that one page is let through.
async function suiteLink(browser, tag) {
  const S = `${tag} link`;
  const on = { ...mobile.getDefaults(), dailyLimit: true };
  const opened = pass => newPage(browser, { width: 390, height: 844, initScripts: [buildInjectScript(on, mobile.getSettingDefaults(), pass)] });
  const snap = page => page.evaluate(() => { const s = window.__INSTA_INJECTOR.inspect(); return { page: s.page, pass: s.pass, limit: s.limit.state, path: s.path }; });
  const home = `${IG}/?variant=following`;

  // Without a link, a reel's page is blocked, as ever.
  let { context, page, errors } = await opened(null);
  await gotoSafe(page, `${IG}/reel/lnk1/`);
  check(S, 'a reel nobody sent is blocked', page.url() === home && (await snap(page)).pass === 'none', page.url());
  await context.close();

  ({ context, page, errors } = await opened('/reel/lnk1/'));
  await gotoSafe(page, `${IG}/reel/lnk1/`);
  let now = await snap(page);
  check(S, 'the reel a link opened is shown', page.url() === `${IG}/reel/lnk1/` && now.page === 'allowed' && now.pass === 'here', JSON.stringify([page.url(), now]));
  check(S, 'and nothing covers it', await page.evaluate(() => getComputedStyle(document.body).visibility === 'visible'), 'body hidden');
  await expectHidden(S, page, '#blocked-content', false);
  // The reel's own page links to itself; that is not a reel to hide.
  await expectHidden(S, page, '#reel-article', false);
  await page.evaluate(() => window.__app.go('/reels/lnk1/'));
  await page.waitForTimeout(600);
  now = await snap(page);
  check(S, 'the same reel under its other address is still shown', page.url() === `${IG}/reels/lnk1/` && now.page === 'allowed' && now.pass === 'here', JSON.stringify([page.url(), now]));
  await page.click('#reel-next');
  await page.waitForTimeout(300);
  check(S, 'a link to the next reel is refused', page.url() === `${IG}/reels/lnk1/` && (await toast(page)) === 'Quiet Feed: Reels are blocked', `${page.url()} ${await toast(page)}`);
  // Swiping moves to the next reel without a link being pressed.
  await page.evaluate(() => window.__app.go('/reels/next1/'));
  try { await page.waitForURL(`${IG}/reels/lnk1/`, { timeout: 4000 }); } catch (e) {}
  await page.waitForTimeout(700);
  now = await snap(page);
  check(S, 'moving on to the next reel comes back to the one you were sent', page.url() === `${IG}/reels/lnk1/` && now.page === 'allowed', JSON.stringify([page.url(), now]));
  check(S, 'and says why', (await toast(page)) === 'Quiet Feed: Reels are blocked', await toast(page));
  await page.evaluate(() => window.__app.go('/alice/'));
  await page.waitForTimeout(600);
  now = await snap(page);
  check(S, 'away from it, the pass is elsewhere and reels are hidden as usual', now.pass === 'elsewhere' && (await hidden(page, '#grid-reel')) === true, JSON.stringify(now));
  await gotoSafe(page, `${IG}/reels/`);
  check(S, 'the Reels section stays blocked', page.url() === home, page.url());
  // The app's own check of full page loads agrees with the engine.
  const enabled = mobile.getDefaults();
  check(S, 'the app lets the same reel load under either address',
    mobile.blockedMessageFor(`${IG}/reels/lnk1/`, enabled, '/reel/lnk1/') === null && mobile.blockedMessageFor(`${IG}/reel/lnk1/`, enabled, '/reel/lnk1/') === null, '');
  check(S, 'and still refuses another reel, the Reels section, and a reel with no link',
    mobile.blockedMessageFor(`${IG}/reels/next1/`, enabled, '/reel/lnk1/') === 'Reels are blocked' &&
    mobile.blockedMessageFor(`${IG}/reels/`, enabled, '/reel/lnk1/') === 'Reels are blocked' &&
    mobile.blockedMessageFor(`${IG}/reel/lnk1/`, enabled, null) === 'Reels are blocked' &&
    mobile.blockedMessageFor(`${IG}/reels/audio/123/`, enabled, '/reels/audio/123/') === 'Reels are blocked', '');
  // Going home ends it: the page is judged again without the pass.
  await gotoSafe(page, `${IG}/reel/lnk1/`);
  await page.evaluate(buildPassScript(null));
  try { await page.waitForURL(url => !/\/reel\/lnk1\//.test(String(url)), { timeout: 4000 }); } catch (e) {}
  await page.waitForTimeout(700);
  check(S, 'with the pass taken back, the reel is blocked again', !/\/reel\/lnk1\//.test(page.url()), page.url());
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();

  // A link to a blocked section is not a post, and stays blocked.
  ({ context, page, errors } = await opened('/explore/tags/cats/'));
  await gotoSafe(page, `${IG}/explore/tags/cats/`);
  check(S, 'a link to a hashtag page is still blocked', page.url() === home, page.url());
  await context.close();
  ({ context, page, errors } = await opened('/stories/alice/123/'));
  await gotoSafe(page, `${IG}/stories/alice/123/`);
  check(S, 'a link to a story is still blocked', page.url() === home, page.url());
  await context.close();

  // The daily limit, used up: the page a link opened still shows.
  ({ context, page, errors } = await opened('/p/p1/'));
  await gotoSafe(page, home);
  await page.evaluate(date => {
    localStorage.setItem('ind-usage-v1', JSON.stringify({ date, seconds: 31 * 60, extraMinutes: 0 }));
  }, todayKey());
  await gotoSafe(page, `${IG}/p/p1/`);
  now = await snap(page);
  check(S, 'past the limit, the post a link opened shows', !(await page.$('[data-ind-ui="limit"]')) && now.limit === 'passed' && now.pass === 'here', JSON.stringify(now));
  await expectHidden(S, page, '#other-page', false);
  await page.waitForTimeout(2300);
  const counted = await page.evaluate(() => window.__INSTA_INJECTOR.inspect().limit.usedSeconds);
  check(S, 'and its time still counts', counted > 31 * 60, `used=${counted}`);
  await page.evaluate(() => window.__app.go('/alice/'));
  await page.waitForTimeout(1300);
  now = await snap(page);
  check(S, 'going on from it meets the limit', !!(await page.$('[data-ind-ui="limit"]')) && now.limit === 'reached', JSON.stringify(now));
  await page.evaluate(() => window.__app.go('/p/p1/'));
  await page.waitForTimeout(1300);
  check(S, 'and coming back to it lifts the stop screen', !(await page.$('[data-ind-ui="limit"]')) && (await page.evaluate(() => document.body.inert)) === false, 'overlay present');
  const card = view.statusCard('instagram', true, view.readState(JSON.stringify({ qf: 1, kind: 'state', state: await page.evaluate(() => window.__INSTA_INJECTOR.inspect()) }), 'instagram'));
  check(S, 'Settings says the minutes are used up', card.tone === 'warn' && /used up/.test(card.sub || ''), JSON.stringify(card));
  check(S, 'no page errors with the limit', errors.length === 0, errors.join(' | '));
  await context.close();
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

// One at a Time, the parts added after Skip and Save: keys, Undo on a
// save, the message when the mode is switched on, and light or dark looks.
async function suitePagedExtras(browser, tag) {
  const S = `${tag} paged extras`;
  const boot = engineSource() + `\n;window.__INSTA_INJECTOR.initFilters(window.__INSTA_FILTERS, { pagedFeed: true }, {});`;
  const { context, page, errors } = await newPage(browser, { initScripts: [boot] });
  await gotoSafe(page, `${IG}/`);
  await page.waitForTimeout(400);
  const ids = await page.evaluate(() => Array.from(document.querySelectorAll('main article')).filter(a => a.getClientRects().length).map(a => a.id));
  const at = () => page.evaluate(list => {
    const marks = {};
    for (const id of list.slice(0, 3)) marks[id] = document.getElementById(id).getAttribute('data-ind-action');
    const top = list.find(id => Math.abs(document.getElementById(id).getBoundingClientRect().top) < 3) || null;
    const s = window.__INSTA_INJECTOR.inspect();
    return { top, marks, y: Math.round(window.scrollY), lastSave: s.lastSave, tone: s.uiTone, undo: !!document.querySelector('[data-ind-ui="toast-action"]') };
  }, ids);
  const rest = async id => {
    await page.waitForFunction(i => Math.abs(document.getElementById(i).getBoundingClientRect().top) < 3, id, { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(300);
  };
  const home = async () => {
    await page.evaluate(() => { document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action')); window.scrollTo(0, 0); });
    await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(300);
  };

  check(S, 'a page that loads with the mode already on says nothing', (await toast(page)) === null, String(await toast(page)));

  // Keys.
  await page.keyboard.press('j');
  await rest(ids[1]);
  let a = await at();
  check(S, 'J skips', a.top === ids[1] && a.marks[ids[0]] === 'skip', JSON.stringify(a));
  await page.keyboard.press('k');
  await rest(ids[0]);
  a = await at();
  check(S, 'K goes back and takes the skip back', a.top === ids[0] && a.marks[ids[0]] === null, JSON.stringify(a));
  await page.keyboard.press('ArrowRight');
  await rest(ids[1]);
  a = await at();
  check(S, 'the right arrow skips', a.top === ids[1] && a.marks[ids[0]] === 'skip', JSON.stringify(a));
  await page.keyboard.press('ArrowLeft');
  await rest(ids[0]);
  a = await at();
  check(S, 'the left arrow goes back', a.top === ids[0] && a.marks[ids[0]] === null, JSON.stringify(a));
  await page.evaluate(() => { const i = document.createElement('input'); i.id = 'typing-here'; i.style.cssText = 'position:fixed;top:4px;left:4px;z-index:99'; document.body.appendChild(i); i.focus(); });
  await page.keyboard.press('j');
  await page.keyboard.press('s');
  await page.waitForTimeout(500);
  a = await at();
  const typed = await page.evaluate(() => { const i = document.getElementById('typing-here'); const v = i.value; i.remove(); return v; });
  check(S, 'keys are left alone while you type', typed === 'js' && a.top === ids[0] && a.marks[ids[0]] === null && (await page.evaluate(() => window.__saves || 0)) === 0, JSON.stringify({ typed, a }));
  await page.keyboard.press('Control+j');
  await page.keyboard.press('Shift+J');
  await page.waitForTimeout(400);
  a = await at();
  check(S, 'a key with Ctrl or Shift held is left alone', a.top === ids[0] && a.marks[ids[0]] === null, JSON.stringify(a));
  // Presses and keys that a script on the page made up.
  await page.evaluate(() => {
    document.querySelector('[data-ind-ui="skip"]').click();
    document.querySelector('[data-ind-ui="save"]').click();
    for (const key of ['j', 's', 'ArrowRight']) document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(600);
  a = await at();
  check(S, 'a press or a key made up by the page skips and saves nothing', a.top === ids[0] && a.marks[ids[0]] === null && a.lastSave === null && (await page.evaluate(() => window.__saves || 0)) === 0, JSON.stringify(a));

  // Undo on a save that pressed the site's own bookmark.
  await home();
  await page.keyboard.press('s');
  await rest(ids[1]);
  a = await at();
  let said = await toast(page);
  let counts = await page.evaluate(() => ({ saves: window.__saves || 0, unsaves: window.__unsaves || 0 }));
  check(S, 'S saves, and the message offers Undo', a.marks[ids[0]] === 'save' && counts.saves === 1 && said === 'Quiet Feed: Saved' && a.undo && a.lastSave.undo === 'offered', JSON.stringify({ a, said, counts }));
  await page.evaluate(() => {
    document.querySelector('[data-ind-ui="toast-action"]').click();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(400);
  a = await at();
  check(S, 'the page can\'t press Undo for you', a.lastSave.undo === 'offered' && a.marks[ids[0]] === 'save' && (await page.evaluate(() => window.__unsaves || 0)) === 0, JSON.stringify(a));
  await page.click('[data-ind-ui="toast-action"]');
  await rest(ids[0]);
  a = await at();
  said = await toast(page);
  counts = await page.evaluate(() => ({ saves: window.__saves || 0, unsaves: window.__unsaves || 0, label: document.querySelector('#save-normal svg').getAttribute('aria-label') }));
  check(S, 'Undo presses the site\'s bookmark again, unmarks the post and returns to it',
    counts.saves === 1 && counts.unsaves === 1 && counts.label === 'Save' && a.marks[ids[0]] === null && a.top === ids[0] && a.lastSave.undo === 'done' && said === 'Quiet Feed: Save undone', JSON.stringify({ a, said, counts }));

  // Saved again straight after an Undo: the first offer going away must not
  // take the second one with it.
  await page.keyboard.press('s');
  await rest(ids[1]);
  a = await at();
  check(S, 'a post saved again right after an Undo can be undone again', a.undo && a.lastSave.undo === 'offered' && a.marks[ids[0]] === 'save', JSON.stringify(a));
  await page.click('[data-ind-ui="toast-action"]');
  await rest(ids[0]);
  a = await at();
  check(S, 'and that second Undo works', a.marks[ids[0]] === null && a.lastSave.undo === 'done' && (await page.evaluate(() => window.__unsaves || 0)) === 2, JSON.stringify(a));

  // Undo by key, and Undo that runs out.
  await page.keyboard.press('s');
  await rest(ids[1]);
  await page.keyboard.press('u');
  await rest(ids[0]);
  a = await at();
  check(S, 'U undoes the save while Undo is offered', a.marks[ids[0]] === null && a.top === ids[0] && a.lastSave.undo === 'done', JSON.stringify(a));
  await page.keyboard.press('s');
  await rest(ids[1]);
  await page.waitForTimeout(5400);
  a = await at();
  const before = await page.evaluate(() => window.__unsaves || 0);
  await page.keyboard.press('u');
  await page.waitForTimeout(400);
  check(S, 'Undo is offered for about five seconds, then no longer',
    a.lastSave.undo === 'expired' && (await toast(page)) === null && (await page.evaluate(() => window.__unsaves || 0)) === before && (await at()).marks[ids[0]] === 'save', JSON.stringify(a));
  await page.evaluate(() => document.querySelector('#save-normal').click());

  // A host that keeps saves: Undo only if it can take one back.
  await home();
  await page.evaluate(() => { window.__kept = []; window.__undone = []; window.__INSTA_INJECTOR.setSaver(async p => { window.__kept.push(p.id); return true; }); });
  await page.click('[data-ind-ui="save"]');
  await rest(ids[1]);
  a = await at();
  check(S, 'a host that can\'t take a save back gets no Undo', a.lastSave.host === 'kept' && a.lastSave.undo === 'not-offered' && !a.undo && (await toast(page)) === 'Quiet Feed: Saved to Rot Report', JSON.stringify(a));
  await home();
  await page.evaluate(() => window.__INSTA_INJECTOR.setSaver(async p => { window.__kept.push(p.id); return true; }, async p => { window.__undone.push(p.id); return window.__undoAnswer !== false; }));
  await page.click('[data-ind-ui="save"]');
  await rest(ids[1]);
  a = await at();
  check(S, 'a host that can gets Undo beside "Saved to Rot Report"', a.lastSave.undo === 'offered' && a.undo && (await toast(page)) === 'Quiet Feed: Saved to Rot Report', JSON.stringify(a));
  await page.click('[data-ind-ui="toast-action"]');
  await rest(ids[0]);
  a = await at();
  let host = await page.evaluate(() => ({ kept: window.__kept, undone: window.__undone, presses: window.__saves || 0 }));
  check(S, 'Undo asks the host to take back the same post, and returns to it',
    host.undone.length === 1 && host.undone[0] === host.kept[host.kept.length - 1] && !!host.undone[0] && a.marks[ids[0]] === null && a.top === ids[0] && a.lastSave.undo === 'done', JSON.stringify({ host, a }));
  await page.evaluate(() => { window.__undoAnswer = false; });
  await page.click('[data-ind-ui="save"]');
  await rest(ids[1]);
  await page.click('[data-ind-ui="toast-action"]');
  await page.waitForTimeout(500);
  a = await at();
  check(S, 'when the host can\'t undo, you are told and the post stays saved', a.marks[ids[0]] === 'save' && a.lastSave.undo === 'failed' && (await toast(page)) === 'Quiet Feed: Couldn\'t undo this save', JSON.stringify(a));
  await page.evaluate(() => window.__INSTA_INJECTOR.setSaver(null));

  // Switched on by hand: one message saying what the buttons do.
  await home();
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ pagedFeed: false }, {}));
  await page.waitForTimeout(2700);
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ pagedFeed: true }, {}));
  said = await toast(page);
  check(S, 'switching the mode on says what the buttons do', /One post at a time\. Skip moves on, Back returns, Save keeps the post\./.test(said || '') && !(await page.evaluate(() => !!document.querySelector('[data-ind-ui="toast-action"]'))), String(said));

  // Light and dark.
  const look = async colour => {
    await page.evaluate(c => { document.body.style.background = c; }, colour);
    await page.waitForTimeout(1100);
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.waitForTimeout(100);
    return page.evaluate(() => {
      const b = document.querySelector('[data-ind-ui="skip"]');
      return { tone: window.__INSTA_INJECTOR.inspect().uiTone, attr: b.getAttribute('data-ind-tone'), background: getComputedStyle(b).backgroundColor, colour: getComputedStyle(b).color };
    });
  };
  const light = await look('rgb(255, 255, 255)');
  check(S, 'on a light page the buttons are light with dark words', light.tone === 'light' && light.attr === 'light' && /255, 255, 255/.test(light.background) && /15, 20, 25/.test(light.colour), JSON.stringify(light));
  const dark = await look('rgb(0, 0, 0)');
  check(S, 'on a dark page they are dark with light words', dark.tone === 'dark' && dark.attr === 'dark' && /38, 38, 38/.test(dark.background) && /255, 255, 255/.test(dark.colour), JSON.stringify(dark));

  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

(async () => {
  for (const [tag, type] of browsersToTest({ chromium, webkit })) {
    const browser = await type.launch();
    try {
      await suiteDesktop(browser, tag);
      await suitePaged(browser, tag);
      await suitePagedExtras(browser, tag);
      await suiteReview(browser, tag);
      await suitePhone(browser, tag);
      await suiteFollowingLoop(browser, tag);
      await suiteSearchLoop(browser, tag);
      await suiteLink(browser, tag);
    } catch (e) {
      check(tag, 'suite crashed', false, e.stack);
    }
    await browser.close();
  }
  report.finish('Instagram');
})();
