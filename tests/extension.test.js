/**
 * Loads the unpacked Chrome extension in Chromium and checks the background
 * worker, the content script and the popup together. Screenshots of the
 * popup, toast and time-limit screen land in tests/.output.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { REPO, IG, IG_URL, X, X_URL, serveFixture, serveXFixture, createReporter, hidden } = require('./helpers');

const EXT = path.join(REPO, 'chrome-extension');
const OUT = path.join(__dirname, '.output');
const report = createReporter();
const check = (name, ok, detail) => report.check('extension', name, ok, detail);

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ind-profile-'));
  // Extensions need full Chromium; the default headless shell can't load them.
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium',
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  try {
    await context.route(IG_URL, serveFixture);
    await context.route(X_URL, serveXFixture);
    await context.route(/threads\.(com|net)/, r => r.abort());

    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 });
    const extId = new URL(worker.url()).host;
    // The manifest's key fixes the id, so the extension keeps its settings
    // whichever folder it is loaded from.
    const publicKey = Buffer.from(JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).key, 'base64');
    const expectedId = require('crypto').createHash('sha256').update(publicKey).digest('hex').slice(0, 32)
      .replace(/./g, c => String.fromCharCode(97 + parseInt(c, 16)));
    check('extension id comes from the manifest key', extId === expectedId, `${extId} vs ${expectedId}`);
    await new Promise(r => setTimeout(r, 500));
    const stored = await worker.evaluate(() => new Promise(r => chrome.storage.sync.get(['enabledFilters', 'filterSettings'], r)));
    const filterCount = await worker.evaluate(() => self.__INSTA_FILTERS.length);
    // Choices synced from another computer may not have arrived yet; a write
    // now would be the newest and could replace them everywhere.
    check('a first install writes nothing to synced storage', !stored.enabledFilters && !stored.filterSettings && filterCount > 0, JSON.stringify(stored));

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    try { await page.goto(`${IG}/`); } catch (e) {}
    await page.waitForLoadState('load');
    await page.waitForTimeout(600);
    check('content script redirects to Following feed', page.url() === `${IG}/?variant=following`, page.url());
    check('sponsored post hidden', (await hidden(page, '#post-sponsored')) === true, 'visible');
    check('friend post visible', (await hidden(page, '#post-normal')) === false, 'hidden');
    await page.click('#hashtag');
    await page.waitForTimeout(200);
    check('hashtag click blocked from isolated world', page.url() === `${IG}/?variant=following`, page.url());
    await page.screenshot({ path: path.join(OUT, 'toast.png'), clip: { x: 0, y: 600, width: 1280, height: 300 } });

    await page.click('#nav-dm');
    await page.waitForTimeout(400);
    await page.click('#dm-reel-btn');
    try { await page.waitForURL(`${IG}/direct/inbox/`, { timeout: 4000 }); } catch (e) {}
    await page.waitForTimeout(500);
    check('shared reel bounces back from isolated world', page.url() === `${IG}/direct/inbox/`, page.url());

    // Popup renders every filter and the time limit choice
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 340, height: 640 });
    await popup.goto(`chrome-extension://${extId}/popup/popup.html`);
    await popup.waitForTimeout(300);
    const rows = await popup.$$eval('.filter-row', els => els.length);
    check('popup lists every filter', rows === filterCount, `rows=${rows}`);
    check('popup has minutes picker', !!(await popup.$('.filter-setting select')), 'no select');
    // The daily limit is off to start, and its minutes can't be picked until it is on.
    const limitSwitch = await popup.$('input[aria-label="Daily Time Limit"]');
    check('the daily limit starts off', !(await limitSwitch.evaluate(el => el.checked)) && await popup.$eval('.filter-setting select', el => el.disabled), 'on');
    await limitSwitch.evaluate(el => el.click());
    await popup.waitForTimeout(300);
    const siteTabs = await popup.$$eval('.site-tab', els => els.map(e => e.textContent + ':' + e.getAttribute('aria-selected')));
    check('popup has a switch between the sites, on the first one away from both', siteTabs.join(',') === 'Instagram:true,X:false', siteTabs.join(','));
    const visible = () => popup.$$eval('.filter-row', els => els.filter(e => e.offsetParent).map(e => e.querySelector('input').getAttribute('aria-label')));
    const igRows = await visible();
    check('popup shows one site\'s filters at a time', igRows.includes('Hide Reels') && !igRows.includes('Hide Trends'), igRows.join(','));
    const sections = await popup.$$eval('#panel-instagram .group', els => els.map(e => e.querySelector('.group-heading').textContent + ':' + e.querySelectorAll('.filter-row').length));
    check('popup sorts filters into On the page, Your feed and Time', /^On the page:\d+,Your feed:3,Time:1$/.test(sections.join(',')), sections.join(','));

    // The two buttons act on the site that is showing, and only on it.
    const read = () => worker.evaluate(() => new Promise(r => chrome.storage.sync.get(['enabledFilters', 'filterSettings'], r)));
    await popup.click('#tab-x');
    const xRows = await visible();
    check('the switch changes site', xRows.includes('Hide Trends') && !xRows.includes('Hide Reels'), xRows.join(','));
    check('Back to defaults is off when nothing was changed', await popup.$eval('#defaults', el => el.disabled), 'enabled');
    await popup.click('#all-off');
    await popup.waitForTimeout(300);
    let saved = (await read()).enabledFilters;
    check('Turn all off switches off the shown site only', saved.xAds === false && saved.xTrends === false && saved.ads === true && saved.reels === true, JSON.stringify(saved));
    await popup.click('#defaults');
    await popup.waitForTimeout(300);
    saved = (await read()).enabledFilters;
    check('Back to defaults restores the shown site', saved.xAds === true && saved.xPagedFeed === false && await popup.$eval('#all-off', el => !el.disabled), JSON.stringify(saved));
    await popup.reload();
    await popup.waitForTimeout(300);
    check('popup reopens on the site looked at last', (await visible()).includes('Hide Trends'), 'not X');
    await popup.click('#tab-instagram');
    await popup.screenshot({ path: path.join(OUT, 'popup.png'), fullPage: true });

    // Turning Ads off in the popup updates the open Instagram tab live
    await page.goto(`${IG}/?variant=following`);
    await page.waitForTimeout(500);
    const adsToggle = await popup.$('input[aria-label="Hide Ads"]');
    await adsToggle.evaluate(el => el.click());
    await page.waitForTimeout(600);
    check('popup toggle reveals ads live', (await hidden(page, '#post-sponsored')) === false, 'still hidden');
    await (await popup.$('input[aria-label="Hide Ads"]')).evaluate(el => el.click());
    await page.waitForTimeout(600);
    check('popup keeps the same toggle element', await adsToggle.evaluate(el => el.isConnected), 'list was rebuilt');
    check('popup toggle hides ads again', (await hidden(page, '#post-sponsored')) === true, 'visible');

    // Popup shows what the engine is doing on a tab
    const idle = await popup.$eval('#status', el => el.textContent);
    check('popup off the sites says where to look', idle.startsWith('Instagram settings') &&
      await popup.$eval('#copy-report', el => getComputedStyle(el).display === 'none'), idle);
    // A tab on the site that was open before the extension was installed
    // gives no answer: the popup says to reload it.
    const stale = await context.newPage();
    await stale.goto(`chrome-extension://${extId}/popup/popup.html?tab=99999999&url=${encodeURIComponent('https://x.com/home')}`);
    await stale.waitForTimeout(400);
    const staleText = await stale.$eval('#status', el => el.textContent);
    check('popup says to reload a tab the engine isn\'t running in', staleText.startsWith('Reload this tab') &&
      await stale.$eval('#tab-x', el => el.getAttribute('aria-selected') === 'true'), staleText);
    await stale.close();
    const tabId = await worker.evaluate(async () => {
      for (const tab of await chrome.tabs.query({})) {
        const reply = await chrome.tabs.sendMessage(tab.id, { type: 'quiet-feed:inspect' }).catch(() => null);
        if (reply && reply.site === 'instagram') return tab.id;
      }
      return null;
    });
    check('content script answers inspect', typeof tabId === 'number', `tabId=${tabId}`);
    const status = await context.newPage();
    await status.setViewportSize({ width: 340, height: 640 });
    await status.goto(`chrome-extension://${extId}/popup/popup.html?tab=${tabId}`);
    await status.waitForTimeout(400);
    const statusText = await status.$eval('#status', el => (el.hidden ? '' : Array.from(el.children, c => c.textContent).join(' | ')));
    check('popup status names the site and counts', /^\d+ things hidden on this page \| \d+ of 30 minutes used today \|\s*$/.test(statusText), statusText);
    const fits = await status.evaluate(() => {
      const foot = document.querySelector('footer').getBoundingClientRect();
      const list = document.getElementById('filters-list');
      return document.querySelector('.container').getBoundingClientRect().height <= 600 && foot.bottom <= 600 &&
        list.scrollHeight > list.clientHeight;
    });
    check('popup fits in 600px with the footer on screen', fits, 'popup overflows');
    const adsCount = await status.$eval('input[aria-label="Hide Ads"]', el => {
      const pill = el.closest('.filter-row').querySelector('.filter-count');
      return pill.hidden ? '' : pill.textContent;
    });
    check('popup shows a count beside Ads', adsCount === '3 hidden', adsCount);
    const xCount = await status.$eval('input[aria-label="Hide Trends"]', el => el.closest('.filter-row').querySelector('.filter-count').hidden);
    check('popup shows no counts for the other site', xCount === true, 'count visible');
    const steady = await status.evaluate(async () => {
      const top = () => Math.round(document.getElementById('filters-list').getBoundingClientRect().top);
      const before = top();
      document.getElementById('tab-x').click();
      const other = top();
      const text = document.getElementById('status').textContent;
      document.getElementById('tab-instagram').click();
      return { before, other, after: top(), text };
    });
    check('the list stays put when the site is switched, and the other site shows no counts', steady.before === steady.other && steady.other === steady.after && steady.text.startsWith('X settings'), JSON.stringify(steady));
    await (await status.$('input[aria-label="Hide Ads"]')).evaluate(el => el.click());
    await status.waitForTimeout(900);
    check('popup count clears when the filter is turned off', await status.$eval('input[aria-label="Hide Ads"]',
      el => el.closest('.filter-row').querySelector('.filter-count').hidden), 'count still visible');
    await (await status.$('input[aria-label="Hide Ads"]')).evaluate(el => el.click());
    await status.waitForTimeout(900);
    await status.screenshot({ path: path.join(OUT, 'popup-status.png'), fullPage: true });
    await status.close();

    // Minutes picker writes the setting, and the stop screen uses it
    await popup.selectOption('.filter-setting select', '15');
    await popup.waitForTimeout(300);
    const after = await worker.evaluate(() => new Promise(r => chrome.storage.sync.get('filterSettings', r)));
    check('minutes picker saves', after.filterSettings.dailyLimitMinutes === 15, JSON.stringify(after));
    // Today's count is kept by the extension, out of the site's reach: the
    // page finds nothing in its own storage, and can't run the count up.
    const dateToday = await page.evaluate(() => {
      const d = new Date();
      const pad = n => (n < 10 ? '0' : '') + n;
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    });
    await page.waitForTimeout(1500);
    const kept = await worker.evaluate(() => new Promise(r => chrome.storage.local.get('usage:instagram', r)));
    const inPage = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('ind-usage')));
    check('the count for the limit is kept by the extension, not in the site\'s storage',
      typeof kept['usage:instagram'] === 'string' && JSON.parse(kept['usage:instagram']).date === dateToday && inPage.length === 0, JSON.stringify({ kept, inPage }));
    await page.evaluate(date => localStorage.setItem('ind-usage-v1', JSON.stringify({ date, seconds: 99999, extraMinutes: 0 })), dateToday);
    await page.reload();
    await page.waitForTimeout(800);
    const forged = await page.evaluate(() => ({ overlay: !!document.querySelector('[data-ind-ui="limit"]'), left: localStorage.getItem('ind-usage-v1') }));
    check('a page that writes its own count can\'t trip the limit', forged.overlay === false && forged.left === null, JSON.stringify(forged));
    await worker.evaluate(date => new Promise(r => chrome.storage.local.set({ 'usage:instagram': JSON.stringify({ date, seconds: 16 * 60, extraMinutes: 0 }) }, r)), dateToday);
    await page.reload();
    await page.waitForTimeout(800);
    check('overlay uses popup minutes', !!(await page.$('[data-ind-ui="limit"]')), 'no overlay');
    const limitPopup = await context.newPage();
    await limitPopup.goto(`chrome-extension://${extId}/popup/popup.html?tab=${tabId}`);
    await limitPopup.waitForTimeout(400);
    const limitStatus = await limitPopup.$eval('#status', el => el.textContent);
    check('popup says the limit is reached', limitStatus.includes("Today's 15 minutes are used up"), limitStatus);
    await limitPopup.close();
    await page.screenshot({ path: path.join(OUT, 'limit.png') });

    // The same content script runs on X with X's filters
    const xPage = await context.newPage();
    xPage.on('pageerror', e => errors.push(e.message));
    await xPage.goto(`${X}/home`);
    await xPage.waitForTimeout(600);
    check('X promoted post hidden', (await hidden(xPage, '#cell-ad-label')) === true, 'visible');
    check('X friend post visible', (await hidden(xPage, '#cell-normal')) === false, 'hidden');
    check('X stays on /home', xPage.url() === `${X}/home`, xPage.url());
    const xTabId = await worker.evaluate(async () => {
      for (const tab of await chrome.tabs.query({})) {
        const reply = await chrome.tabs.sendMessage(tab.id, { type: 'quiet-feed:inspect' }).catch(() => null);
        if (reply && reply.site === 'x') return tab.id;
      }
      return null;
    });
    const xPopup = await context.newPage();
    await xPopup.setViewportSize({ width: 340, height: 640 });
    await xPopup.goto(`chrome-extension://${extId}/popup/popup.html?tab=${xTabId}`);
    await xPopup.waitForTimeout(400);
    const xOpen = await xPopup.evaluate(() => ({
      tab: document.querySelector('.site-tab[aria-selected="true"]').textContent,
      x: !document.getElementById('panel-x').hidden,
      ig: document.getElementById('panel-instagram').hidden,
      status: document.getElementById('status').textContent,
    }));
    check('popup opens on the site the tab is on', xOpen.tab === 'X' && xOpen.x && xOpen.ig, JSON.stringify(xOpen));
    check('popup status counts what is hidden on X', /^\d+ things? hidden on this page/.test(xOpen.status), xOpen.status);
    await xPopup.close();

    // Save in One at a Time asks Rot Report's extension; nothing about the
    // save goes on the page. With no Rot Report installed, the site's own
    // bookmark is pressed.
    await worker.evaluate(() => new Promise(done => chrome.storage.sync.get(['enabledFilters'], r => {
      chrome.storage.sync.set({ enabledFilters: Object.assign({}, r.enabledFilters, { xPagedFeed: true }) }, done);
    })));
    await xPage.bringToFront();
    await xPage.waitForSelector('[data-ind-ui="save"]', { timeout: 4000 }).catch(() => {});
    const saveOnX = async () => {
      await xPage.evaluate(() => {
        document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action'));
        document.getElementById('x-bookmark').setAttribute('data-testid', 'bookmark');
        window.__saves = 0;
        document.getElementById('cell-normal').scrollIntoView({ block: 'start' });
      });
      await xPage.waitForTimeout(500);
      await xPage.click('[data-ind-ui="save"]');
      await xPage.waitForTimeout(900);
      return xPage.evaluate(() => ({
        mark: document.getElementById('cell-normal').getAttribute('data-ind-action'),
        presses: window.__saves || 0,
        written: document.querySelectorAll('[data-ind-item-url], [data-rotreport]').length,
        toast: (document.querySelector('[data-ind-ui="toast"]') || {}).textContent || '',
      }));
    };
    const alone = await saveOnX();
    check('without Rot Report, Save presses the site\'s bookmark and says nothing of Rot Report', alone.mark === 'save' && alone.presses === 1 && !/Rot Report/.test(alone.toast), JSON.stringify(alone));
    // Rot Report answers that it kept the post.
    const stubbed = await worker.evaluate(() => {
      self.__sent = [];
      self.__reply = { ok: true };
      const real = chrome.runtime.sendMessage;
      try {
        chrome.runtime.sendMessage = (id, message, callback) => { self.__sent.push({ id, message }); callback(self.__reply); };
      } catch (e) { return false; }
      return chrome.runtime.sendMessage !== real;
    });
    check('the test can stand in for Rot Report', stubbed, '');
    const keptByRot = await saveOnX();
    const sent = await worker.evaluate(() => self.__sent);
    const one = (sent[0] || {}).message || {};
    check('Save hands the post to Rot Report\'s extension and leaves the bookmark alone',
      keptByRot.mark === 'save' && keptByRot.presses === 0 && sent.length === 1 && sent[0].id === 'nhcejipnkmlobheepoiljoggjffamkjp'
      && one.type === 'save' && one.tabId === xTabId && one.platform === 'x' && /^\d+$/.test(one.item_id || '')
      && one.url === `${X}/` + one.url.split('/').slice(3).join('/') && one.url.endsWith('/status/' + one.item_id) && typeof one.at === 'number',
      JSON.stringify({ keptByRot, sent }));
    check('nothing about the save is written on the page', keptByRot.written === 0, String(keptByRot.written));
    await worker.evaluate(() => { self.__sent = []; self.__reply = { ok: false, reason: 'unpaired' }; });
    const refusedByRot = await saveOnX();
    check('when Rot Report is not set up, Save presses the site\'s bookmark and says nothing of Rot Report', refusedByRot.mark === 'save' && refusedByRot.presses === 1 && !/on the site|Rot Report/.test(refusedByRot.toast) && (await worker.evaluate(() => self.__sent.length)) === 1, JSON.stringify(refusedByRot));
    // Rot Report is recording but couldn't take this post: the save still
    // goes to the site, and you are told it did.
    await worker.evaluate(() => { self.__sent = []; self.__reply = { ok: false, reason: 'unknown_item' }; });
    const declinedByRot = await saveOnX();
    check('when Rot Report is recording but can\'t take the post, Save presses the bookmark and says so', declinedByRot.mark === 'save' && declinedByRot.presses === 1 && /Saved on the site(Undo)?$/.test(declinedByRot.toast), JSON.stringify(declinedByRot));

    // Undo on a save Rot Report kept: it is asked to take the same post back.
    await worker.evaluate(() => { self.__sent = []; self.__reply = { ok: true }; });
    await saveOnX();
    const undoShown = await xPage.evaluate(() => !!document.querySelector('[data-ind-ui="toast-action"]'));
    await xPage.click('[data-ind-ui="toast-action"]');
    await xPage.waitForTimeout(900);
    const undone = await xPage.evaluate(() => ({
      mark: document.getElementById('cell-normal').getAttribute('data-ind-action'),
      toast: ((document.querySelector('[data-ind-ui="toast"]') || {}).firstChild || {}).textContent || '',
      presses: window.__saves || 0,
    }));
    const both = (await worker.evaluate(() => self.__sent)).map(m => m.message);
    check('Undo asks Rot Report to take the same post back, and the post is no longer marked saved',
      undoShown && both.length === 2 && both[0].type === 'save' && both[1].type === 'unsave' && both[1].item_id === both[0].item_id && both[1].url === both[0].url
      && both[1].tabId === xTabId && both[1].platform === 'x' && undone.mark === null && undone.presses === 0 && /Save undone/.test(undone.toast), JSON.stringify({ undone, both }));
    // An older Rot Report doesn't know the question and gives no answer.
    await saveOnX();
    await worker.evaluate(() => { self.__reply = undefined; });
    await xPage.click('[data-ind-ui="toast-action"]');
    await xPage.waitForTimeout(900);
    const notUndone = await xPage.evaluate(() => ({
      mark: document.getElementById('cell-normal').getAttribute('data-ind-action'),
      toast: ((document.querySelector('[data-ind-ui="toast"]') || {}).firstChild || {}).textContent || '',
    }));
    check('when Rot Report can\'t take a save back, you are told and the post stays saved', notUndone.mark === 'save' && /Couldn't undo this save/.test(notUndone.toast), JSON.stringify(notUndone));

    // What is handed to Rot Report is a plain https address on the site and
    // an id that looks like one, whatever the page sent.
    const hand = (message, sender) => worker.evaluate(([m, s, tabId]) => new Promise(done => {
      self.__sent = [];
      self.__reply = { ok: true };
      const from = Object.assign({ tab: { id: tabId }, frameId: 0, url: 'https://x.com/home' }, s || {});
      const answered = onPageMessage(Object.assign({ type: 'quiet-feed:save', id: '5', url: 'https://x.com/u/status/5' }, m), from, kept => done({ kept, sent: self.__sent.map(x => x.message) }));
      if (answered !== true) setTimeout(() => done({ kept: 'no answer', sent: self.__sent.map(x => x.message) }), 50);
    }), [message, sender, xTabId]);
    const plain = await hand({ url: 'https://x.com/u/status/5?ref=evil#frag' });
    check('a post\'s address is handed on without what a page added to it', plain.kept === true && plain.sent.length === 1 && plain.sent[0].url === 'https://x.com/u/status/5' && plain.sent[0].item_id === '5', JSON.stringify(plain));
    const odd = [];
    for (const url of ['http://x.com/u/status/5', 'https://x.com:8443/u/status/5', 'https://someone@x.com/u/status/5', 'ftp://x.com/u/status/5', 'https://www.instagram.com/p/abc/', 'https://x.com.evil.example/u/status/5', 'javascript:alert(1)']) odd.push(await hand({ url }));
    for (const id of ['', '<img src=x>', 'a'.repeat(200), 5, null]) odd.push(await hand({ id }));
    odd.push(await hand({}, { url: 'http://x.com/home' }), await hand({}, { url: 'https://x.com:444/home' }), await hand({}, { frameId: 3 }));
    check('an address that is not plain https on the same site, or an id that is no id, is not handed on', odd.every(o => o.kept === false && o.sent.length === 0), JSON.stringify(odd.map(o => [o.kept, o.sent.length])));
    const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
    check('only Rot Report\'s extension may connect to this one, and no web page', JSON.stringify(manifest.externally_connectable) === '{"ids":["nhcejipnkmlobheepoiljoggjffamkjp"]}'
      && (await worker.evaluate(() => ROT_REPORT_ID)) === manifest.externally_connectable.ids[0], JSON.stringify(manifest.externally_connectable));

    // The site's own bookmark, in the ordinary feed: Rot Report saves the post
    // by itself and tells Quiet Feed, which says so on that tab.
    await worker.evaluate(() => new Promise(done => chrome.storage.sync.get(['enabledFilters'], r => {
      chrome.storage.sync.set({ enabledFilters: Object.assign({}, r.enabledFilters, { xPagedFeed: false }) }, done);
    })));
    await xPage.waitForTimeout(3000);
    const tell = (message, from) => worker.evaluate(([m, id]) => new Promise(done => {
      if (onRotReportMessage(m, { id: id || ROT_REPORT_ID }, done) !== true) setTimeout(() => done('ignored'), 50);
    }), [message, from]);
    const said = () => xPage.evaluate(() => {
      const t = document.querySelector('[data-ind-ui="toast"]');
      return { mode: document.documentElement.getAttribute('data-ind-feed-mode'), text: t && t.style.opacity === '1' ? t.textContent : null };
    });
    const stranger = await tell({ type: 'saved', tabId: xTabId, item_id: '1' }, 'a'.repeat(32));
    const nonsense = await tell({ type: 'saved', tabId: 'x', item_id: '1' });
    const noId = await tell({ type: 'saved', tabId: xTabId, item_id: '<b>1</b>' });
    const quiet = await said();
    check('only a proper message from Rot Report shows "Saved to Rot Report"', stranger === 'ignored' && nonsense.ok === false && noId.ok === false && quiet.text === null, JSON.stringify({ stranger, nonsense, noId, quiet }));
    const told = await tell({ type: 'saved', tabId: xTabId, item_id: '1' });
    const shown = await said();
    check('a post Rot Report kept from the site\'s own bookmark is announced in the ordinary feed', told.ok === true && shown.mode === null && shown.text === 'Quiet Feed: Saved to Rot Report', JSON.stringify({ told, shown }));
    const elsewhere = await tell({ type: 'saved', tabId: 99999999, item_id: '1' });
    check('a tab without Quiet Feed is answered with a no', elsewhere.ok === false, JSON.stringify(elsewhere));

    check('no page errors', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('suite crashed', false, e.stack);
  } finally {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
  report.finish('extension');
})();
