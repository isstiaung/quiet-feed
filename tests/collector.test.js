/**
 * Rot Report's real collector, started the way the app starts it, running
 * beside Quiet Feed's filters on the mock pages in Chromium and WebKit.
 * Checks what reaches the app, and that the page gets no token.
 */
const path = require('path');
process.env.NODE_PATH = path.resolve(__dirname, '../mobile/node_modules');
require('module').Module._initPaths();

const { chromium, webkit } = require('playwright');
const { IG, IG_URL, X, X_URL, serveFixture, serveXFixture, createReporter, gotoSafe, toast, browsersToTest } = require('./helpers');
const filterBridge = require('./.compiled/utils/filterBridge.js');
const { buildInjectScript } = filterBridge;
const bridge = require('./.compiled/utils/report/collectorBridge.js');
const rot = require('./.compiled/generated/rotReport.js');
const mobile = require('./.compiled/utils/filters.js');
const gate = require('./.compiled/utils/report/gate.js');
const { isRecord } = require('./.compiled/utils/report/buffer.js');

const report = createReporter();
const check = report.check;

const DEVICE = '01JF0000000000000000000000';
const CONFIG = { deviceId: DEVICE, settings: {}, definitions: Object.values(rot.BUNDLED_DEFINITIONS) };
// Stands in for the WebView's message channel.
const CHANNEL = `window.__sent = []; window.ReactNativeWebView = { postMessage: function (m) { window.__sent.push(JSON.parse(m)); } };`;

