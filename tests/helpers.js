/**
 * Shared test helpers. No site is ever contacted: every request to a site is
 * answered with its mock page, sites/<id>/fixtures/mock.html.
 */
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..');
const IG = 'https://www.instagram.com';
const bundle = require('../scripts/shared-bundle');
const mockPage = id => fs.readFileSync(path.join(REPO, 'sites', id, 'fixtures/mock.html'), 'utf8');
const FIXTURE = mockPage('instagram');
const IG_URL = /^https:\/\/www\.instagram\.com\//;
const X = 'https://x.com';
const X_URL = /^https:\/\/x\.com\//;
const X_FIXTURE = mockPage('x');

function engineSource() {
  return bundle.filtersSource() + '\n' + bundle.injectorSource();
}

function serveFixture(route) {
  return route.fulfill({ status: 200, contentType: 'text/html', body: FIXTURE });
}

function serveXFixture(route) {
  return route.fulfill({ status: 200, contentType: 'text/html', body: X_FIXTURE });
}

function createReporter() {
  const results = [];
  return {
    check(suite, name, ok, detail) {
      results.push({ suite, name, ok: !!ok, detail: ok ? '' : detail });
    },
    finish(label) {
      const failed = results.filter(r => !r.ok);
      for (const r of failed) console.log(`FAIL [${r.suite}] ${r.name} :: ${r.detail}`);
      console.log(`\n${results.length - failed.length}/${results.length} ${label} checks passed`);
      process.exitCode = failed.length ? 1 : 0;
    },
  };
}

async function gotoSafe(page, url) {
  try { await page.goto(url, { waitUntil: 'load' }); } catch (e) { /* redirected mid-load */ }
  await page.waitForLoadState('load').catch(() => {});
  await page.waitForTimeout(500);
}

// true when the element takes no space or is visibility:hidden
const hidden = (page, sel) => page.evaluate(s => {
  const el = document.querySelector(s);
  if (!el) return 'missing';
  return el.getClientRects().length === 0 || getComputedStyle(el).visibility === 'hidden';
}, sel);

const text = (page, sel) => page.evaluate(s => {
  const el = document.querySelector(s);
  return el ? el.textContent : null;
}, sel);

const toast = page => page.evaluate(() => {
  const el = document.querySelector('[data-ind-ui="toast"]');
  // The message is the first thing in it; a button (Undo) may follow.
  return el && el.style.opacity === '1' ? el.firstChild.textContent : null;
});

/**
 * The browsers a suite runs in, as [name, type] pairs. All of them, unless
 * TEST_BROWSER names one: the runner uses that to give each browser its own
 * process, so a long suite's two halves run side by side.
 */
function browsersToTest(types) {
  const only = process.env.TEST_BROWSER;
  return Object.entries(types).filter(([name]) => !only || name === only);
}

module.exports = { browsersToTest, mockPage, REPO, IG, IG_URL, X, X_URL, FIXTURE, engineSource, serveFixture, serveXFixture, createReporter, gotoSafe, hidden, text, toast };
