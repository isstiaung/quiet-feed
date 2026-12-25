/**
 * X (Twitter) filter tests in Chromium and WebKit against fixtures/mock.html.
 */
const { chromium, webkit } = require('playwright');
const { X, X_URL, engineSource, serveXFixture, createReporter, gotoSafe, hidden, text, toast, browsersToTest } = require('../../tests/helpers');

// The daily limit is off to start; these suites switch it on to test it.
const BOOT = engineSource() + '\n;window.__INSTA_INJECTOR.initFilters(window.__INSTA_FILTERS, { dailyLimit: true, xDailyLimit: true }, {});';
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
  const kinds = await page.evaluate(() => {
    const kind = sel => { const el = document.querySelector(sel).closest('[data-ind-hidden]'); return el && el.getAttribute('data-ind-kind'); };
    return { ad: kind('#cell-ad-label'), tracked: kind('#cell-ad-tracked'), wtf: kind('#cell-wtf-user'), trend: kind('[data-testid="trend"]') };
  });
  check(S, 'a hidden item says what kind it was', kinds.ad === 'ad' && kinds.tracked === 'ad' && kinds.wtf === 'suggested_account', JSON.stringify(kinds));
  check(S, 'a hidden non-item has no kind', kinds.trend === null, JSON.stringify(kinds));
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
  check(S, 'trends toast', (await toast(page)) === 'Quiet Feed: Trends are blocked', await toast(page));

  // Daily limit uses X's own setting, label and messages page
  await page.evaluate(() => {
    const d = new Date();
    const pad = n => (n < 10 ? '0' : '') + n;
    const date = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    localStorage.setItem('ind-usage-v1', JSON.stringify({ date, seconds: 16 * 60, extraMinutes: 0 }));
  });
  await gotoSafe(page, `${X}/home`);
  check(S, 'no overlay below the X limit', !(await page.$('[data-ind-ui="limit"]')), 'overlay present');
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ xDailyLimit: true }, { xDailyLimitMinutes: 15 }));
  const limitText = await text(page, '[data-ind-ui="limit"]');
  check(S, 'overlay at the X limit says X', limitText && limitText.includes('on X today'), limitText);
  await page.click('text=Open messages');
  try { await page.waitForURL(`${X}/messages`, { timeout: 4000 }); } catch (e) {}
  await page.waitForTimeout(400);
  check(S, 'Open messages goes to X messages', page.url() === `${X}/messages`, page.url());
  check(S, 'no overlay in messages', !(await page.$('[data-ind-ui="limit"]')), 'overlay present');

  // A post someone sent, opened by the app, shows past the limit: under its
  // author's name, with a photo open, and under X's nameless address.
  const at = async path => {
    await page.evaluate(to => window.__app.go(to), path);
    await page.waitForTimeout(1300);
    return page.evaluate(() => { const s = window.__INSTA_INJECTOR.inspect(); return { overlay: !!document.querySelector('[data-ind-ui="limit"]'), limit: s.limit.state, pass: s.pass }; });
  };
  // (Opening messages loaded a new page, which starts with the limit's usual minutes.)
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ xDailyLimit: true }, { xDailyLimitMinutes: 15 }));
  await page.evaluate(() => window.__INSTA_INJECTOR.setPass('/friend/status/123'));
  const sent = [await at('/friend/status/123'), await at('/friend/status/123/photo/1'), await at('/i/web/status/123')];
  check(S, 'past the limit, the post a link opened shows under each of its addresses',
    sent.every(s => !s.overlay && s.limit === 'passed' && s.pass === 'here'), JSON.stringify(sent));
  const other = await at('/friend/status/456');
  check(S, 'another post meets the limit', other.overlay && other.limit === 'reached' && other.pass === 'elsewhere', JSON.stringify(other));
  await page.evaluate(() => window.__INSTA_INJECTOR.setPass(null));
  const ended = await at('/friend/status/123');
  check(S, 'and so does the first, once the pass is taken back', ended.overlay && ended.pass === 'none', JSON.stringify(ended));

  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