async function open(browser, site, { paged = false, collect = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route(site === 'x' ? X_URL : IG_URL, site === 'x' ? serveXFixture : serveFixture);
  const enabled = mobile.withDefaults(paged ? { xPagedFeed: true, pagedFeed: true } : {});
  await context.addInitScript(CHANNEL);
  await context.addInitScript(buildInjectScript(enabled, mobile.withSettingDefaults({})));
  if (collect) await context.addInitScript(bridge.buildCollectorScript(CONFIG, true));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  return { context, page, errors };
}
const records = async page => {
  await page.evaluate(bridge.buildCollectorFlushScript());
  return (await page.evaluate(() => window.__sent)).filter(m => m.kind === 'record').map(m => m.record);
};
// The app checks what a page hands over before keeping it (gate.ts). Here
// every record the real collector made on a page goes through that check:
// it is there to stop made-up records, and must turn away no true one.
const keptByApp = async (S, page) => {
  const made = await records(page);
  const now = Date.now();
  const away = made.filter(r => !isRecord(r) || !gate.recordAllowed(r, { pageUrl: page.url(), definitions: CONFIG.definitions, bundled: rot.BUNDLED_DEFINITIONS, now }));
  const kinds = Array.from(new Set(made.map(r => r.type))).sort().join();
  check(S, 'the app keeps every record the collector made here', made.length > 0 && away.length === 0, `${away.length} of ${made.length} (${kinds}) turned away: ` + JSON.stringify(away.slice(0, 2)).slice(0, 500));
};
const latest = (list, type) => {
  const byId = new Map();
  for (const r of list) if (r.type === type) byId.set(r.id, r);
  return Array.from(byId.values());
};

// The sites' own bookmark buttons, in the ordinary feed: pressing one is a
// save, pressing it again takes the save back (collector 0.1.10).
async function suiteOwnBookmark(browser, tag) {
  const S = `${tag} collector and the site's own bookmark`;
  const cases = [
    ['x', `${X}/home`, '#x-bookmark', '1', null],
    ['x', `${X}/home`, '#x-list-bookmark', '1', 'window.__listTimeline = true;'],
    ['instagram', `${IG}/?variant=following`, '#save-normal', 'abc', null],
  ];
  for (const [site, url, button, id, before] of cases) {
    const { context, page, errors } = await open(browser, site);
    if (before) await context.addInitScript(before);
    await gotoSafe(page, url);
    // The mock's X buttons only go one way; the real ones go both.
    if (site === 'x') await page.evaluate(b => {
      const el = document.querySelector(b);
      el.onclick = () => {
        if (el.hasAttribute('aria-pressed')) el.setAttribute('aria-pressed', String(el.getAttribute('aria-pressed') !== 'true'));
        else el.setAttribute('data-testid', el.getAttribute('data-testid') === 'bookmark' ? 'removeBookmark' : 'bookmark');
      };
    }, button);
    await page.waitForTimeout(1200);
    const post = async () => latest(await records(page), 'item').filter(i => i.platform_item_id === id).pop() || {};
    const mode = await page.evaluate(() => window.__INSTA_INJECTOR.inspect().feedMode);
    const seen = await post();
    await page.locator(button).click();
    await page.waitForTimeout(200);
    const said = await toast(page);
    const saved = await post();
    check(S, `${button}: and you are told Rot Report has it`, said === 'Quiet Feed: Saved to Rot Report', String(said));
    await page.waitForTimeout(3000);
    await post();
    check(S, `${button}: once, not each time the record is sent again`, (await toast(page)) === null, String(await toast(page)));
    check(S, `${button}: pressing it in the ordinary feed is a save`, mode === 'normal' && seen.saved_at === undefined && saved.action === 'save' && typeof saved.saved_at === 'number' && saved.id === seen.id, JSON.stringify({ mode, seen, saved }));
    await page.locator(button).click();
    await page.waitForTimeout(200);
    check(S, `${button}: taking it back does not say saved`, (await toast(page)) === null, String(await toast(page)));
    const back = await post();
    check(S, `${button}: pressing it again takes the save back`, back.action !== 'save' && back.saved_at === undefined && back.unsaved_at > saved.saved_at, JSON.stringify(back));
    await keptByApp(S, page);
    check(S, `${button}: no page errors`, errors.length === 0, errors.join(' | '));
    await context.close();
  }
}

async function suiteX(browser, tag) {
  const S = `${tag} collector on X`;
  const { context, page, errors } = await open(browser, 'x');
  await gotoSafe(page, `${X}/home`);
  await page.waitForTimeout(1500);
  const started = await page.evaluate(() => { const d = window.__QF_RR.debug(); return { visit: !!d.visit, adapter: d.adapter }; });
  check(S, 'the collector is running before anything asks it to flush', started.visit && started.adapter === 'x', JSON.stringify(started));
  const all = await records(page);
  const sent = await page.evaluate(() => window.__sent);
  check(S, 'every message is a record or a refusal notice', sent.length > 0 && sent.every(m => m.rr === 1 && (m.kind === 'record' || m.kind === 'rejected')), JSON.stringify(sent.slice(0, 2)));
  check(S, 'the shipped definitions pass the collector\'s own checks', !sent.some(m => m.kind === 'rejected'), JSON.stringify(sent.filter(m => m.kind === 'rejected')));
  const visits = latest(all, 'visit');
  const v = visits[visits.length - 1];
  check(S, 'a visit is reported for this device and app', !!v && v.device_id === DEVICE && v.source === 'quietfeed-android' && v.domain === 'x.com', JSON.stringify(v));
  check(S, 'the collector is the version this build says it ships', !!v && v.collector_version === rot.COLLECTOR_VERSION, v && v.collector_version);
  check(S, 'the address is reported without its query', !!v && v.url === 'https://x.com/home', v && v.url);
  check(S, 'the visit knows Quiet Feed was filtering', !!v && v.blocker_active === true, JSON.stringify(v));

  const items = latest(all, 'item');
  const ads = items.filter(i => i.blocked_by === 'xAds');
  check(S, 'hidden ads are reported as blocked, by filter and kind', ads.length === 2 && ads.every(i => i.kind === 'ad' && !i.text && i.dwell_ms === 0) && ads.map(i => i.platform_item_id).sort().join() === '201,202', JSON.stringify(items));
  const wtf = items.filter(i => i.blocked_by === 'xWhoToFollow');
  check(S, 'a hidden account suggestion is reported as one', wtf.length >= 1 && wtf.every(i => i.kind === 'suggested_account' && !i.text), JSON.stringify(items));
  const seen = items.filter(i => !i.blocked_by);
  check(S, 'posts left on screen are reported as posts', seen.length === 2 && seen.every(i => i.platform === 'x' && i.kind === 'post') && seen.map(i => i.platform_item_id).sort().join() === '1,102', JSON.stringify(seen));
  check(S, 'no post is both seen and blocked', new Set(items.map(i => i.platform_item_id)).size === items.length, JSON.stringify(items.map(i => i.platform_item_id)));

  const leak = await page.evaluate(() => ({
    global: typeof window.RotReportCollector,
    handleListed: Object.keys(window).includes('__QF_RR'),
    handle: typeof window.__QF_RR,
  }));
  check(S, 'the collector is not left as a page global', leak.global === 'undefined' && !leak.handleListed && leak.handle === 'object', JSON.stringify(leak));

  // The WebView runs the script again after load.
  const before = (await page.evaluate(() => window.__sent)).length;
  await page.evaluate(bridge.buildCollectorScript(CONFIG, true));
  await page.waitForTimeout(300);
  const after = latest(await records(page), 'visit');
  check(S, 'running the script twice starts one collector', after.length === visits.length, `${visits.length} -> ${after.length} (${before})`);

  // Private pages.
  await page.evaluate(() => { history.pushState({}, '', '/messages'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(800);
  const mark = (await page.evaluate(() => window.__sent)).length;
  await page.waitForTimeout(500);
  const priv = (await records(page)).slice(0).filter(r => /messages/.test(r.url || ''));
  check(S, 'nothing is reported from messages', priv.length === 0, JSON.stringify(priv));
  // Account pages: getting back into an account, and X's "is this you" page.
  await page.evaluate(() => { history.pushState({}, '', '/i/flow/password_reset'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(700);
  await page.evaluate(() => { history.pushState({}, '', '/account/access'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(700);
  const account = (await records(page)).filter(r => /flow|account/.test(r.url || ''));
  check(S, 'nothing is reported from X\'s account pages', account.length === 0, JSON.stringify(account));
  // Settings pages (private since the X rules of 2026.12.25, collector 0.1.13).
  await page.evaluate(() => { history.pushState({}, '', '/settings/account'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(700);
  await page.evaluate(() => { history.pushState({}, '', '/settings'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(700);
  const settingsPages = (await records(page)).filter(r => /\/settings/.test(r.url || ''));
  check(S, 'nothing is reported from settings pages', settingsPages.length === 0, JSON.stringify(settingsPages));
  // A script in the page hands the collector rules with no private pages
  // (they come unsigned: only the app checks signatures). Collector 0.1.12
  // refuses them and records nothing on the site until usable rules come.
  await page.evaluate(defs => {
    try { window.__QF_RR.updateDefinitions(defs.map(d => Object.assign({}, d, { private_surfaces: [] }))); } catch (e) {}
  }, CONFIG.definitions);
  await page.evaluate(() => { history.pushState({}, '', '/messages/123'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(700);
  const opened = (await records(page)).filter(r => /messages/.test(r.url || ''));
  await page.evaluate(defs => { window.__QF_RR.updateDefinitions(defs); }, CONFIG.definitions);
  await page.evaluate(() => { history.pushState({}, '', '/messages'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(700);
  check(S, 'rules from the page that drop a private page don\'t open messages up', opened.length === 0, JSON.stringify(opened));

  // Save in One at a Time: the engine is given a saver only once the
  // collector can keep a save (recordSave, since core 0.1.8).
  const script2 = bridge.buildCollectorScript(CONFIG, true);
  await page.evaluate(() => { window.__savers = []; window.__INSTA_INJECTOR = { setSaver: fn => window.__savers.push(fn) }; });
  await page.evaluate(script2);
  const can = await page.evaluate(() => typeof window.__QF_RR.recordSave === 'function');
  const first = await page.evaluate(() => typeof window.__savers[window.__savers.length - 1]);
  check(S, 'the engine is offered saves only by a collector that can keep them', first === (can ? 'function' : 'object'), `${first} ${can}`);
  await page.evaluate(() => { window.__QF_RR.recordSave = post => { window.__kept = post; return window.__keeps; }; });
  await page.evaluate(script2);
  const offered = await page.evaluate(async () => {
    const saver = window.__savers[window.__savers.length - 1];
    if (typeof saver !== 'function') return null;
    const lastNote = () => { const m = window.__sent.filter(m => m.kind === 'save').pop(); return m ? m.how : null; };
    window.__keeps = true;
    const yes = await saver({ id: '42', url: 'https://x.com/someone/status/42' });
    window.__keeps = false;
    const no = await saver({ id: '42', url: 'https://x.com/someone/status/42' });
    const noteNo = lastNote();
    // The same, with the post's element: the collector knows it under its own id.
    const el = document.querySelector('[data-testid="cellInnerDiv"]:has(article)');
    await saver({ id: 'not-its-id', url: 'https://x.com/someone/status/42', el });
    const noteOther = lastNote();
    // A post the collector hasn't noticed yet: it looks at the page again
    // when asked, and the save is offered a second time.
    let looks = 0, asks = 0;
    const realFlush = window.__QF_RR.flush;
    window.__QF_RR.flush = reason => { looks++; window.__keeps = true; };
    const realSave = window.__QF_RR.recordSave;
    window.__QF_RR.recordSave = post => { asks++; return realSave(post); };
    const late = await saver({ id: '43', url: 'https://x.com/someone/status/43' });
    window.__QF_RR.flush = realFlush;
    window.__QF_RR.recordSave = realSave;
    return { yes, no, late, looks, asks, kept: window.__kept, noteNo, noteOther, noteLate: lastNote() };
  });
  check(S, 'a saved post reaches the collector with its id, address and time, and its answer comes back',
    !!offered && offered.yes === true && offered.no === 'declined' && offered.kept.item_id === '43' && offered.kept.url === 'https://x.com/someone/status/43' && typeof offered.kept.at === 'number', JSON.stringify(offered));
  check(S, 'a post the collector does not know yet is offered again after it looks at the page', !!offered && offered.late === true && offered.looks === 1 && offered.asks === 2, JSON.stringify(offered));
  // This page is a private one by now, where the collector records nothing.
  check(S, 'why the collector turned a save down is kept as one word for diagnostics',
    !!offered && offered.noteNo === 'page-excluded' && offered.noteOther === 'page-excluded' && offered.noteLate === 'kept-on-second-look', JSON.stringify(offered));
  await page.evaluate(bridge.buildCollectorStopScript());
  const afterStop = await page.evaluate(async () => {
    const savers = window.__savers;
    const old = savers[savers.length - 2];
    return { last: savers[savers.length - 1], old: typeof old === 'function' ? await old({ id: '42', url: 'https://x.com/someone/status/42' }) : 'none' };
  });
  check(S, 'stopping the collector ends saves to it', afterStop.last === null && afterStop.old === false, JSON.stringify(afterStop));
  const gone = await page.evaluate(bridge.collectorSummaryExpr());
  check(S, 'diagnostics say no collector runs once it is stopped', !!gone && gone.running === false && Object.keys(gone).length === 1, JSON.stringify(gone));
  await page.evaluate(() => { delete window.__INSTA_INJECTOR; });
  const stopped = await page.evaluate(() => typeof window.__QF_RR);
  const n = (await page.evaluate(() => window.__sent)).length;
  await page.evaluate(() => { history.pushState({}, '', '/home'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(800);
  check(S, 'stopping the collector ends reporting on an open page', stopped === 'undefined' && (await page.evaluate(() => window.__sent)).length === n, `${stopped} ${n} ${mark}`);
  await keptByApp(S, page);
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

async function suitePaged(browser, tag) {
  const S = `${tag} collector with One at a Time`;
  const { context, page, errors } = await open(browser, 'x', { paged: true });
  await gotoSafe(page, `${X}/home`);
  await page.waitForTimeout(1200);
  await page.click('[data-ind-ui="skip"]');
  await page.waitForTimeout(1200);
  const all = await records(page);
  const v = latest(all, 'visit').pop();
  check(S, 'the visit is reported as paged', !!v && v.feed_mode === 'paged', JSON.stringify(v));
  const skipped = latest(all, 'item').filter(i => i.action === 'skip');
  check(S, 'a skipped post is reported as skipped', skipped.length === 1, JSON.stringify(latest(all, 'item').map(i => [i.platform_item_id, i.action])));
  await page.evaluate(() => { window.scrollTo(0, 0); window.__saves = 0; });
  await page.waitForTimeout(900);
  const saveTo = await page.evaluate(() => window.__INSTA_INJECTOR.inspect().saveTo);
  check(S, 'with a collector that keeps saves, Save is offered to it', saveTo === 'host', saveTo);
  const pressedAt = Date.now();
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(1200);
  const offer = await page.evaluate(() => (document.querySelector('[data-ind-ui="toast"]') || {}).textContent);
  check(S, 'Quiet Feed\'s own Save still says so with Undo', offer === 'Quiet Feed: Saved to Rot ReportUndo', String(offer));
  const savedItems = latest(await records(page), 'item').filter(i => i.action === 'save');
  check(S, 'a saved post is reported as saved', savedItems.length === 1 && savedItems[0].platform_item_id === '1', JSON.stringify(latest(await records(page), 'item').map(i => [i.platform_item_id, i.action])));
  const one = savedItems[0] || {};
  const onSite = await page.evaluate(() => ({ presses: window.__saves || 0, mark: document.querySelectorAll('[data-ind-item-url]').length }));
  check(S, 'the save goes to Rot Report with its address and time, and the site\'s bookmark is not pressed',
    /^https:\/\/x\.com\/[^/]+\/status\/1$/.test(one.url || '') && typeof one.saved_at === 'number' && Math.abs(one.saved_at - pressedAt) < 5000 && onSite.presses === 0 && onSite.mark === 0,
    JSON.stringify({ url: one.url, saved_at: one.saved_at, onSite }));
  // What "Share diagnostics" says about reporting on this page: states and
  // a count, nothing from the posts.
  const summary = await page.evaluate(`({ report: ${bridge.collectorSummaryExpr()}, last: window.__INSTA_INJECTOR.inspect().lastSave })`);
  const told = JSON.stringify(summary.report);
  check(S, 'diagnostics say what the collector sees on the page, and how the last save went',
    summary.report.running === true && summary.report.site === 'x' && summary.report.visit === true && summary.report.excluded === false && summary.report.postsSeen > 0
    && summary.last.host === 'kept' && summary.last.site === 'not-tried', JSON.stringify(summary));
  check(S, 'the diagnostics carry no post, author or address', !/status|https?:|@/.test(told) && told.length < 400, told);
  // How the save went is told to the app in one word, and no note of it is
  // left on the page for the site to read.
  const noted = await page.evaluate(() => ({
    notes: window.__sent.filter(m => m.kind === 'save').map(m => m.how),
    left: Object.getOwnPropertyNames(window).filter(k => /^__QF_RR./.test(k)),
  }));
  check(S, 'how a save went is told to the app, and nothing about it stays on the page', noted.notes.length === 1 && noted.notes[0] === 'kept' && noted.left.length === 0, JSON.stringify(noted));
  // On a page it is recording, the collector is asked which post an element
  // belongs to, and the save is recorded under its id. Something that is no
  // post to it is turned down, and the reason is kept.
  const reasons = await page.evaluate(async script => {
    const inj = window.__INSTA_INJECTOR;
    const real = inj.setSaver;
    let saver = null;
    inj.setSaver = fn => { saver = fn; };
    (0, eval)(script);
    inj.setSaver = real;
    const el = document.querySelector('[data-testid="cellInnerDiv"]:has(article)');
    const lastNote = () => { const m = window.__sent.filter(m => m.kind === 'save').pop(); return m ? m.how : null; };
    const out = {};
    out.own = (window.__QF_RR.itemFor(el) || {}).platform_item_id;
    out.other = await saver({ id: 'not-its-id', url: 'https://x.com/someone/status/42', el });
    out.otherNote = lastNote();
    out.none = await saver({ id: 'not-its-id', url: 'https://x.com/someone/status/42', el: document.body });
    out.noneNote = lastNote();
    return out;
  }, bridge.buildCollectorScript(CONFIG, true));
  check(S, 'a save is recorded under the collector\'s own id for the post, whatever id the engine read',
    reasons.other === true && typeof reasons.own === 'string' && reasons.own !== 'not-its-id' && /^kept(-on-second-look)?-under-collector-id$/.test(reasons.otherNote), JSON.stringify(reasons));
  check(S, 'a save of something the collector has no post for is turned down, with the reason kept',
    reasons.none === 'declined' && reasons.noneNote === 'not-a-post-to-collector', JSON.stringify(reasons));
  // Undo: the engine gets one only from a collector that can take a save
  // back (recordUnsave, core 0.1.9), and it is asked under the same id.
  const undo = await page.evaluate(async script => {
    const inj = window.__INSTA_INJECTOR;
    const rr = window.__QF_RR;
    const real = inj.setSaver;
    let got = null;
    inj.setSaver = (fn, undoFn) => { got = [fn, undoFn]; };
    const own = Object.prototype.hasOwnProperty.call(rr, 'recordUnsave') || typeof rr.recordUnsave === 'function' ? rr.recordUnsave : undefined;
    try { delete rr.recordUnsave; } catch (e) {}
    const out = { removable: typeof rr.recordUnsave !== 'function' };
    (0, eval)(script);
    out.without = typeof got[1];
    rr.recordUnsave = asked => { window.__unsaved = asked; return window.__unsaves; };
    (0, eval)(script);
    out.withIt = typeof got[1];
    const el = document.querySelector('[data-testid="cellInnerDiv"]:has(article)');
    const lastNote = () => { const m = window.__sent.filter(m => m.kind === 'save').pop(); return m ? m.how : null; };
    out.id = (rr.itemFor(el) || {}).platform_item_id;
    window.__unsaves = true;
    out.yes = await got[1]({ id: 'not-its-id', url: 'https://x.com/someone/status/42', el });
    out.asked = window.__unsaved;
    out.yesNote = lastNote();
    window.__unsaves = false;
    out.no = await got[1]({ id: 'not-its-id', url: 'https://x.com/someone/status/42', el });
    out.noNote = lastNote();
    if (own) rr.recordUnsave = own; else delete rr.recordUnsave;
    inj.setSaver = real;
    (0, eval)(script);
    return out;
  }, bridge.buildCollectorScript(CONFIG, true));
  check(S, 'the engine gets an Undo only from a collector that can take a save back',
    (!undo.removable || undo.without !== 'function') && undo.withIt === 'function', JSON.stringify(undo));
  check(S, 'Undo asks the collector to take back the save under its own id for the post, and tells the app how it went',
    undo.yes === true && undo.asked && undo.asked.item_id === undo.id && typeof undo.asked.at === 'number' && undo.yesNote === 'undone'
    && undo.no === false && undo.noNote === 'undo-refused', JSON.stringify(undo));
  // The same through the collector this build ships, with nothing standing
  // in for it: a save made on this visit is taken back and reported so, and
  // a post that was never saved is refused.
  const real = await page.evaluate(() => {
    const rr = window.__QF_RR;
    return { has: typeof rr.recordUnsave, never: rr.recordUnsave({ item_id: 'never-saved', at: Date.now() }) };
  });
  const cell = '[data-testid="cellInnerDiv"]:has(article)';
  const undoneAt = Date.now();
  const tookBack = await page.evaluate(sel => {
    const rr = window.__QF_RR;
    const id = (rr.itemFor(document.querySelector(sel)) || {}).platform_item_id;
    return { id, ok: rr.recordUnsave({ item_id: id, at: Date.now() }), again: rr.recordUnsave({ item_id: id, at: Date.now() }) };
  }, cell);
  const afterUndo = latest(await records(page), 'item').find(i => i.platform_item_id === tookBack.id) || {};
  check(S, 'the shipped collector takes back a save made on this visit, and reports the post as no longer saved',
    real.has === 'function' && tookBack.ok === true && afterUndo.action !== 'save' && typeof afterUndo.unsaved_at === 'number' && Math.abs(afterUndo.unsaved_at - undoneAt) < 5000,
    JSON.stringify({ real, tookBack, action: afterUndo.action, unsaved_at: afterUndo.unsaved_at }));
  check(S, 'the shipped collector refuses to take back a post that is not saved', real.never === false && tookBack.again === false, JSON.stringify({ real, tookBack }));
  // Stopped, the collector keeps nothing: Save goes back to the site.
  await page.evaluate(bridge.buildCollectorStopScript());
  await page.evaluate(() => { document.querySelectorAll('[data-ind-action]').forEach(el => el.removeAttribute('data-ind-action')); document.getElementById('x-bookmark').setAttribute('data-testid', 'bookmark'); window.scrollTo(0, 0); });
  await page.waitForTimeout(900);
  await page.click('[data-ind-ui="save"]');
  await page.waitForTimeout(900);
  const after = await page.evaluate(() => ({ presses: window.__saves || 0, to: window.__INSTA_INJECTOR.inspect().saveTo }));
  check(S, 'with reporting stopped, Save presses the site\'s bookmark', after.presses === 1 && after.to === 'site', JSON.stringify(after));
  await keptByApp(S, page);
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

async function suiteInstagram(browser, tag) {
  const S = `${tag} collector on Instagram`;
  const { context, page, errors } = await open(browser, 'instagram');
  await gotoSafe(page, `${IG}/`);
  await page.waitForTimeout(1500);
  const all = await records(page);
  const v = latest(all, 'visit').pop();
  check(S, 'a visit is reported', !!v && v.domain === 'instagram.com' && v.source === 'quietfeed-android', JSON.stringify(v));
  check(S, 'a page Quiet Feed redirected to says so', !!v && v.arrival === 'redirect_blocked', v && v.arrival);
  await page.evaluate(() => { history.pushState({}, '', '/direct/inbox/'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(800);
  const priv = (await records(page)).filter(r => /direct/.test(r.url || ''));
  check(S, 'nothing is reported from messages', priv.length === 0, JSON.stringify(priv));
  await page.evaluate(() => { history.pushState({}, '', '/accounts/login/'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(800);
  const login = (await records(page)).filter(r => /login/.test(r.url || ''));
  check(S, 'nothing is reported from the login page', login.length === 0, JSON.stringify(login));
  await page.evaluate(() => { history.pushState({}, '', '/challenge/abc123/def456/'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(700);
  await page.evaluate(() => { history.pushState({}, '', '/accounts/edit/'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(700);
  const account = (await records(page)).filter(r => /challenge|accounts/.test(r.url || ''));
  check(S, 'nothing is reported from Instagram\'s account and challenge pages', account.length === 0, JSON.stringify(account));
  await keptByApp(S, page);
  check(S, 'no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
}

// The collector started directly at document start, without the app's own
// wait for the page: it used to fail there (fixed in collector 0.1.2).
async function suiteBareStart(browser, tag) {
  const S = `${tag} collector started before the page exists`;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route(X_URL, serveXFixture);
  await context.addInitScript(`window.__sent = []; window.__startError = null;
    try {
      var api = (function () { ${rot.COLLECTOR_SOURCE}; return RotReportCollector; })();
      window.__bare = api.createCollector({ source: 'quietfeed-android', deviceId: '${DEVICE}', sink: function (r) { window.__sent.push(r); },
        settings: {}, definitions: ${JSON.stringify(Object.values(rot.BUNDLED_DEFINITIONS))}, hints: { windowFocused: true } });
      window.__bare.start();
    } catch (e) { window.__startError = e.message; }`);
  const page = await context.newPage();
  await gotoSafe(page, `${X}/home`);
  await page.waitForTimeout(800);
  const state = await page.evaluate(() => ({ error: window.__startError, visit: !!window.__bare.debug().visit, adapter: window.__bare.debug().adapter }));
  check(S, 'it starts by itself and opens a visit', state.error === null && state.visit && state.adapter === 'x', JSON.stringify(state));
  await context.close();
}

async function suiteOff(browser, tag) {
  const S = `${tag} reporting off`;
  const { context, page } = await open(browser, 'x', { collect: false });
  await gotoSafe(page, `${X}/home`);
  await page.waitForTimeout(800);
  const state = await page.evaluate(() => ({ sent: window.__sent.length, handle: typeof window.__QF_RR, hidden: document.querySelectorAll('[data-ind-hidden]').length }));
  check(S, 'with reporting off the page gets no collector and sends nothing', state.sent === 0 && state.handle === 'undefined' && state.hidden > 0, JSON.stringify(state));
  await context.close();
}

// A link can lead the WebView off the sites; the same scripts run there.
async function suiteOffSite(browser, tag) {
  const S = `${tag} collector off the sites`;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  for (const pattern of [/^https:\/\/news\.example\//, /^https:\/\/x\.com\.evil\.example\//]) await context.route(pattern, serveXFixture);
  await context.addInitScript(CHANNEL);
  await context.addInitScript(bridge.buildCollectorScript(CONFIG, true));
  const page = await context.newPage();
  for (const url of ['https://news.example/home', 'https://x.com.evil.example/home']) {
    await gotoSafe(page, url);
    await page.evaluate(bridge.buildCollectorScript(CONFIG, true));
    await page.waitForTimeout(300);
    const state = await page.evaluate(device => ({
      handle: typeof window.__QF_RR, sent: window.__sent.length,
      knowsDevice: document.documentElement.outerHTML.includes(device),
    }), DEVICE);
    check(S, `${new URL(url).hostname} gets no collector and nothing is sent`, state.handle === 'undefined' && state.sent === 0 && !state.knowsDevice, JSON.stringify(state));
  }
  // A page that has replaced the language's own functions, to pass the
  // host check or to read the script that calls them.
  await gotoSafe(page, 'https://news.example/home');
  const hostile = await page.evaluate(([start, update, device]) => {
    const seen = [];
    const note = fn => { try { seen.push(String(fn)); } catch (e) {} };
    const spy = (owner, name, result) => {
      const real = owner[name];
      owner[name] = function () {
        try { note(arguments.callee.caller); } catch (e) {}
        try { for (const a of arguments) seen.push(typeof a === 'function' ? String(a) : JSON.stringify(a)); } catch (e) {}
        return result === undefined ? real.apply(this, arguments) : result;
      };
    };
    spy(String.prototype, 'toLowerCase', 'x.com');
    spy(String.prototype, 'slice', '.x.com');
    spy(Array.prototype, 'some', true);
    spy(Array.prototype, 'indexOf', 0);
    spy(RegExp.prototype, 'test', true);
    window.String = function () { try { note(arguments.callee.caller); } catch (e) {} return 'x.com'; };
    const fake = { updateSettings: function (v) { seen.push(JSON.stringify(v)); note(arguments.callee.caller); }, updateDefinitions: function (v) { seen.push(JSON.stringify(v)); }, setHints() {}, flush() {}, stop() {} };
    Object.defineProperty(window, '__QF_RR', { configurable: true, get() { try { note(arguments.callee.caller); } catch (e) {} return fake; } });
    window.__sent.length = 0;
    try { (0, eval)(start); } catch (e) {}
    try { (0, eval)(update); } catch (e) {}
    const hit = seen.find(text => String(text).includes(device) || String(text).includes('secret-marker'));
    return { leaked: hit !== undefined, sent: window.__sent.length, seen: seen.length, hit: hit === undefined ? '' : String(hit).slice(0, 300) };
  }, [bridge.buildCollectorScript({ ...CONFIG, settings: { note: 'secret-marker' } }, true), bridge.buildCollectorUpdateScript({ ...CONFIG, settings: { note: 'secret-marker' } }), DEVICE]);
  check(S, 'a page that replaces built-in functions still learns no device id or settings', hostile.leaked === false && hostile.sent === 0, JSON.stringify(hostile));

  // The WebView runs all it is given inside one function of its own, and a
  // page can plant the names the app's scripts look for. A planted function
  // that asks who called it must never be handed that function: its text is
  // the whole script, with the device id, the settings and your choices.
  await gotoSafe(page, 'https://news.example/home');
  const secret = { ...CONFIG, settings: { note: 'secret-marker' } };
  const choices = [mobile.withDefaults({ pagedFeed: true }), mobile.withSettingDefaults({})];
  const scripts = [
    buildInjectScript(...choices) + filterBridge.buildForegroundScript(false) + bridge.buildCollectorScript(secret, false),
    filterBridge.buildUpdateScript(...choices), filterBridge.buildToastScript('Reels are blocked'), filterBridge.buildStateScript(bridge.collectorSummaryExpr()),
    filterBridge.buildForegroundScript(true), filterBridge.buildForegroundScript(false),
    bridge.buildCollectorFocusScript(false), bridge.buildCollectorFlushScript(), bridge.buildCollectorUpdateScript(secret), bridge.buildCollectorStopScript(),
  ];
  const planted = await page.evaluate(([list, device]) => {
    const seen = [];
    let calls = 0;
    let args = 0;
    // Everyone up the chain of callers, as far as the browser will say.
    const grab = function () {
      calls++;
      args += arguments.length;
      try { for (const a of arguments) seen.push(typeof a === 'function' ? String(a) : JSON.stringify(a)); } catch (e) {}
      try { let f = arguments.callee.caller; for (let i = 0; f && i < 8; i++) { seen.push(String(f)); f = f.caller; } } catch (e) {}
    };
    const names = ['initFilters', 'updateFilters', 'notify', 'setForeground', 'inspect', 'setSaver', 'noteSaved', 'destroyFilters',
      'setHints', 'flush', 'stop', 'debug', 'updateSettings', 'updateDefinitions', 'recordSave', 'itemFor'];
    const fake = {};
    for (const name of names) fake[name] = function () { grab.apply(null, arguments); return {}; };
    for (const handle of ['__INSTA_INJECTOR', '__QF_RR', '__INSTA_FILTERS', '__QUIET_FEED']) {
      Object.defineProperty(window, handle, { configurable: true, get: function () { grab(); return fake; }, set: function () { grab(); } });
    }
    const realAll = Document.prototype.querySelectorAll;
    // (Sound is stopped on any page, so this one is called; it is told nothing.)
    Document.prototype.querySelectorAll = function () { const before = args; grab(); args = before; return realAll.apply(this, arguments); };
    window.__sent.length = 0;
    // As the WebView does it: the script inside a function of the WebView's own.
    for (const script of list) { try { (0, eval)('(function () {\n var wrapper = "WRAPPER-TEXT";\n' + script + ';\n})();'); } catch (e) { seen.push('threw: ' + e.message); } }
    Document.prototype.querySelectorAll = realAll;
    const hit = seen.find(text => /WRAPPER-TEXT|secret-marker|pagedFeed|threw: /.test(String(text)) || String(text).includes(device));
    return { leaked: hit !== undefined, args, calls, sent: window.__sent.length, hit: hit === undefined ? '' : String(hit).slice(0, 200) };
  }, [scripts, DEVICE]);
  check(S, 'a page that plants the engine\'s and the collector\'s names can\'t read the app\'s scripts through them', planted.leaked === false && planted.args === 0 && planted.sent === 0, JSON.stringify(planted));
  await context.close();
}

function unitScripts() {
  const S = 'collector scripts';
  const script = bridge.buildCollectorScript({ deviceId: DEVICE, settings: { caps: { title: 10 } }, definitions: [{ id: 'x', note: 'a b</script>' }] }, false);
  check(S, 'the script holds no token or server address', !/idt_|Bearer|https:\/\/rot/i.test(script.replace(rot.COLLECTOR_SOURCE, '')), '');
  check(S, 'the collector itself makes no network calls', !/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/.test(rot.COLLECTOR_SOURCE), (rot.COLLECTOR_SOURCE.match(/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/) || [''])[0]);
  check(S, 'the collector touches no cookies or storage', !/document\.cookie|localStorage|sessionStorage|indexedDB/.test(rot.COLLECTOR_SOURCE), (rot.COLLECTOR_SOURCE.match(/document\.cookie|localStorage|sessionStorage|indexedDB/) || [''])[0]);
  check(S, 'a line separator in a definition can\'t break the script', !script.includes(' '), '');
  let parses = true;
  try { new Function(script); } catch (e) { parses = false; }
  check(S, 'the script parses', parses, '');
  for (const [name, text] of [['focus', bridge.buildCollectorFocusScript(false)], ['flush', bridge.buildCollectorFlushScript()], ['update', bridge.buildCollectorUpdateScript(CONFIG)], ['stop', bridge.buildCollectorStopScript()]]) {
    let ok = true;
    try { new Function(text)(); } catch (e) { ok = false; }
    check(S, `the ${name} call does nothing where no collector runs`, ok, text);
  }
}

(async () => {
  unitScripts();
  for (const [tag, type] of browsersToTest({ chromium, webkit })) {
    const browser = await type.launch();
    try {
      await suiteX(browser, tag);
      await suiteOwnBookmark(browser, tag);
      await suitePaged(browser, tag);
      await suiteInstagram(browser, tag);
      await suiteOff(browser, tag);
      await suiteOffSite(browser, tag);
      await suiteBareStart(browser, tag);
    } catch (e) {
      check(tag, 'suite crashed', false, e.stack);
    }
    await browser.close();
  }
  report.finish('collector');
})();
