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
    check('install writes defaults for every filter', Object.keys(stored.enabledFilters || {}).length === filterCount, JSON.stringify(stored));
    check('install writes the time limit default', stored.filterSettings && stored.filterSettings.dailyLimitMinutes === 30, JSON.stringify(stored.filterSettings));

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
    const headings = await popup.$$eval('.site-heading', els => els.map(e => e.textContent));
    check('popup groups filters by site', headings.join(',') === 'Instagram,X', headings.join(','));
    await popup.screenshot({ path: path.join(OUT, 'popup.png'), fullPage: true });

    // Turning Ads off in the popup updates the open Instagram tab live
    await page.goto(`${IG}/?variant=following`);
    await page.waitForTimeout(500);
    const adsToggle = await popup.$('input[aria-label="Ads"]');
    await adsToggle.evaluate(el => el.click());
    await page.waitForTimeout(600);
    check('popup toggle reveals ads live', (await hidden(page, '#post-sponsored')) === false, 'still hidden');
    await (await popup.$('input[aria-label="Ads"]')).evaluate(el => el.click());
    await page.waitForTimeout(600);
    check('popup keeps the same toggle element', await adsToggle.evaluate(el => el.isConnected), 'list was rebuilt');
    check('popup toggle hides ads again', (await hidden(page, '#post-sponsored')) === true, 'visible');

    // Popup shows what the engine is doing on a tab
    check('popup shows no status off the sites', await popup.$eval('#status', el => el.hidden) &&
      await popup.$eval('#copy-report', el => getComputedStyle(el).display === 'none'), 'status visible');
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
    check('popup status names the site and counts', /^Instagram · \d+ things hidden on this page \| \d+ of 30 minutes used today$/.test(statusText), statusText);
    const fits = await status.evaluate(() => {
      const foot = document.querySelector('footer').getBoundingClientRect();
      const list = document.getElementById('filters-list');
      return document.querySelector('.container').getBoundingClientRect().height <= 600 && foot.bottom <= 600 &&
        list.scrollHeight > list.clientHeight;
    });
    check('popup fits in 600px with the footer on screen', fits, 'popup overflows');
    const adsCount = await status.$eval('input[aria-label="Ads"]', el => {
      const pill = el.closest('.filter-row').querySelector('.filter-count');
      return pill.hidden ? '' : pill.textContent;
    });
    check('popup shows a count beside Ads', adsCount === '2 hidden', adsCount);
    const xCount = await status.$eval('input[aria-label="Trends"]', el => el.closest('.filter-row').querySelector('.filter-count').hidden);
    check('popup shows no counts for the other site', xCount === true, 'count visible');
    await (await status.$('input[aria-label="Ads"]')).evaluate(el => el.click());
    await status.waitForTimeout(900);
    check('popup count clears when the filter is turned off', await status.$eval('input[aria-label="Ads"]',
      el => el.closest('.filter-row').querySelector('.filter-count').hidden), 'count still visible');
    await (await status.$('input[aria-label="Ads"]')).evaluate(el => el.click());
    await status.waitForTimeout(900);
    await status.screenshot({ path: path.join(OUT, 'popup-status.png'), fullPage: true });
    await status.close();

    // Minutes picker writes the setting, and the stop screen uses it
    await popup.selectOption('.filter-setting select', '15');
    await popup.waitForTimeout(300);
    const after = await worker.evaluate(() => new Promise(r => chrome.storage.sync.get('filterSettings', r)));
    check('minutes picker saves', after.filterSettings.dailyLimitMinutes === 15, JSON.stringify(after));
    await page.evaluate(() => {
      const d = new Date();
      const pad = n => (n < 10 ? '0' : '') + n;
      const date = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      localStorage.setItem('ind-usage-v1', JSON.stringify({ date, seconds: 16 * 60, extraMinutes: 0 }));
    });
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
    const xHeadings = await xPopup.$$eval('.site-heading', els => els.map(e => e.textContent));
    check('popup lists the open site first', xHeadings.join(',') === 'X,Instagram', xHeadings.join(','));
    const xStatus = await xPopup.$eval('#status', el => el.textContent);
    check('popup status names X', xStatus.startsWith('X · '), xStatus);
    await xPopup.close();

    check('no page errors', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('suite crashed', false, e.stack);
  } finally {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
  report.finish('extension');
})();
