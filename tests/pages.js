/**
 * The sample pages the lists are tried on, and helpers shared by the tests.
 * No real site is ever contacted: every address below is answered with an
 * invented page from samples/.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const sample = id => fs.readFileSync(path.join(ROOT, 'samples', id + '.html'), 'utf8');

const PAGES = [
  { name: 'instagram feed', site: 'instagram', url: 'https://www.instagram.com/' },
  { name: 'instagram profile', site: 'instagram', url: 'https://www.instagram.com/alice/' },
  { name: 'instagram messages', site: 'instagram', url: 'https://www.instagram.com/direct/inbox/' },
  { name: 'instagram reel page', site: 'instagram', url: 'https://www.instagram.com/reel/lnk1/' },
  { name: 'x home', site: 'x', url: 'https://x.com/home' },
  { name: 'x home, list layout', site: 'x', url: 'https://x.com/home?layout=list' },
  { name: 'x explore', site: 'x', url: 'https://x.com/explore' },
  { name: 'x profile', site: 'x', url: 'https://x.com/friend' },
  { name: 'x followers', site: 'x', url: 'https://x.com/friend/followers' },
];
const WIDTHS = [1280, 390];

/** Which sample answers a host name, or null for a host we don't imitate. */
function sampleFor(host) {
  if (/^(www\.)?instagram\.com$/.test(host)) return 'instagram';
  if (/^((www|mobile)\.)?(x|twitter)\.com$/.test(host)) return 'x';
  return null;
}

/**
 * Runs in the page: the ids of everything a person can no longer see. That is
 * anything that takes no space, and anything left as an empty box: it has no
 * words of its own and everything inside it is gone.
 */
function hiddenIds() {
  const gone = el => el.getClientRects().length === 0;
  const emptied = el => {
    if (!el.children.length) return false;
    for (const node of el.childNodes) if (node.nodeType === 3 && node.textContent.trim()) return false;
    return [...el.children].every(child => gone(child) || emptied(child));
  };
  return [...document.querySelectorAll('[id]')]
    .filter(e => !['SCRIPT', 'STYLE'].includes(e.tagName) && (gone(e) || emptied(e)))
    .map(e => e.id)
    .sort();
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
      return failed.length;
    },
  };
}

module.exports = { ROOT, PAGES, WIDTHS, sample, sampleFor, hiddenIds, createReporter };
