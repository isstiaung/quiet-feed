/**
 * Shared test helpers. Instagram is never contacted: every request to
 * www.instagram.com is answered with tests/fixture.html.
 */
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..');
const IG = 'https://www.instagram.com';
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixture.html'), 'utf8');
const IG_URL = /^https:\/\/www\.instagram\.com\//;
const X = 'https://x.com';
const X_URL = /^https:\/\/x\.com\//;
const X_FIXTURE = fs.readFileSync(path.join(__dirname, 'fixture-x.html'), 'utf8');

function engineSource() {
  return fs.readFileSync(path.join(REPO, 'shared/filters.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(REPO, 'shared/injector.js'), 'utf8');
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
  return el && el.style.opacity === '1' ? el.textContent : null;
});

module.exports = { REPO, IG, IG_URL, X, X_URL, FIXTURE, engineSource, serveFixture, serveXFixture, createReporter, gotoSafe, hidden, text, toast };