// A site that redraws its tabs back to "For you" after every click must not
// trigger endless clicking.
// One at a Time: off by default, a full screen per post when on.
async function suitePaged(browser, tag) {
  const S = `${tag} x paged`;
  const { context, page, errors } = await newPage(browser);
  await gotoSafe(page, `${X}/home`);
  const mode = () => page.evaluate(() => ({
    attr: document.documentElement.getAttribute('data-ind-feed-mode'),
    snap: window.__INSTA_INJECTOR.inspect().feedMode,
    button: !!document.querySelector('[data-ind-ui="skip"]'),
  }));
  let m = await mode();
  check(S, 'off unless switched on', m.attr === null && m.snap === 'normal' && !m.button, JSON.stringify(m));

  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ xPagedFeed: true }, {}));
  m = await mode();
  check(S, 'home timeline is marked paged', m.attr === 'paged' && m.snap === 'paged' && m.button, JSON.stringify(m));
  const layout = await page.evaluate(() => {
    const cells = Array.from(document.querySelectorAll('[data-testid="cellInnerDiv"]')).filter(c => c.getClientRects().length);
    return {
      snap: getComputedStyle(document.documentElement).scrollSnapType,
      posts: cells.filter(c => c.querySelector('article')).map(c => ({ id: c.id, h: Math.round(c.getBoundingClientRect().height) })),
      viewport: window.innerHeight,
    };
  });
  check(S, 'the page snaps from post to post', /y mandatory/.test(layout.snap), layout.snap);
  check(S, 'each post fills the screen', layout.posts.length === 2 && layout.posts.every(p => p.h >= layout.viewport), JSON.stringify(layout));
  check(S, 'hidden ads take no screen', !layout.posts.some(p => /ad/.test(p.id)), JSON.stringify(layout.posts));

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('[data-ind-ui="skip"]');
  await page.waitForFunction(() => Math.abs(document.getElementById('cell-normal-2').getBoundingClientRect().top) < 3, null, { timeout: 4000 }).catch(() => {});
  const skipped = await page.evaluate(() => ({
    first: document.getElementById('cell-normal').getAttribute('data-ind-action'),
    second: document.getElementById('cell-normal-2').getAttribute('data-ind-action'),
    top: Math.round(document.getElementById('cell-normal-2').getBoundingClientRect().top),
  }));
  check(S, 'Skip marks the post and moves to the next one', skipped.first === 'skip' && skipped.second === null && Math.abs(skipped.top) < 3, JSON.stringify(skipped));

  await page.evaluate(() => { document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action')); window.scrollTo(0, 0); });
  await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
  await page.click('[data-ind-ui="save"]');
  await page.waitForFunction(() => Math.abs(document.getElementById('cell-normal-2').getBoundingClientRect().top) < 3, null, { timeout: 4000 }).catch(() => {});
  const saved = await page.evaluate(() => ({
    mark: document.getElementById('cell-normal').getAttribute('data-ind-action'),
    presses: window.__saves || 0,
    now: document.getElementById('x-bookmark').getAttribute('data-testid'),
    top: Math.round(document.getElementById('cell-normal-2').getBoundingClientRect().top),
  }));
  await page.evaluate(() => {
    window.__offered = [];
    window.__INSTA_INJECTOR.setSaver(post => { window.__offered.push(post); return Promise.resolve(true); });
    document.getElementById('cell-normal').removeAttribute('data-ind-action');
    document.getElementById('cell-normal').scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(500);
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(600);
  const keptOld = await page.evaluate(() => ({ post: window.__offered[0] || {}, presses: window.__saves || 0 }));
  check(S, 'the older layout gives the post\'s address and id too', /^https:\/\/x\.com\/[^/]+\/status\/\d+$/.test(keptOld.post.url || '') && /^\d+$/.test(keptOld.post.id || '') && keptOld.post.url.endsWith('/' + keptOld.post.id) && keptOld.presses === 1, JSON.stringify(keptOld));
  await page.evaluate(() => {
    window.__INSTA_INJECTOR.setSaver(null);
    document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action'));
    document.getElementById('cell-normal-2').scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(500);
  check(S, 'Save presses the post\'s own bookmark, marks the cell and moves on', saved.mark === 'save' && saved.presses === 1 && saved.now === 'removeBookmark' && Math.abs(saved.top) < 3, JSON.stringify(saved));
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(400);
  const none = await page.evaluate(() => document.getElementById('cell-normal-2').getAttribute('data-ind-action'));
  check(S, 'a post with no bookmark is not marked saved', none === null, String(none));

  await gotoSafe(page, `${X}/friend`);
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ xPagedFeed: true }, {}));
  m = await mode();
  check(S, 'only the home timeline is paged', m.attr === null && m.snap === 'normal' && !m.button, JSON.stringify(m));
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

// A feed of plain numbered posts, for what depends on which post is which.
async function suiteReview(browser, tag) {
  const S = `${tag} x review`;
  const { context, page, errors } = await newPage(browser);
  await gotoSafe(page, `${X}/home`);

  // A friend's post can be the one word an ad's label is.
  await page.evaluate(() => {
    const feed = document.querySelector('[aria-label="Timeline: Your Home Timeline"]');
    const add = (id, inside) => feed.insertAdjacentHTML('beforeend', `<div data-testid="cellInnerDiv" id="${id}"><article data-testid="tweet"><a href="/friend/status/7"><time>1h</time></a>${inside}</article></div>`);
    add('says-promoted', '<div data-testid="tweetText"><span>Promoted</span></div>');
    add('says-ad', '<div lang="en"><span>Ad</span></div>');
    add('is-ad', '<div data-testid="tweetText" lang="en"><span>buy this</span></div><div><span>Ad</span></div>');
  });
  await page.waitForTimeout(400);
  await expectHidden(S, page, '#says-promoted', false);
  await expectHidden(S, page, '#says-ad', false);
  await expectHidden(S, page, '#is-ad', true);
  // Anyone can call themselves "Ad", and their posts, or a post that quotes
  // one of theirs, are not ads. A post can also say "Who to follow".
  await page.evaluate(() => {
    const feed = document.querySelector('[aria-label="Timeline: Your Home Timeline"]');
    const add = (id, inside) => feed.insertAdjacentHTML('beforeend', `<div data-testid="cellInnerDiv" id="${id}"><article data-testid="tweet"><a href="/friend/status/8"><time>1h</time></a>${inside}</article></div>`);
    add('named-ad', '<div data-testid="User-Name"><a href="/ad"><span>Ad</span></a></div><div data-testid="tweetText">hello</div>');
    add('named-promoted', '<a href="/promoted" role="link"><span>Promoted</span></a><div data-testid="tweetText">hello</div>');
    add('quotes-ad', '<div data-testid="tweetText">look at this</div><div role="link" tabindex="0"><div><span>Ad</span></div><div data-testid="tweetText">a quoted post</div></div>');
    add('says-wtf', '<div data-testid="tweetText"><span>Who to follow</span></div>');
  });
  await page.waitForTimeout(400);
  for (const sel of ['#named-ad', '#named-promoted', '#quotes-ad', '#says-wtf']) await expectHidden(S, page, sel, false);

  await page.evaluate(() => {
    window.__pressed = [];
    window.__press = b => {
      window.__pressed.push(b.closest('article').querySelector('a').getAttribute('href').split('/').pop());
      b.setAttribute('data-testid', b.getAttribute('data-testid') === 'bookmark' ? 'removeBookmark' : 'bookmark');
    };
    window.__post = n => `<article data-testid="tweet"><a href="/u/status/${n}"><time>1h</time></a><div data-testid="tweetText">post ${n}</div><button data-testid="bookmark" onclick="__press(this)">b</button></article>`;
    document.querySelector('[aria-label="Timeline: Your Home Timeline"]').innerHTML =
      [1, 2, 3, 4, 5, 6].map(n => `<div data-testid="cellInnerDiv" id="n${n}">${window.__post(n)}</div>`).join('');
    window.__INSTA_INJECTOR.updateFilters({ xPagedFeed: true }, {});
    window.scrollTo(0, 0);
  });
  const at = (id, timeout = 4000) => page.waitForFunction(i => Math.abs(document.getElementById(i).getBoundingClientRect().top) < 3, id, { timeout }).then(() => true, () => false);
  const show = async id => {
    await page.evaluate(i => {
      document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action'));
      document.getElementById(i).scrollIntoView({ block: 'start', behavior: 'instant' });
    }, id);
    await at(id);
    await page.waitForTimeout(300);
  };

  // X puts another post in the box of the one you saved, before Undo.
  await show('n1');
  await page.click('[data-ind-ui="save"]');
  await at('n2');
  await page.evaluate(() => { document.getElementById('n1').innerHTML = window.__post(99).replace('"bookmark"', '"removeBookmark"'); });
  await page.click('[data-ind-ui="toast-action"]');
  await page.waitForTimeout(300);
  const gone = await page.evaluate(() => ({ pressed: window.__pressed, undo: window.__INSTA_INJECTOR.inspect().lastSave.undo }));
  check(S, 'Undo never presses the bookmark of another post in the same box', gone.pressed.join() === '1' && gone.undo === 'failed' && /Couldn't undo/.test(await toast(page) || ''), JSON.stringify(gone));
  // The saved post is in another box now: Undo finds it there.
  await page.evaluate(() => { window.__pressed = []; });
  await show('n2');
  await page.click('[data-ind-ui="save"]');
  await at('n3');
  await page.evaluate(() => {
    document.getElementById('n1').innerHTML = document.getElementById('n2').innerHTML;
    document.getElementById('n2').innerHTML = window.__post(98);
  });
  await page.click('[data-ind-ui="toast-action"]');
  await page.waitForTimeout(300);
  const found = await page.evaluate(() => ({ pressed: window.__pressed, undo: window.__INSTA_INJECTOR.inspect().lastSave.undo }));
  check(S, 'Undo finds the saved post in its new box', found.pressed.join() === '2,2' && found.undo === 'done', JSON.stringify(found));

  // A message that has gone can't be reached by keyboard.
  const faded = await page.waitForFunction(() => {
    const t = document.querySelector('[data-ind-ui="toast"]');
    return t.style.opacity === '0' && getComputedStyle(t).visibility === 'hidden';
  }, null, { timeout: 7000 }).then(() => true, () => false);
  check(S, 'a message that has gone is out of the keyboard\'s reach', faded, 'still visible to the keyboard');

  // A host slow to answer: you have moved on, and are not pulled back.
  await page.evaluate(() => {
    window.__INSTA_INJECTOR.setSaver(() => new Promise(done => { window.__answer = done; }), () => Promise.resolve(true));
  });
  await show('n3');
  await page.click('[data-ind-ui="save"]');
  await page.click('[data-ind-ui="skip"]');
  await at('n4');
  await page.waitForTimeout(300);
  await page.click('[data-ind-ui="save"]');
  check(S, 'a second Save while the first is asked about says so', /Still saving the last post/.test(await toast(page) || ''), await toast(page));
  await page.click('[data-ind-ui="skip"]');
  await at('n5');
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__answer(true));
  await page.waitForTimeout(700);
  const stayed = await page.evaluate(() => ({ top: Math.round(document.getElementById('n5').getBoundingClientRect().top), mark: document.getElementById('n3').getAttribute('data-ind-action'), host: window.__INSTA_INJECTOR.inspect().lastSave.host }));
  check(S, 'a slow answer to Save leaves you where you have moved on to', Math.abs(stayed.top) < 3 && stayed.mark === 'save' && stayed.host === 'kept', JSON.stringify(stayed));

  // The arrow keys belong to the tabs while you are on them; J still skips.
  // (Real key presses: the engine takes no notice of ones a page makes up.)
  const onTab = await page.evaluate(() => { const tab = document.getElementById('x-tab-following'); tab.focus({ preventScroll: true }); return document.activeElement === tab; });
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(500);
  const keys = { onTab, afterArrow: await page.evaluate(() => Math.round(document.getElementById('n5').getBoundingClientRect().top)) };
  await page.keyboard.press('j');
  keys.afterJ = await at('n6');
  check(S, 'arrow keys on the site\'s tabs are left to the site', keys.onTab && Math.abs(keys.afterArrow) < 3 && keys.afterJ === true, JSON.stringify(keys));
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

// One at a Time on the list timeline X serves since late 2026, where X
// places every post itself.
async function suitePagedList(browser, tag) {
  const S = `${tag} x paged list`;
  const { context, page, errors } = await newPage(browser, { before: ['window.__listTimeline = true;'] });
  await gotoSafe(page, `${X}/home`);
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ xPagedFeed: true }, {}));
  await page.waitForFunction(() => document.getElementById('li-2').getBoundingClientRect().height >= window.innerHeight - 53, null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(200);
  const layout = await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll('#x-list > li')).filter(li => li.querySelector('article') && li.getClientRects().length);
    return {
      mode: window.__INSTA_INJECTOR.inspect().feedMode,
      viewport: window.innerHeight,
      bar: getComputedStyle(document.documentElement).getPropertyValue('--ind-feed-top').trim(),
      heights: items.map(li => Math.round(li.getBoundingClientRect().height)),
      tops: items.map(li => Math.round(li.getBoundingClientRect().top + window.scrollY)),
      align: items.map(li => getComputedStyle(li).scrollSnapAlign),
    };
  });
  check(S, 'each post in the list fills the screen', layout.mode === 'paged' && layout.heights.length === 3 && layout.heights.every(h => h === layout.viewport - 53), JSON.stringify(layout));
  check(S, 'the bar X keeps over the feed is measured', layout.bar === '53px', layout.bar);
  check(S, 'the posts do not overlap', layout.tops.every((t, i) => i === 0 || t >= layout.tops[i - 1] + layout.heights[i - 1]), JSON.stringify(layout));
  check(S, 'scrolling rests on each post', layout.align.every(a => /start/.test(a)), JSON.stringify(layout.align));
  const box = await page.evaluate(() => ({ overflow: getComputedStyle(document.getElementById('x-list-box')).overflowY, mark: document.getElementById('x-list-box').hasAttribute('data-ind-unclip') }));
  check(S, 'the box around the list no longer stops scrolling from resting on posts', box.overflow === 'clip' && box.mark, JSON.stringify(box));

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  const top = await page.evaluate(() => ({ y: Math.round(window.scrollY), compose: Math.round(document.getElementById('x-compose').getBoundingClientRect().top) }));
  check(S, 'the box you write in, above the first post, stays reachable', top.y === 0 && top.compose >= 0, JSON.stringify(top));

  const placed = await page.evaluate(() => {
    const r = sel => document.querySelector(sel).getBoundingClientRect();
    const skip = r('[data-ind-ui="skip"]'), save = r('[data-ind-ui="save"]'), post = r('#li-1 article'), item = r('#li-1');
    return { skipTop: Math.round(skip.top), saveTop: Math.round(save.top), postBottom: Math.round(post.bottom), skipRight: Math.round(skip.right), saveRight: Math.round(save.right), itemRight: Math.round(item.right), viewport: window.innerHeight };
  });
  check(S, 'Skip and Save sit just under the post, at its right edge', placed.skipTop >= placed.postBottom && placed.skipTop - placed.postBottom < 20 &&
    placed.saveTop === placed.skipTop && placed.itemRight - placed.skipRight === 16 && placed.saveRight < placed.skipRight, JSON.stringify(placed));

  await page.click('[data-ind-ui="skip"]');
  await page.waitForFunction(() => Math.abs(document.getElementById('li-2').getBoundingClientRect().top - 53) < 3, null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(400); // let the smooth scroll come to rest
  const skipped = await page.evaluate(() => ({
    first: document.getElementById('li-1').getAttribute('data-ind-action'),
    top: Math.round(document.getElementById('li-2').getBoundingClientRect().top),
  }));
  check(S, 'Skip moves to the next post in the list', skipped.first === 'skip' && Math.abs(skipped.top - 53) < 3, JSON.stringify(skipped));
  check(S, 'the next post lands under the bar, not behind it', skipped.top >= 52, JSON.stringify(skipped));

  // Back returns to the post before, under the bar, and takes its skip back.
  const backShown = await page.evaluate(() => { const b = document.querySelector('[data-ind-ui="back"]'); return { shown: !!b && b.getClientRects().length > 0, to: window.__INSTA_INJECTOR.inspect().backTo }; });
  check(S, 'after a Skip, Back is offered', backShown.shown && backShown.to === 'post', JSON.stringify(backShown));
  await page.click('[data-ind-ui="back"]');
  await page.waitForFunction(() => Math.abs(document.getElementById('li-1').getBoundingClientRect().top - 53) < 3, null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(400);
  const wentBack = await page.evaluate(() => ({
    first: document.getElementById('li-1').getAttribute('data-ind-action'),
    top: Math.round(document.getElementById('li-1').getBoundingClientRect().top),
  }));
  check(S, 'Back returns to the post before, under the bar, and takes its skip back', wentBack.first === null && Math.abs(wentBack.top - 53) < 3, JSON.stringify(wentBack));

  await page.evaluate(() => { document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action')); window.scrollTo(0, 0); });
  await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
  await page.click('[data-ind-ui="save"]');
  await page.waitForFunction(() => Math.abs(document.getElementById('li-2').getBoundingClientRect().top - 53) < 3, null, { timeout: 4000 }).catch(() => {});
  const saved = await page.evaluate(() => ({
    mark: document.getElementById('li-1').getAttribute('data-ind-action'),
    presses: window.__saves || 0,
    label: document.getElementById('x-list-bookmark').getAttribute('aria-pressed'),
  }));
  check(S, 'Save presses the bookmark on a post in the list', saved.mark === 'save' && saved.presses === 1 && saved.label === 'true', JSON.stringify(saved));

  // A host that keeps saves is given the post.
  await page.evaluate(() => {
    document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action'));
    window.__offered = [];
    window.__INSTA_INJECTOR.setSaver(post => { window.__offered.push(post); return Promise.resolve(true); });
    document.getElementById('li-2').scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(500);
  const pressesBefore = await page.evaluate(() => window.__saves || 0);
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(600);
  const kept = await page.evaluate(() => ({
    mark: document.getElementById('li-2').getAttribute('data-ind-action'),
    post: window.__offered[0] || {},
    presses: window.__saves || 0,
  }));
  check(S, 'a host that keeps saves is given the post\'s own address and id, not the quoted post\'s', kept.mark === 'save' && kept.post.url === X + '/another/status/2' && kept.post.id === '2' && kept.presses === pressesBefore, JSON.stringify(kept));
  await page.evaluate(() => window.__INSTA_INJECTOR.setSaver(null));

  await page.evaluate(() => { document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action')); window.scrollTo(0, 0); });
  await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(500);
  const again = await page.evaluate(() => window.__saves || 0);
  check(S, 'a post already bookmarked is not pressed again', again === 1, String(again));
  // Other ways X might word a bookmarked post, with nothing marked as pressed.
  const worded = [];
  for (const label of ['12 Bookmarks. Bookmarked', 'Remove from Bookmarks', 'Remove bookmark']) {
    await page.evaluate(l => {
      const b = document.getElementById('x-list-bookmark');
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', l);
      document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action'));
      window.scrollTo(0, 0);
    }, label);
    await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
    await page.click('[data-ind-ui="save"]');
    await page.waitForTimeout(400);
    worded.push(await page.evaluate(() => [window.__saves || 0, window.__INSTA_INJECTOR.inspect().lastSave.site]));
  }
  await page.evaluate(() => {
    const b = document.getElementById('x-list-bookmark');
    b.setAttribute('aria-label', 'Bookmark');
    b.setAttribute('aria-pressed', 'true');
  });
  check(S, 'a bookmarked post is known by its label too: counted, or "Remove …"', worded.every(w => w[0] === 1 && w[1] === 'already-saved'), JSON.stringify(worded));
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ xPagedFeed: false }, {}));
  const off = await page.evaluate(() => ({ overflow: getComputedStyle(document.getElementById('x-list-box')).overflowY, marks: document.querySelectorAll('[data-ind-unclip]').length }));
  check(S, 'switching it off puts the box back as it was', off.overflow === 'hidden' && off.marks === 0, JSON.stringify(off));
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

// Open a post from the paged feed and come back: the site puts the page
// where it remembers, which is another post. The engine returns to yours.
async function suitePagedPlace(browser, tag) {
  const S = `${tag} x paged place`;
  const { context, page, errors } = await newPage(browser, { before: ['window.__listTimeline = true;'] });
  await gotoSafe(page, `${X}/home`);
  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ xPagedFeed: true }, {}));
  await page.waitForFunction(() => document.getElementById('li-2').getBoundingClientRect().height >= window.innerHeight - 53, null, { timeout: 4000 }).catch(() => {});
  const state = () => page.evaluate(() => {
    const top = id => { const el = document.getElementById(id); return el ? Math.round(el.getBoundingClientRect().top) : null; };
    const i = window.__INSTA_INJECTOR.inspect();
    return { place: i.feedPlace, mode: i.feedMode, li2: top('li-2'), li3: top('li-3'), path: location.pathname };
  });
  // What the site does on the way back: draws the feed again and scrolls to
  // a place of its own.
  const comeBackTo = id => page.evaluate(id => new Promise(done => {
    window.addEventListener('popstate', () => requestAnimationFrame(() => {
      const el = document.getElementById(id);
      if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 53);
      done();
    }), { once: true });
    history.back();
  }), id);
  const first = await state();
  check(S, 'nothing is remembered before a post is on screen, or a post is', first.place === 'none' || first.place === 'kept', JSON.stringify(first));

  await page.click('[data-ind-ui="skip"]');
  await page.waitForFunction(() => Math.abs(document.getElementById('li-2').getBoundingClientRect().top - 53) < 3, null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(300);
  await page.click('#li-2 a[href="/another/status/2"]:not([aria-hidden])');
  await page.waitForTimeout(400);
  const away = await state();
  check(S, 'on the post\'s own page the feed is not paged, and the place is kept', away.path === '/another/status/2' && away.mode === 'normal' && away.place === 'kept', JSON.stringify(away));
  const marks = await page.evaluate(() => ({
    attrs: Array.from(document.querySelectorAll('*')).reduce((n, el) => n + Array.from(el.attributes).filter(a => /^data-ind-/.test(a.name) && !/^data-ind-(ui|tone|hidden|kind|redirected)/.test(a.name)).length, 0),
    stored: Object.keys(sessionStorage).concat(Object.keys(localStorage)).filter(k => /place/i.test(k)).length,
  }));
  check(S, 'the place is kept in memory: nothing about it is on the page or in the site\'s storage', marks.attrs === 0 && marks.stored === 0, JSON.stringify(marks));

  await comeBackTo('li-3');
  await page.waitForTimeout(500);
  const back = await state();
  check(S, 'coming back returns to the post you opened, not where the site put the page', back.mode === 'paged' && Math.abs(back.li2 - 53) < 3, JSON.stringify(back));
  // The site moves the page once more while it settles.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  const held = await state();
  check(S, 'the page is held on the post while the site settles', Math.abs(held.li2 - 53) < 3 && held.place === 'returning', JSON.stringify(held));
  await page.waitForTimeout(1800);
  const done = await state();
  check(S, 'then it lets go', done.place === 'returned' && Math.abs(done.li2 - 53) < 3, JSON.stringify(done));
  await page.click('[data-ind-ui="skip"]');
  await page.waitForFunction(() => Math.abs(document.getElementById('li-3').getBoundingClientRect().top - 53) < 3, null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(300);
  const moved = await state();
  check(S, 'after that the feed moves as before, and the place follows you', Math.abs(moved.li3 - 53) < 3 && moved.place === 'kept', JSON.stringify(moved));

  // A site can cut a smooth move short (X on a phone hides its bar as the
  // page moves): the page still ends on the post it was sent to.
  await page.waitForTimeout(1000);
  await page.evaluate(() => document.getElementById('li-1').scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(600);
  await page.click('[data-ind-ui="skip"]');
  await page.waitForTimeout(120);
  const cut = await page.evaluate(() => { window.scrollTo({ top: window.scrollY, behavior: 'instant' }); return Math.round(document.getElementById('li-2').getBoundingClientRect().top); });
  await page.waitForTimeout(900);
  const rested = await state();
  // (Where a browser makes the move in one step there is nothing to cut.)
  check(S, 'a move the site cut short still ends on the post', Math.abs(rested.li2 - 53) < 3, JSON.stringify({ cut, rested }));
  await page.click('[data-ind-ui="back"]');
  await page.waitForTimeout(120);
  await page.evaluate(() => window.scrollTo({ top: window.scrollY, behavior: 'instant' }));
  await page.waitForTimeout(900);
  const restedBack = await page.evaluate(() => Math.round(document.getElementById('li-1').getBoundingClientRect().top));
  check(S, 'and so does Back', Math.abs(restedBack - 53) < 3, String(restedBack));
  await page.waitForTimeout(600);
  await page.evaluate(() => document.getElementById('li-3').scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(600);

  // Your own scrolling ends the return at once.
  await page.evaluate(() => window.__app.go('/third/status/3'));
  await page.waitForTimeout(300);
  await comeBackTo('li-1');
  await page.mouse.move(200, 300);
  await page.mouse.wheel(0, 1);
  await page.waitForTimeout(150);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(700);
  const yours = await state();
  check(S, 'scrolling yourself ends the return, and the page stays where you put it', yours.place === 'kept' && Math.abs(yours.li3 - 53) > 100, JSON.stringify(yours));

  // The site comes back without the post.
  await page.evaluate(() => document.getElementById('li-2').scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__app.go('/another/status/2'));
  await page.waitForTimeout(300);
  await page.evaluate(() => new Promise(done => {
    window.addEventListener('popstate', () => requestAnimationFrame(() => { document.getElementById('li-2').remove(); done(); }), { once: true });
    history.back();
  }));
  await page.waitForTimeout(700);
  const looking = await state();
  await page.waitForTimeout(5000);
  const lost = await state();
  check(S, 'a post the site no longer has is looked for, then given up on', looking.place === 'returning' && lost.place === 'lost' && lost.mode === 'paged', JSON.stringify({ looking, lost }));
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

// The other filters on the list timeline: tabs, ads, suggestions, trends,
// Grok and Premium, counts.
async function suiteList(browser, tag) {
  const S = `${tag} x list`;
  const { context, page, errors } = await newPage(browser, { before: ['window.__listTimeline = true;'] });
  await gotoSafe(page, `${X}/home`);
  check(S, 'Following is picked when a tab carries its name twice', await page.evaluate(() =>
    document.getElementById('x-tab-following').getAttribute('aria-selected') === 'true'), 'not selected');
  await expectHidden(S, page, '#x-tab-foryou', true);
  await expectHidden(S, page, '#x-tab-following', false);
  await expectHidden(S, page, '#li-ad', true);
  await expectHidden(S, page, '#li-wtf', true);
  await expectHidden(S, page, '#li-wtf-more', true);
  await expectHidden(S, page, '#as-wtf', true);
  await expectHidden(S, page, '#as-news', true);
  await expectHidden(S, page, '#as-trends', true);
  await expectHidden(S, page, '#as-premium', true);
  await expectHidden(S, page, '#x-dock-grok', true);
  await expectHidden(S, page, '#x-dock-grok-panel', true);
  await expectHidden(S, page, '#x-list-explain', true);
  await expectHidden(S, page, '#x-list-reply-count', true);
  for (const keep of ['#li-1', '#li-2', '#li-3', '#x-compose', '#as-footer', '#x-list-bookmark'])
    await expectHidden(S, page, keep, false);
  const kinds = await page.evaluate(() => ({
    ad: document.getElementById('li-ad').getAttribute('data-ind-kind'),
    wtf: document.getElementById('as-wtf').getAttribute('data-ind-kind'),
  }));
  check(S, 'hidden items say what kind they were', kinds.ad === 'ad' && kinds.wtf === 'suggested_account', JSON.stringify(kinds));

  await page.evaluate(() => window.__INSTA_INJECTOR.updateFilters({ xAds: false, xWhoToFollow: false, xTrends: false, xGrokPremium: false, xCounts: false, xFollowingTab: false }, {}));
  await page.waitForTimeout(300);
  for (const back of ['#li-ad', '#li-wtf', '#as-wtf', '#as-news', '#as-trends', '#as-premium', '#x-dock-grok', '#x-list-explain', '#x-list-reply-count', '#x-tab-foryou'])
    await expectHidden(S, page, back, false);
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

// A rule for one address must not act on another, however it is reached.
async function suiteSweepPath(browser, tag) {
  const S = `${tag} x sweep`;
  const { context, page, errors } = await newPage(browser);
  await gotoSafe(page, `${X}/notifications`);
  await page.evaluate(() => {
    document.getElementById('primary').innerHTML = '<div role="tablist" id="n-tabs"><a role="tab" href="#" aria-selected="true" id="n-foryou"><span>For you</span></a><a role="tab" href="#" aria-selected="false" id="n-following"><span>Following</span></a></div>';
  });
  await page.waitForTimeout(6000);
  const tabs = await page.evaluate(() => ({ clicks: window.__tabClicks, hidden: document.getElementById('n-foryou').hasAttribute('data-ind-hidden') }));
  check(S, 'the slow sweep leaves tabs on other pages alone', tabs.clicks === 0 && !tabs.hidden, JSON.stringify(tabs));

  // What a rule hid on one address is shown again on the next.
  await page.evaluate(() => window.__app.go('/explore'));
  await page.waitForTimeout(400);
  await expectHidden(S, page, '#cell-explore-post', true);
  await page.evaluate(() => history.pushState({}, '', '/search'));
  await page.waitForTimeout(1500);
  await expectHidden(S, page, '#cell-explore-post', false);
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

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
  for (const [tag, type] of browsersToTest({ chromium, webkit })) {
    const browser = await type.launch();
    try {
      await suiteX(browser, tag);
      await suitePaged(browser, tag);
      await suitePagedList(browser, tag);
      await suiteReview(browser, tag);
      await suiteSweepPath(browser, tag);
      await suitePagedPlace(browser, tag);
      await suiteList(browser, tag);
      await suiteTabLoop(browser, tag);
    } catch (e) {
      check(tag, 'suite crashed', false, e.stack);
    }
    await browser.close();
  }
  report.finish('X');
})();
