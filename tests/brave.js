/**
 * Runs the lists through Brave itself. Not part of `npm test`, because it
 * needs Brave installed:
 *
 *   npm run test:brave            every list at once (about a minute)
 *   npm run test:brave -- --each  also each list on its own (several minutes)
 *
 * Brave is started with a new, empty profile in tests/.tmp, with no window,
 * and the lists are added by link, the way a person adds them. The sample
 * pages are served from this machine under the real host names; your own
 * Brave profile and the real sites are not touched.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright');
const L = require('../scripts/lists');
const { PAGES, WIDTHS, hiddenIds, createReporter } = require('./pages');
const { EXPECTED, NEVER } = require('./expected');
const server = require('./server');

const BRAVE = process.env.BRAVE || [
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/usr/bin/brave-browser', '/usr/bin/brave',
  'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
].find(p => fs.existsSync(p));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const union = lists => [...new Set(lists.flat())].sort();

/** Starts Brave with the given lists added by link and calls `use(page, info)`. */
async function withBrave(srv, files, use) {
  const profile = fs.mkdtempSync(path.join(server.TMP, 'brave-profile-'));
  const port = 9300 + Math.floor(Math.random() * 500);
  const args = ['--user-data-dir=' + profile, '--remote-debugging-port=' + port, ...srv.browserArgs,
    '--no-first-run', '--no-default-browser-check', 'about:blank'];
  if (!process.env.HEADED) args.unshift('--headless=new');
  const proc = spawn(BRAVE, args, { stdio: 'ignore' });
  const info = {};
  try {
    let browser;
    for (let i = 0; i < 60 && !browser; i++) { await sleep(500); browser = await chromium.connectOverCDP('http://127.0.0.1:' + port).catch(() => null); }
    if (!browser) throw new Error('could not connect to Brave');
    info.version = browser.version();
    const page = await browser.contexts()[0].newPage();
    await page.goto('brave://settings/shields/filters');
    await sleep(1500);
    for (const file of files) await page.evaluate(url => chrome.send('brave_adblock.addSubscription', [url]), srv.listUrl(file));
    // Brave applies lists only once it has fetched its own parts and built its
    // engines, some seconds after a new profile starts. Wait for the first hide.
    const site = L.siteOf(files[0]) || 'instagram';
    const first = PAGES.find(p => p.site === site && (EXPECTED_ANY(files, p.name)).length);
    info.live = false;
    for (let i = 0; i < 40 && !info.live; i++) {
      await page.goto(first.url, { waitUntil: 'load' });
      await sleep(2000);
      info.live = (await page.evaluate(hiddenIds)).length > 0;
    }
    await use(page, info);
    await browser.close().catch(() => {});
  } finally {
    proc.kill();
    await sleep(1200);
    try {
      const state = JSON.parse(fs.readFileSync(path.join(profile, 'Local State'), 'utf8'));
      info.subscriptions = (state.brave && state.brave.ad_block && state.brave.ad_block.list_subscriptions) || {};
    } catch (e) { info.subscriptions = {}; }
    fs.rmSync(profile, { recursive: true, force: true });
  }
  return info;
}

/** What a set of list files should hide on a page. */
function EXPECTED_ANY(files, pageName) {
  return union(files.map(f => (EXPECTED[f] && EXPECTED[f][pageName]) || []));
}

async function measure(page, files, label, check) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const p of PAGES) {
      await page.goto(p.url, { waitUntil: 'load' });
      let got = [];
      const want = EXPECTED_ANY(files, p.name);
      // Rules with a text test are applied a moment after the page is drawn.
      for (let i = 0; i < 10; i++) { await sleep(500); got = await page.evaluate(hiddenIds); if (same(got, want)) break; }
      check('brave', `${label} on ${p.name} @${width}`, same(got, want), `hid [${got}] wanted [${want}]`);
      const wrong = NEVER[p.site].filter(id => got.includes(id));
      check('brave', `${label} on ${p.name} @${width}: nothing on the never-hide list is hidden`, wrong.length === 0, 'hid ' + wrong.join());
    }
  }
}

(async () => {
  if (!BRAVE) { console.error('Brave was not found. Set BRAVE to the path of its program.'); process.exit(2); }
  const reporter = createReporter();
  const srv = await server.start();
  try {
    const everything = L.topicFiles();
    const info = await withBrave(srv, everything, async (page, info) => {
      reporter.check('brave', 'lists added by link take effect on the default Shields setting', info.live, 'nothing was hidden after 80 seconds');
      await measure(page, everything, 'every list', reporter.check);
      // Moving inside the site without loading a page: the rules follow.
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto('https://www.instagram.com/', { waitUntil: 'load' });
      await sleep(1500);
      await page.evaluate(() => window.__app.go('/alice/'));
      let got = [];
      const want = EXPECTED_ANY(everything, 'instagram profile');
      for (let i = 0; i < 12; i++) { await sleep(500); got = await page.evaluate(hiddenIds); if (same(got, want)) break; }
      reporter.check('brave', 'after moving to a profile without a page load, the profile is filtered', same(got, want), `hid [${got}] wanted [${want}]`);
      await page.evaluate(() => window.__app.go('/direct/inbox/'));
      const wantInbox = EXPECTED_ANY(everything, 'instagram messages');
      for (let i = 0; i < 12; i++) { await sleep(500); got = await page.evaluate(hiddenIds); if (same(got, wantInbox)) break; }
      reporter.check('brave', 'after moving to messages without a page load, messages are filtered', same(got, wantInbox), `hid [${got}] wanted [${wantInbox}]`);
      // Each list has its own switch on Brave's settings page. Off: that list's
      // things come back and the rest stay hidden. On: hidden again.
      const flip = async on => {
        await page.goto('brave://settings/shields/filters');
        await sleep(1000);
        await page.evaluate(([url, on]) => chrome.send('brave_adblock.setSubscriptionEnabled', [url, on]), [srv.listUrl('instagram-explore-link.txt'), on]);
        await sleep(2500);
        const want = EXPECTED_ANY(on ? everything : everything.filter(f => f !== 'instagram-explore-link.txt'), 'instagram feed');
        let got = [];
        for (let i = 0; i < 12; i++) { await page.goto('https://www.instagram.com/', { waitUntil: 'load' }); await sleep(1500); got = await page.evaluate(hiddenIds); if (same(got, want)) break; }
        return { got, want };
      };
      let r = await flip(false);
      reporter.check('brave', 'one list switched off: its things come back, the rest stay hidden', same(r.got, r.want), `hid [${r.got}] wanted [${r.want}]`);
      r = await flip(true);
      reporter.check('brave', 'switched on again: hidden again', same(r.got, r.want), `hid [${r.got}] wanted [${r.want}]`);
    });
    console.log('Brave ' + info.version);
    for (const [url, s] of Object.entries(info.subscriptions)) console.log('  ' + path.basename(url) + ': Brave will check for a new copy every ' + s.expires + ' hours');
    const outside = srv.requests.filter(r => !/^(www\.instagram\.com|x\.com|lists\.quiet-feed\.test)\//.test(r));
    reporter.check('brave', 'the local server was asked only for sample pages and lists', outside.length === 0, outside.slice(0, 5).join(' '));

    if (process.argv.includes('--each')) {
      for (const file of L.topicFiles()) {
        await withBrave(srv, [file], async (page, info) => {
          reporter.check('brave', file + ' takes effect', info.live, 'nothing hidden');
          await measure(page, [file], file, reporter.check);
        });
      }
    }
  } finally {
    await srv.close();
  }
  reporter.finish('Brave');
})().catch(e => { console.error(e); process.exit(1); });
