/**
 * The helper extension: its decisions (plain functions, run here directly),
 * its promises (no script in a page, no network, few permissions), and the
 * whole thing loaded into a browser against the sample pages.
 *
 * BROWSER_PATH=/path/to/brave runs the browser part in another browser.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require('playwright');
const H = require('../helper/sites.js');
const { ROOT, createReporter } = require('./pages');
const server = require('./server');

const EXT = path.join(ROOT, 'helper');
const IG = 'https://www.instagram.com';
const X = 'https://x.com';
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Every block is off on a fresh install; most checks want them on.
const BLOCKS_ON = { instagram: { blockReels: true, blockExplore: true }, x: { blockTrends: true } };

function logicChecks(check) {
  const defaults = H.withDefaults(undefined);
  const blocking = H.withDefaults(BLOCKS_ON);
  const now = new Date(2026, 11, 30, 12, 0, 0).getTime();
  const fresh = H.usageFor(null, now);
  const kind = (url, s, u) => { const v = H.decide(url, s || blocking, u || fresh); return v.site ? v.kind + (v.to ? ' ' + v.to : '') : 'not ours'; };
  const table = [
    [IG + '/', 'ok'], [IG + '/p/abc/', 'ok'], [IG + '/alice/', 'ok'], [IG + '/direct/inbox/', 'ok'],
    [IG + '/reels/', 'block ' + IG + '/'], [IG + '/reels', 'block ' + IG + '/'], [IG + '/reel/abc/', 'block ' + IG + '/'],
    [IG + '/reels/audio/1/', 'block ' + IG + '/'], [IG + '/alice/reels/', 'block ' + IG + '/alice/'], [IG + '/alice/reels', 'block ' + IG + '/alice/'],
    [IG + '/reelsfoo/', 'ok'], [IG + '/alice/reel/r1/', 'block ' + IG + '/alice/'], [IG + '/alice/reel/r1', 'block ' + IG + '/alice/'],
    [IG + '/Reels/', 'block ' + IG + '/'], [IG + '/EXPLORE/Search/', 'ok'], [IG + '/alice/reel/', 'ok'], [IG + '/p/abc/reel/', 'ok'],
    [IG + '/explore/', 'block ' + IG + '/'], [IG + '/explore', 'block ' + IG + '/'], [IG + '/explore/tags/cats/', 'block ' + IG + '/'],
    [IG + '/explore/search/', 'ok'], [IG + '/explore/search', 'ok'], [IG + '/explore/search/keyword/?q=x', 'block ' + IG + '/'],
    [IG + '/explorer/', 'ok'], ['https://instagram.com/reels/', 'block ' + IG + '/'],
    [IG + '/direct/reels/', 'ok'], [IG + '/accounts/reels/', 'ok'], [IG + '/$&/reels/', 'block ' + IG + '/$&/'],
    ['https://www.instagram.com:8443/reels/', 'not ours'], [X + ':444/i/trends', 'not ours'],
    ['https://help.instagram.com/reels/', 'not ours'], ['https://www.instagram.com.evil.example/reels/', 'not ours'],
    ['https://evil.example/?u=https://www.instagram.com/reels/', 'not ours'], ['chrome://settings/', 'not ours'], ['not an address', 'not ours'],
    [X + '/home', 'ok'], [X + '/explore', 'ok'], [X + '/explore/tabs/for-you', 'block ' + X + '/home'], [X + '/i/trends', 'block ' + X + '/home'],
    ['https://twitter.com/i/trends', 'block ' + X + '/home'], ['https://mobile.x.com/explore/tabs/trending', 'block ' + X + '/home'],
    ['https://ads.x.com/explore/tabs/x', 'not ours'], [X + '/friend/status/1', 'ok'],
  ];
  for (const [url, want] of table) check('logic', url + ' → ' + want, kind(url) === want, 'got ' + kind(url));

  check('logic', 'every block is off to start', !defaults.instagram.blockReels && !defaults.instagram.blockExplore && !defaults.x.blockTrends, JSON.stringify(defaults));
  check('logic', 'a block that is off lets the page be', [IG + '/reels/', IG + '/reel/abc/', IG + '/alice/reels/', IG + '/explore/', X + '/i/trends', X + '/explore/tabs/for-you'].every(u => kind(u, defaults) === 'ok'), 'still blocked');
  check('logic', 'a fresh install has no page-load rule at all', H.pageLoadRules(defaults, []).length === 0, H.pageLoadRules(defaults, []).length + ' rules');
  check('logic', 'one block on leaves the others off', kind(IG + '/reels/', H.withDefaults({ instagram: { blockReels: true } })) !== 'ok' && kind(IG + '/explore/', H.withDefaults({ instagram: { blockReels: true } })) === 'ok', 'wrong');

  check('logic', 'the Following feed is off to start', defaults.instagram.followingFeed === false && kind(IG + '/') === 'ok', 'on');
  const following = H.withDefaults({ instagram: { followingFeed: true } });
  check('logic', 'Following: plain home is sent on', kind(IG + '/', following) === 'following ' + IG + '/?variant=following', kind(IG + '/', following));
  check('logic', 'Following: a feed already chosen is left alone', kind(IG + '/?variant=following', following) === 'ok' && kind(IG + '/?variant=home', following) === 'ok', 'sent on');
  check('logic', 'Following: no page-load rule exists for it, so the site cannot send the browser round for ever', !H.pageLoadRules(following, []).some(r => JSON.stringify(r).includes('variant')) && H.pageLoadRules(following, []).length === H.pageLoadRules(defaults, []).length, 'a rule exists');
  const followingLimited = H.withDefaults({ instagram: { followingFeed: true, limit: true, limitMinutes: 10 } });
  check('logic', 'Following: time on the plain home page still counts', H.decide(IG + '/', followingLimited, fresh).counts === true, 'not counted');
  check('logic', 'Following: other pages are left alone', kind(IG + '/alice/', following) === 'ok' && kind(IG + '/direct/inbox/', following) === 'ok', 'sent on');

  check('logic', 'the time limit is off to start', !defaults.instagram.limit && !defaults.x.limit, 'on');
  const limited = H.withDefaults({ instagram: { blockReels: true, blockExplore: true, limit: true, limitMinutes: 10 } });
  const used = s => ({ day: fresh.day, seconds: { instagram: s, x: 0 } });
  check('logic', 'under the limit: the feed is open and its time counts', H.decide(IG + '/', limited, used(599)).kind === 'ok' && H.decide(IG + '/', limited, used(599)).counts === true, 'no');
  check('logic', 'at the limit: the feed is stopped', H.decide(IG + '/', limited, used(600)).kind === 'limit', H.decide(IG + '/', limited, used(600)).kind);
  check('logic', 'at the limit: messages and account pages stay open', ['/direct/inbox/', '/direct/t/1/', '/accounts/edit/', '/direct'].every(p => H.decide(IG + p, limited, used(9999)).kind === 'ok'), 'stopped');
  check('logic', 'at the limit: Instagram\'s sign-in and "is it you" pages stay open', ['/challenge/', '/challenge/abc/', '/oauth/authorize', '/accounts/login/', '/auth_platform/codeentry/', '/two_factor/', '/consent/'].every(p => H.decide(IG + p, limited, used(9999)).kind === 'ok'), 'stopped');
  check('logic', 'time in messages does not count', H.decide(IG + '/direct/inbox/', limited, used(0)).counts === false, 'counts');
  check('logic', 'a page named like messages is not exempt', H.decide(IG + '/directory/', limited, used(9999)).kind === 'limit', 'exempt');
  check('logic', 'at the limit: a blocked page is stopped, not sent home', H.decide(IG + '/reels/', limited, used(600)).kind === 'limit', 'blocked');
  check('logic', 'one site\'s limit leaves the other alone', H.decide(X + '/home', limited, used(9999)).kind === 'ok', 'stopped');
  check('logic', 'with no limit set, no time counts', H.decide(IG + '/', defaults, fresh).counts === false, 'counts');
  const xLimited = H.withDefaults({ x: { limit: true, limitMinutes: 10 } });
  const xUsed = { day: fresh.day, seconds: { instagram: 0, x: 600 } };
  check('logic', 'X at the limit: messages, settings and sign-in stay open', ['/messages', '/messages/1', '/settings/account', '/i/flow/login', '/i/chat', '/login', '/i/oauth2/authorize', '/account/access', '/oauth/authorize'].every(p => H.decide(X + p, xLimited, xUsed).kind === 'ok') && H.decide(X + '/home', xLimited, xUsed).kind === 'limit', 'wrong');

  check('logic', 'yesterday\'s time is not today\'s', H.usageFor({ day: '2026-12-29', seconds: { instagram: 900, x: 5 } }, now).seconds.instagram === 0, 'kept');
  check('logic', 'today\'s time is kept', H.usageFor({ day: '2026-12-30', seconds: { instagram: 900, x: 5 } }, now).seconds.instagram === 900, 'lost');
  check('logic', 'the day turns at local midnight', H.dayKey(new Date(2026, 11, 30, 23, 59, 59).getTime()) === '2026-12-30' && H.dayKey(new Date(2026, 11, 31, 0, 0, 0).getTime()) === '2026-12-31', 'wrong');
  check('logic', 'stored time that is not a number is treated as none', ['x', -5, null, NaN, {}].every(v => H.usageFor({ day: '2026-12-30', seconds: { instagram: v } }, now).seconds.instagram === 0), 'kept');
  check('logic', 'time adds up', H.addTime(used(100), { site: 'instagram', since: now - 20000 }, now, 65).seconds.instagram === 120, 'wrong');
  check('logic', 'a long gap counts as the cap only', H.addTime(used(100), { site: 'instagram', since: now - 3600000 }, now, 65).seconds.instagram === 165, 'wrong');
  check('logic', 'a clock that went backwards adds nothing', H.addTime(used(100), { site: 'instagram', since: now + 5000 }, now, 65).seconds.instagram === 100, 'wrong');
  check('logic', 'nothing counted, nothing added', H.addTime(used(100), null, now, 65).seconds.instagram === 100 && H.addTime(used(100), { site: 'nope', since: 0 }, now, 65).seconds.instagram === 100, 'wrong');
  check('logic', 'odd stored settings fall back to the defaults', JSON.stringify(H.withDefaults({ instagram: { blockReels: 'yes', limitMinutes: 7, limit: 1 }, x: 'broken', other: {} })) === JSON.stringify(defaults), JSON.stringify(H.withDefaults({ instagram: { blockReels: 'yes', limitMinutes: 7 }, x: 'broken' })));

  const rules = H.pageLoadRules(blocking, []);
  check('logic', 'page-load rules act on whole pages only', rules.every(r => JSON.stringify(r.condition.resourceTypes) === '["main_frame"]'), 'other types');
  check('logic', 'page-load rules only ever send a tab to the same site', rules.every(r => r.action.type === 'allow' || /^https:\/\/(www\.instagram\.com|x\.com)\//.test(r.action.redirect.url || r.action.redirect.regexSubstitution)), 'elsewhere');
  check('logic', 'no stop rules while under the limit', !rules.some(r => r.action.type === 'block'), 'block rule');
  const stopped = H.pageLoadRules(limited, ['instagram']);
  check('logic', 'at the limit: a rule stops the site and one lets messages through, above every other rule', stopped.filter(r => r.priority >= 10).length === 2 && stopped.filter(r => r.priority < 10).every(r => r.priority <= 3), 'wrong priorities');
  check('logic', 'a rule keeps messages and sign-in pages from ever being turned away', rules.filter(r => r.priority === 3 && r.action.type === 'allow').length === 2, 'missing');
  check('logic', 'rule ids are unique', new Set(stopped.map(r => r.id)).size === stopped.length, 'repeated');
}

function promiseChecks(check) {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  const files = fs.readdirSync(EXT).filter(f => /\.(js|html)$/.test(f));
  const source = files.map(f => fs.readFileSync(path.join(EXT, f), 'utf8')).join('\n');
  check('promise', 'no script is put into any page', !manifest.content_scripts && !manifest.permissions.includes('scripting') && !/executeScript|chrome\.scripting|chrome\.debugger|insertCSS/.test(source), 'found one');
  check('promise', 'permissions are the four it needs and no more', JSON.stringify(manifest.permissions.slice().sort()) === JSON.stringify(['alarms', 'declarativeNetRequestWithHostAccess', 'idle', 'storage']), manifest.permissions.join());
  const hosts = Object.values(H.SITES).flatMap(s => s.hosts.map(h => '*://' + h + '/*')).sort();
  check('promise', 'it may see addresses on Instagram and X only', JSON.stringify(manifest.host_permissions.slice().sort()) === JSON.stringify(hosts), manifest.host_permissions.join());
  check('promise', 'no page of the helper can be opened by a website', !manifest.web_accessible_resources && !manifest.externally_connectable, 'exposed');
  check('promise', 'it never talks to a server', !/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts\((?!'sites\.js'\))/.test(source), 'network call found');
  check('promise', 'it reads no cookies, history or page content', !/chrome\.(cookies|history|webRequest|tabCapture|pageCapture|downloads|bookmarks|topSites)/.test(source), 'found');
  check('promise', 'no code from elsewhere', !/<script[^>]+src="(?!sites\.js|lists\.js|popup\.js|stop\.js)/.test(source) && !/\beval\s*\(|new Function/.test(source), 'found');
  check('promise', 'the version matches package.json', manifest.version === require('../package.json').version, manifest.version);
  check('promise', 'it never reads a tab\'s title, which can hold a post\'s words', !/\.title\b(?!:)|\btitle\s*[,}]\s*=|favIconUrl/.test(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8').replace(/setTitle\([^)]*\)/g, '')), 'found');
  check('promise', 'no key is shipped', !manifest.key && !manifest.update_url, 'found');
}

async function browserChecks(check, srv) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'quiet-feed-helper-'));
  const options = {
    headless: !process.env.HEADED,
    ignoreHTTPSErrors: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, ...(process.env.BROWSER_PATH ? srv.browserArgs : srv.offlineArgs)],
  };
  if (process.env.BROWSER_PATH) options.executablePath = process.env.BROWSER_PATH; else options.channel = 'chromium';
  const context = await chromium.launchPersistentContext(profile, options);
  try {
    const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 });
    const extId = new URL(sw.url()).host;
    await sleep(800);
    const page = context.pages()[0] || await context.newPage();
    const where = async (p, ms) => { await sleep(ms || 0); return p.url(); };
    const open = async (p, url) => { try { await p.goto(url, { waitUntil: 'load' }); } catch (e) { /* turned away mid-load */ } await sleep(350); return p.url(); };
    const until = async (p, test, ms) => { for (let i = 0; i < (ms || 5000) / 100; i++) { if (test(p.url())) return true; await sleep(100); } return test(p.url()); };
    const setSettings = async given => { const s = { instagram: { ...BLOCKS_ON.instagram, ...given.instagram }, x: { ...BLOCKS_ON.x, ...given.x } }; await sw.evaluate(async s => { await chrome.storage.local.set({ settings: s }); await tick(); }, s); await sleep(200); };
    const asked = url => srv.requests.filter(r => r === url.replace('https://', '')).length;

    check('browser', 'the helper has no way to run a script in a page', await sw.evaluate(() => typeof chrome.scripting === 'undefined' && typeof chrome.webRequest === 'undefined' && typeof chrome.cookies === 'undefined'), 'it has');
    const ruleCount = await sw.evaluate(async () => { await tick(); return (await chrome.declarativeNetRequest.getDynamicRules()).length; });
    check('browser', 'the browser accepted every page-load rule', ruleCount === H.pageLoadRules(H.withDefaults(), []).length, ruleCount + ' rules');
    const rewrote = await sw.evaluate(async () => syncRules(await readSettings(), await readUsage(Date.now())));
    check('browser', 'rules that have not changed are not written again', rewrote === false, 'rewritten');
    check('browser', 'the helper\'s own pages and background are barred from the network', await sw.evaluate(() => fetch('https://x.com/home').then(() => false, () => true)), 'a request went out');

    // A fresh install turns nothing away.
    check('browser', 'a fresh install has no page-load rule', ruleCount === 0, ruleCount + ' rules');
    for (const url of [IG + '/reels/', IG + '/explore/', X + '/i/trends']) {
      const got = await open(page, url);
      check('browser', 'on a fresh install ' + url + ' loads', got === url, 'ended at ' + got);
    }
    await setSettings({});
    const sinceOn = srv.requests.length;
    const onCount = await sw.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length);
    check('browser', 'with the blocks on, the browser holds every page-load rule', onCount === H.pageLoadRules(H.withDefaults(BLOCKS_ON), []).length && onCount > 0, onCount + ' rules');

    // Page loads, with the blocks switched on.
    const loads = [
      [IG + '/reels/', IG + '/'], [IG + '/reel/abc/', IG + '/'], [IG + '/reels/audio/123/', IG + '/'], [IG + '/reels/?x=1', IG + '/'],
      [IG + '/alice/reels/', IG + '/alice/'], [IG + '/alice/reel/r1/', IG + '/alice/'], [IG + '/Reels/', IG + '/'], [IG + '/explore/', IG + '/'], [IG + '/explore/tags/cats/', IG + '/'],
      [IG + '/explore/search/', IG + '/explore/search/'], [IG + '/p/abc/', IG + '/p/abc/'], [IG + '/direct/inbox/', IG + '/direct/inbox/'],
      [IG + '/', IG + '/'], [IG + '/reelsfoo/', IG + '/reelsfoo/'], [IG + '/alice/', IG + '/alice/'],
      [IG + '/direct/reels/', IG + '/direct/reels/'], [IG + '/accounts/reels/', IG + '/accounts/reels/'],
      [X + '/explore/tabs/for-you', X + '/home'], [X + '/i/trends', X + '/home'], [X + '/explore', X + '/explore'], [X + '/home', X + '/home'],
    ];
    for (const [from, to] of loads) {
      const got = await open(page, from);
      check('browser', 'loading ' + from + ' ends at ' + to, got === to, 'ended at ' + got);
    }
    check('browser', 'a blocked page is never asked for', !srv.requests.slice(sinceOn).some(r => /^www\.instagram\.com\/(reels?|explore\/tags)\//.test(r) || /^x\.com\/(i\/trends|explore\/tabs)/.test(r)), srv.requests.slice(sinceOn).filter(r => /reel|trends|tags/.test(r)).join(' '));

    // Moves inside the site, which load no page.
    await open(page, IG + '/');
    let n = asked(IG + '/');
    await page.click('#nav-reels');
    check('browser', 'pressing Reels in the menu: back on the feed', await until(page, u => u === IG + '/') && await page.locator('#feed').count() === 1, await where(page));
    check('browser', '...without loading the feed again', asked(IG + '/') === n, 'reloaded');
    await open(page, IG + '/direct/inbox/');
    await page.click('#dm-reel-link');
    check('browser', 'a reel link opened from a chat: back in the chat', await until(page, u => u === IG + '/direct/inbox/') && await page.locator('#dm-chat').count() === 1, await where(page));
    await page.click('#dm-reel-btn');
    check('browser', 'a shared reel opened from a chat: back in the chat', await until(page, u => u === IG + '/direct/inbox/') && await page.locator('#dm-chat').count() === 1, await where(page, 300));
    await open(page, IG + '/alice/');
    await page.click('#profile-reels-tab');
    check('browser', 'the Reels tab of a profile: back on the profile', await until(page, u => u === IG + '/alice/') && await page.locator('#grid').count() === 1, await where(page));
    await page.click('#grid-reel');
    check('browser', 'a reel tile on a profile: back on the profile', await until(page, u => u === IG + '/alice/') && await page.locator('#grid').count() === 1, await where(page));
    await page.click('#nav-explore');
    check('browser', 'pressing Explore: back where you were', await until(page, u => u === IG + '/alice/'), await where(page));
    await open(page, IG + '/');
    await page.click('#hashtag');
    check('browser', 'pressing a hashtag: back on the feed', await until(page, u => u === IG + '/'), await where(page));
    await page.evaluate(() => window.__app.go('/explore/search/'));
    check('browser', 'account search opens', await where(page, 800) === IG + '/explore/search/', page.url());
    // In a narrow window Instagram's search button leads to /explore/.
    await page.setViewportSize({ width: 600, height: 800 });
    await open(page, IG + '/');
    await page.evaluate(() => window.__app.go('/explore/'));
    check('browser', 'a narrow window: the Explore button opens search', await until(page, u => u === IG + '/explore/search/'), await where(page));
    await open(page, IG + '/');
    await page.evaluate(() => window.__app.go('/explore/tags/cats/'));
    check('browser', 'a narrow window: a hashtag is still turned away', await until(page, u => u === IG + '/'), await where(page));
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, X + '/home');
    await page.evaluate(() => window.__app.go('/explore/tabs/trending'));
    check('browser', 'X: a trending tab: back on home', await until(page, u => u === X + '/home'), await where(page));
    // A site that shows an address and corrects it a moment later. If the
    // correction lands after the step back, it replaces the feed, and a second
    // step back leaves the site: the tab is then put back on the feed.
    await open(page, X + '/friend');
    await open(page, IG + '/');
    await page.evaluate(() => { window.__app.go('/reels/'); setTimeout(() => history.replaceState({}, '', '/reels/abc123/'), 10); });
    check('browser', 'two quick address changes on a blocked page: still on the site, on the feed', await until(page, u => u === IG + '/') && await where(page, 2500) === IG + '/', page.url());
    // The blocked address replaced the good one, and the page before it is the other site.
    // The check above may have ended in such a rescue; a second one within ten
    // seconds goes to the home page on purpose, so start this one clean.
    await sw.evaluate(() => recovered.clear());
    await open(page, X + '/friend');
    await open(page, IG + '/alice/');
    await page.evaluate(() => history.replaceState({}, '', '/reels/'));
    check('browser', 'a blocked address that replaced the page, with the other site behind it: back on the profile', await until(page, u => u === IG + '/alice/', 6000) && await where(page, 2000) === IG + '/alice/', page.url());
    // A page that puts a blocked address in its own place every time it loads,
    // with the other site behind it: put back on it once, then sent somewhere safe.
    await context.addInitScript(() => { if (location.pathname === '/p/loop/') addEventListener('load', () => setTimeout(() => history.replaceState({}, '', '/reels/'), 50)); });
    await open(page, X + '/friend');
    const loopLoads = asked(IG + '/p/loop/');
    await open(page, IG + '/p/loop/');
    check('browser', 'a page that keeps putting a blocked address in its place: the tab ends on the feed, not going round', await until(page, u => u === IG + '/', 9000) && await where(page, 2500) === IG + '/' && asked(IG + '/p/loop/') - loopLoads <= 2, page.url() + ' after ' + (asked(IG + '/p/loop/') - loopLoads) + ' loads');
    // Leaving for somewhere else right after being sent back must not be undone.
    await open(page, IG + '/');
    await page.click('#nav-reels');
    await until(page, u => u === IG + '/');
    await open(page, X + '/friend');
    check('browser', 'moving on straight after a block is not undone', await where(page, 2000) === X + '/friend', page.url());
    // The blocked address replaced the one before it, so there is no step back to take.
    const fresh = await context.newPage();
    await open(fresh, IG + '/alice/');
    await fresh.evaluate(() => { history.replaceState({}, '', '/reels/'); });
    check('browser', 'a blocked address with no page behind it: still ends on the site, off Reels', await until(fresh, u => u.startsWith(IG + '/') && !/reels/.test(u), 6000), await where(fresh));
    await fresh.close();
    await sleep(300);

    // Switched off.
    await setSettings({ instagram: { blockReels: false, blockExplore: false }, x: { blockTrends: false } });
    check('browser', 'with the blocks off, Reels loads', await open(page, IG + '/reels/') === IG + '/reels/', page.url());
    await open(page, IG + '/');
    await page.click('#nav-explore');
    check('browser', 'with the blocks off, Explore opens from the menu', await where(page, 1500) === IG + '/explore/', page.url());
    check('browser', 'with the blocks off, X trends load', await open(page, X + '/i/trends') === X + '/home' ? false : true, page.url());

    // The Following feed.
    await setSettings({ instagram: { followingFeed: true } });
    check('browser', 'Following: loading home ends at the Following feed', await open(page, IG + '/') === IG + '/?variant=following', page.url());
    check('browser', 'Following: a feed already chosen is left alone', await open(page, IG + '/?variant=home') === IG + '/?variant=home', page.url());
    await open(page, IG + '/alice/');
    await page.click('#nav-home');
    check('browser', 'Following: going home from inside the site ends at the Following feed', await until(page, u => u === IG + '/?variant=following'), await where(page));
    // A site that keeps putting the plain address back must not reload for ever.
    let sentOn = 0;
    for (let i = 0; i < 5; i++) {
      await page.evaluate(() => history.replaceState({}, '', '/'));
      if (await until(page, u => u === IG + '/?variant=following', 2500)) sentOn++;
      await sleep(300);
    }
    check('browser', 'Following: gives up if the site keeps undoing it', sentOn <= 2 && await where(page, 1500) === IG + '/', 'sent on ' + sentOn + ' times, at ' + page.url());

    // The time limit.
    const today = H.dayKey(Date.now());
    const yesterday = H.dayKey(Date.now() - 86400000);
    await setSettings({ instagram: { limit: true, limitMinutes: 10 } });
    const feedTab = await context.newPage();
    const chatTab = await context.newPage();
    const xTab = await context.newPage();
    await open(feedTab, IG + '/alice/');
    await open(chatTab, IG + '/direct/inbox/');
    await open(xTab, X + '/home');
    check('browser', 'under the limit the site is open', feedTab.url() === IG + '/alice/', feedTab.url());
    await sw.evaluate(async day => { await chrome.storage.local.set({ usage: { day, seconds: { instagram: 600, x: 0 } } }); await tick(); }, today);
    const stop = `chrome-extension://${extId}/stop.html?site=instagram`;
    check('browser', 'at the limit an open page of the site is replaced by the stop page', await until(feedTab, u => u === stop), feedTab.url());
    check('browser', 'the stop page says what the limit is', /10 minutes/.test(await feedTab.locator('#text').textContent()) && await feedTab.locator('#title').textContent() === 'Time\'s up for today', await feedTab.locator('body').textContent());
    check('browser', 'the stop page offers messages', await feedTab.locator('#go').getAttribute('href') === IG + '/direct/inbox/', 'wrong link');
    check('browser', 'an open chat stays open', await where(chatTab, 300) === IG + '/direct/inbox/', chatTab.url());
    check('browser', 'the other site stays open', xTab.url() === X + '/home' && await open(xTab, X + '/friend') === X + '/friend', xTab.url());
    n = asked(IG + '/');
    await open(page, IG + '/');
    check('browser', 'at the limit, loading the feed ends at the stop page', await until(page, u => u === stop), page.url());
    check('browser', '...and the feed is never asked for', asked(IG + '/') === n, 'it was fetched');
    check('browser', 'at the limit, messages still load', await open(page, IG + '/direct/inbox/') === IG + '/direct/inbox/', page.url());
    await page.click('#nav-home');
    check('browser', 'at the limit, going from messages to the feed ends at the stop page', await until(page, u => u === stop), page.url());
    await feedTab.click('#go');
    check('browser', 'the stop page\'s button opens messages', await until(feedTab, u => u === IG + '/direct/inbox/'), feedTab.url());
    check('browser', 'at the limit, messages do not reload themselves', await where(chatTab, 1500) === IG + '/direct/inbox/' && asked(IG + '/direct/inbox/') < 12, asked(IG + '/direct/inbox/') + ' loads');
    // Back from the stop page must lead out, not to the stop page again.
    const backTab = await context.newPage();
    await open(backTab, X + '/friend');
    await open(backTab, IG + '/alice/');
    await until(backTab, u => u === stop);
    await backTab.goBack().catch(() => {});
    check('browser', 'Back from the stop page leaves it', await until(backTab, u => u === X + '/friend', 6000), backTab.url());
    await backTab.close();
    // From the stop page to another site, then the same address again: the
    // stop page again, not a silent step back.
    const againTab = await context.newPage();
    await open(againTab, IG + '/alice/');
    await until(againTab, u => u === stop);
    await open(againTab, 'about:blank');
    await open(againTab, IG + '/alice/');
    check('browser', 'the same address again after leaving the stop page: the stop page again', await until(againTab, u => u === stop) && await where(againTab, 1500) === stop, againTab.url());
    await againTab.close();

    await open(feedTab, IG + '/');
    await until(feedTab, u => u === stop);
    await sw.evaluate(async day => { await chrome.storage.local.set({ usage: { day, seconds: { instagram: 600, x: 0 } } }); await tick(); }, yesterday);
    check('browser', 'the next day, a stop page left open says there is time again', await feedTab.locator('#title').textContent() === 'You have time again' && await feedTab.locator('#go').getAttribute('href') === IG + '/', await feedTab.locator('#title').textContent());
    check('browser', 'the next day, the feed loads', await open(page, IG + '/') === IG + '/', page.url());
    // Yesterday's stop rule is still in place and the helper has not looked yet
    // (the computer slept past midnight): the first load must still arrive.
    // The same, in a chat: moving to another chat must not load the page again.
    await open(page, IG + '/direct/inbox/');
    await sw.evaluate(async day => { await chrome.storage.local.set({ usage: { day, seconds: { instagram: 600, x: 0 } } }); await tick(); }, today);
    await sw.evaluate(day => chrome.storage.local.set({ usage: { day, seconds: { instagram: 600, x: 0 } } }), yesterday);
    n = asked(IG + '/direct/t/1/') + asked(IG + '/direct/inbox/');
    await page.evaluate(() => { window.__typed = 'half a message'; window.__app.go('/direct/t/1/'); });
    check('browser', 'yesterday\'s stop rule: moving between chats loads nothing again', await where(page, 1500) === IG + '/direct/t/1/' && await page.evaluate(() => window.__typed) === 'half a message' && asked(IG + '/direct/t/1/') + asked(IG + '/direct/inbox/') === n, page.url());
    await sw.evaluate(async day => { await chrome.storage.local.set({ usage: { day, seconds: { instagram: 600, x: 0 } } }); await tick(); }, today);
    await sw.evaluate(day => chrome.storage.local.set({ usage: { day, seconds: { instagram: 600, x: 0 } } }), yesterday);
    await open(page, IG + '/alice/');
    check('browser', 'the first load of a new day arrives even with yesterday\'s stop rule still in place', await until(page, u => u === IG + '/alice/') && await page.locator('#grid').count() === 1, page.url() + ' ' + (await page.title()));
    await sw.evaluate(async day => { await chrome.storage.local.set({ usage: { day, seconds: { instagram: 600, x: 0 } } }); await tick(); }, today);
    await until(page, u => u === stop);
    await setSettings({ instagram: { limit: true, limitMinutes: 30 } });
    check('browser', 'raising the limit opens the site again', await open(page, IG + '/') === IG + '/', page.url());
    await setSettings({ instagram: { limit: false } });
    await sw.evaluate(async day => { await chrome.storage.local.set({ usage: { day, seconds: { instagram: 99999, x: 99999 } } }); await tick(); }, today);
    check('browser', 'with the limit off, no amount of time stops the site', await open(page, IG + '/') === IG + '/', page.url());

    // Counting. The clock is given by the test.
    await setSettings({ instagram: { limit: true, limitMinutes: 30 } });
    await sw.evaluate(() => chrome.storage.local.remove('usage'));
    for (const p of [feedTab, chatTab, xTab]) await p.close();
    await open(page, IG + '/');
    await page.bringToFront();
    // Whether anyone has touched this computer lately is not the test's business.
    await sw.evaluate(() => { chrome.idle.queryState = async () => 'active'; });
    const t0 = Date.now();
    const count = async (at) => sw.evaluate(async at => { await tick(at); const s = await chrome.storage.session.get('counting'); const u = await chrome.storage.local.get('usage'); return { counting: s.counting, seconds: u.usage.seconds }; }, at);
    const first = await count(t0);
    if (!first.counting) {
      check('browser', 'time on the feed is counted while its tab is in front', false, 'the helper saw no tab in front; cannot test counting in this browser mode');
    } else {
      check('browser', 'time on the feed is counted while its tab is in front', first.counting.site === 'instagram', JSON.stringify(first));
      const second = await count(t0 + 20000);
      check('browser', '20 seconds later, 20 seconds are added', Math.round(second.seconds.instagram) === 20, JSON.stringify(second));
      const third = await count(t0 + 20000 + 3600000);
      check('browser', 'an hour\'s gap (the computer slept) adds about a minute, not an hour', Math.round(third.seconds.instagram) === 85, JSON.stringify(third));
      await open(page, IG + '/direct/inbox/');
      const inChat = await count(t0 + 20000 + 3600000 + 1000);
      const later = await count(t0 + 20000 + 3600000 + 31000);
      check('browser', 'time in messages is not counted', !inChat.counting && Math.round(later.seconds.instagram) === Math.round(inChat.seconds.instagram), JSON.stringify(later));
      await open(page, X + '/home');
      const onX = await count(t0 + 20000 + 3600000 + 40000);
      check('browser', 'a site with no limit set is not counted', !onX.counting, JSON.stringify(onX));
    }

    // The popup.
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extId}/popup.html`);
    // The lists: one row each, with its link to copy.
    const L = require('../scripts/lists');
    const listFiles = L.topicFiles();
    check('browser', 'the popup has a Copy link button for every list', await popup.locator('#list-rows button.copy').count() === listFiles.length, await popup.locator('#list-rows button.copy').count() + ' buttons');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    const isBrave = await popup.evaluate(() => typeof navigator.brave !== 'undefined');
    const listPages = () => context.pages().filter(p => /settings\/shields\/filters/.test(p.url()));
    const opened = isBrave ? context.waitForEvent('page', { timeout: 8000 }).catch(() => null) : null;
    await popup.click('button.copy[data-file="instagram-stories.txt"]');
    await sleep(isBrave ? 1500 : 300);
    await popup.bringToFront();
    check('browser', 'a list\'s button puts that list\'s link on the clipboard', await popup.evaluate(() => navigator.clipboard.readText()).catch(e => String(e)) === L.RAW_BASE + 'instagram-stories.txt', 'something else');
    check('browser', 'the row then says its link was copied, and a reopened popup still does', await popup.locator('.list:has(button[data-file="instagram-stories.txt"]) .done').isVisible()
      && (await sw.evaluate(async () => (await chrome.storage.local.get('listsCopied')).listsCopied))['instagram-stories.txt'] === true, 'not kept');
    check('browser', 'the lists are grouped under Instagram and X', (await popup.locator('#list-rows h3').allTextContents()).join() === 'Instagram,X', (await popup.locator('#list-rows h3').allTextContents()).join());
    check('browser', 'the button for Brave\'s list settings shows in Brave only', await popup.locator('#open-lists').isVisible() === isBrave, 'wrong');
    if (isBrave) {
      const settingsPage = await opened;
      check('browser', 'in Brave, a list\'s button also opens the page where lists are added', !!settingsPage && listPages().length === 1, listPages().length + ' such pages');
      await popup.click('button.copy[data-file="x-trends.txt"]');
      await sleep(1500);
      await popup.bringToFront();
      check('browser', 'in Brave, the next list goes to the same tab, not another', listPages().length === 1 && await popup.evaluate(() => navigator.clipboard.readText()).catch(e => String(e)) === L.RAW_BASE + 'x-trends.txt', listPages().length + ' such pages');
      await popup.click('#open-lists');
      await sleep(1000);
      check('browser', 'in Brave, the settings button goes to that tab too', listPages().length === 1, listPages().length + ' such pages');
      for (const p of listPages()) await p.close();
      await popup.bringToFront();
      const again = context.waitForEvent('page', { timeout: 8000 }).catch(() => null);
      await popup.click('#open-lists');
      check('browser', 'in Brave, with that tab closed the button opens a new one', !!(await again) && listPages().length === 1, listPages().length + ' such pages');
      for (const p of listPages()) await p.close();
      await popup.bringToFront();
    } else {
      check('browser', 'outside Brave, a list\'s button opens no page', listPages().length === 0 && await popup.locator('button.copy[data-file="x-trends.txt"]').textContent() === 'Copy link', 'opened one');
    }
    await sleep(300);
    check('browser', 'the popup shows a switch for each thing the helper does', await popup.locator('input[type=checkbox]').count() === 6 && await popup.locator('select').count() === 2, await popup.locator('input').count() + ' switches');
    await popup.locator('#instagram-blockReels').uncheck();
    await sleep(500);
    const stored = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
    check('browser', 'a switch in the popup changes the setting', stored.instagram.blockReels === false, JSON.stringify(stored));
    check('browser', '...and takes effect at once', await open(page, IG + '/reels/') === IG + '/reels/', page.url());
    await popup.locator('#instagram-blockReels').check();
    await popup.locator('#x-limitMinutes').selectOption('45');
    await sleep(500);
    check('browser', 'the minutes can be chosen', (await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings)).x.limitMinutes === 45, 'not saved');
    check('browser', 'the popup shows today\'s minutes', /of 30 minutes used today/.test(await popup.locator('body').textContent()), await popup.locator('body').textContent());
    await popup.locator('#instagram-limitMinutes').focus();
    await popup.locator('#instagram-limitMinutes').selectOption('45');
    await sleep(600);
    check('browser', 'choosing other minutes shows them at once, and the keyboard stays on the choice', /of 45 minutes used today/.test(await popup.locator('body').textContent()) && await popup.evaluate(() => document.activeElement.id) === 'instagram-limitMinutes', await popup.evaluate(() => document.activeElement.id));
    await popup.locator('#x-blockTrends').focus();
    await popup.keyboard.press('Space');
    await sleep(600);
    check('browser', 'after a switch is pressed with the keyboard, the keyboard is still on it', await popup.evaluate(() => document.activeElement.id) === 'x-blockTrends', await popup.evaluate(() => document.activeElement.id));
    const outside = srv.requests.filter(r => !/^(www\.instagram\.com|x\.com|instagram\.com|twitter\.com)\//.test(r));
    check('browser', 'the local server was asked only for sample pages', outside.length === 0, outside.slice(0, 5).join(' '));
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

(async () => {
  const reporter = createReporter();
  logicChecks(reporter.check);
  promiseChecks(reporter.check);
  if (!process.env.SKIP_BROWSER) {
    const srv = await server.start();
    try { await browserChecks(reporter.check, srv); } finally { await srv.close(); }
  }
  reporter.finish('helper');
})().catch(e => { console.error(e); process.exit(1); });
