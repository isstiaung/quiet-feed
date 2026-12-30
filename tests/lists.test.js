/**
 * The lists: every line is in an allowed form, helper/lists.js is up to
 * date, and each list hides exactly what tests/expected.js says on the sample
 * pages, in three browser engines.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const playwright = require('playwright');
const L = require('../scripts/lists');
const { ROOT, PAGES, WIDTHS, sample, sampleFor, hiddenIds, createReporter } = require('./pages');
const { applyRules } = require('./reference');
const SHAPES = require('./shapes');
const { EXPECTED, NEVER, KNOWN_WRONG } = require('./expected');

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const union = lists => [...new Set(lists.flat())].sort();

function formChecks(check) {
  const topics = L.topicFiles();
  for (const file of topics) {
    const list = L.readList(file);
    check('form', file + ' has only allowed lines', list.errors.length === 0, list.errors.join(' | '));
  }
  check('form', 'every topic list has expectations', same(topics, Object.keys(EXPECTED).sort()), topics.join() + ' vs ' + Object.keys(EXPECTED).join());

  // Lines the check must refuse. Each is a mistake that was made or nearly made.
  const refused = {
    'a rule after a text test (hid a whole feed in Brave)': 'www.instagram.com##main span:has-text(/^Suggested posts$/):upward(1) ~ div',
    'a backslash in the words': 'www.instagram.com##main span:has-text(/^\\d+ likes$/)',
    'a text test inside :has()': 'www.instagram.com##article:has(span:has-text(/^Suggested for you$/))',
    'a rule for some addresses only': 'www.instagram.com##:matches-path(/^\\/$/) article',
    'a rule for some widths only': 'www.instagram.com##a[href="/explore/"]:matches-media((min-width: 768px))',
    'words without slashes': 'www.instagram.com##main span:has-text(Suggested for you)',
    'a script': 'www.instagram.com##+js(set-constant, foo, true)',
    'a rule that removes instead of hiding': 'www.instagram.com##article:remove()',
    'a rule that restyles': 'www.instagram.com##article:style(opacity: 0)',
    'a network rule': '||instagram.com/reels^',
    'a network rule with options': '||instagram.com/ajax/bz$xmlhttprequest',
    'an exception': 'www.instagram.com#@#article',
    'another site': 'facebook.com##article',
    'every site': '##article',
    'a subdomain of the wrong form': 'instagram.com##article',
    'an ad rule': 'www.instagram.com##article:has(span[aria-label="Sponsored"])',
    'an ad rule by words': 'www.instagram.com##article span:has-text(/^Ad$/):upward(article)',
    'a paid offer': 'www.instagram.com##a[href^="/i/premium"]',
    'an app promotion': 'www.instagram.com##a[href*="threads.net"]',
    'an xpath': 'www.instagram.com##:xpath(//article)',
    'a test inside :upward()': 'www.instagram.com##span:has-text(/^x$/):upward(div:has-text(/y/))',
    'two text tests': 'www.instagram.com##span:has-text(/^x$/):has-text(/^y$/)',
    'a trailing space': 'www.instagram.com##article ',
    'a rule after :upward(), with a bracket to hide it': 'www.instagram.com##span:has-text(/^x$/):upward(1) ~ div:not(.a)',
    'a selector after :upward()': 'www.instagram.com##div:has-text(/^x$/):upward(div) span',
    'a text test inside :has(), with :upward()': 'www.instagram.com##article:has(span:has-text(/^x$/):upward(1))',
    'more levels up than 8': 'www.instagram.com##span:has-text(/^x$/):upward(9)',
    'no levels up': 'www.instagram.com##span:has-text(/^x$/):upward(0)',
    'a test nobody tried (:matches-css-before)': 'www.instagram.com##div:matches-css-before(content: x)',
    'a pseudo-class nobody tried (:hover)': 'www.instagram.com##div:hover',
    'a pseudo-element': 'www.instagram.com##div::before',
    'a rule on the page source (##^)': 'www.instagram.com##^script',
    'a rule on response headers': 'www.instagram.com##^responseheader(set-cookie)',
    'words that are not anchored': 'www.instagram.com##span:has-text(/Suggested/)',
    'words that are "anything but"': 'www.instagram.com##span:has-text(/^[^~]+$/)',
    'words anchored at one end only': 'www.instagram.com##span:has-text(/^Suggested/)',
    'a paid badge offer': 'www.instagram.com##a[href="/accounts/meta_verified/"]',
    'a directive': '!#include other.txt',
    'two ## in one line': 'www.instagram.com##a##b',
    'a style block': 'www.instagram.com##div{display:none}',
    'a web address inside :matches-css()': 'www.instagram.com##div:matches-css(background: url(http://x))',
    'a letter from another alphabet': 'www.instagram.com##d\u0456v',
    'a Windows line ending': 'www.instagram.com##div\r',
    'a tab': 'www.instagram.com##div\tspan',
    'a site with a wildcard': 'instagram.*##article',
    'a site left out': 'www.instagram.com,~www.instagram.com##article',
    'a second site in an Instagram list': 'www.instagram.com,example.com##article',
    'two selectors with a comma, one with a text test': 'www.instagram.com##main article, span:has-text(/^zzz$/)',
    'two plain selectors with a comma': 'www.instagram.com##a, b',
    'a comma inside :upward()': 'www.instagram.com##span:has-text(/^x$/):upward(div, main)',
    'words split by | outside brackets': 'www.instagram.com##span:has-text(/^Suggested for you$|e|^x$/):upward(8)',
    'words that match anything': 'www.instagram.com##span:has-text(/^.*$/)',
    'words that match nothing at all': 'www.instagram.com##span:has-text(/^(x)?$/)',
    'an attribute name another blocker reads as a text test': 'www.instagram.com##div[-ext-contains="/e/"]',
    'another such attribute': 'www.instagram.com##article[-ext-has="span:contains(Suggested)"]',
    'an attribute value without quotes': 'www.instagram.com##a[href=/x/]',
    'a header line that sends the list elsewhere': '! Redirect: https://example.com/other-list.txt',
    'a comment that hides a second line': '! note\r||instagram.com^$document',
    'a header line after the first rule': 'www.instagram.com##a\n! Expires: 400 days',
    'a second Expires line': '! Expires: 1 day',
    'a "not containing" test before words, which AdGuard misreads': 'www.instagram.com##main div:not(:has(time)) > div > span:has-text(/^Your note$/):upward(2)',
    'a header line with extra spaces': '!   Redirect : https://example.com/other-list.txt',
    'a comment in another alphabet': '! \u0456',
  };

  const header = '! Title: Quiet Feed: test\n! Description: test\n! Homepage: ' + L.HOMEPAGE + '\n! Expires: 1 day\n';
  const slow = L.readList('instagram-test.txt', header.replace('! Expires: 1 day', '! Expires: 30 days') + 'www.instagram.com##main article\n');
  check('form', 'refuses a list that asks to be checked less often than daily', slow.errors.length > 0, 'accepted');
  for (const [what, line] of Object.entries(refused)) {
    const result = L.readList('instagram-test.txt', header + line + '\n');
    check('form', 'refuses ' + what, result.errors.length > 0, 'accepted: ' + line);
  }
  const accepted = [
    'www.instagram.com##main article',
    'www.instagram.com##[aria-label="Timeline: Trending now"]',
    'www.instagram.com##li:nth-child(2) > a:not([href^="/p/"])',
    'www.instagram.com##span:has-text(/^(a|b) [0-9]+$/i):upward(div[data-x="a(b"])',
    'www.instagram.com##div:matches-css(background-color: rgb(255, 48, 64))',
  ];
  for (const line of accepted) {
    const fine = L.readList('instagram-test.txt', header + line + '\n');
    check('form', 'accepts ' + line, fine.errors.length === 0, fine.errors.join(' | '));
  }
  check('form', 'refuses a list with no title', L.readList('instagram-test.txt', 'www.instagram.com##main article\n').errors.length > 0, 'accepted');
  check('form', 'refuses a repeated rule', L.readList('instagram-test.txt', header + 'www.instagram.com##main article\nwww.instagram.com##main article\n').errors.length > 0, 'accepted');
  check('form', 'refuses an X rule in an Instagram list', L.readList('instagram-test.txt', header + 'x.com,twitter.com##main article\n').errors.length > 0, 'accepted');
}

async function engineChecks(engine, check) {
  const browser = await playwright[engine].launch();
  const context = await browser.newContext();
  await context.route('**/*', route => {
    const id = sampleFor(new URL(route.request().url()).hostname);
    return id ? route.fulfill({ status: 200, contentType: 'text/html', body: sample(id) }) : route.abort();
  });
  const page = await context.newPage();
  const topics = L.topicFiles().map(f => L.readList(f));

  // Every selector must be one this engine understands.
  await page.goto('https://www.instagram.com/');
  for (const list of topics) {
    const bad = await page.evaluate(rules => rules.flatMap(r => {
      const out = [];
      try { document.querySelector(r.base); } catch (e) { out.push(r.base); }
      if (typeof r.upward === 'string') { try { document.body.closest(r.upward); } catch (e) { out.push(r.upward); } }
      return out;
    }), list.rules);
    check(engine, list.file + ': the browser understands every selector', bad.length === 0, bad.join(' | '));
  }

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const p of PAGES) {
      await page.goto(p.url);
      const before = await page.evaluate(hiddenIds);
      check(engine, `${p.name} @${width}: nothing is hidden before a list is added`, before.length === 0, before.join());
      const mine = topics.filter(l => l.site === p.site);
      for (const list of mine) {
        await page.goto(p.url);
        const problems = await page.evaluate(applyRules, list.rules);
        const got = await page.evaluate(hiddenIds);
        const want = EXPECTED[list.file][p.name] || [];
        check(engine, `${list.file} on ${p.name} @${width}`, problems.length === 0 && same(got, want), `hid [${got}] wanted [${want}] ${problems.join(' | ')}`);
      }
      // Every list for this site at once: the same as each on its own, together.
      await page.goto(p.url);
      await page.evaluate(applyRules, mine.flatMap(l => l.rules));
      const got = await page.evaluate(hiddenIds);
      const want = union(mine.map(l => EXPECTED[l.file][p.name] || []));
      check(engine, `every ${p.site} list on ${p.name} @${width}`, same(got, want), `hid [${got}] wanted [${want}]`);
      const wrong = NEVER[p.site].filter(id => got.includes(id));
      check(engine, `every ${p.site} list on ${p.name} @${width}: nothing on the never-hide list is hidden`, wrong.length === 0, 'hid ' + wrong.join());
    }
  }
  // Page shapes the samples don't have, where a rule could hide too much.
  for (const shape of SHAPES) {
    const site = L.siteOf(shape.list);
    await page.goto(site === 'x' ? 'https://x.com/home' : 'https://www.instagram.com/');
    await page.setContent('<!doctype html><body>' + shape.html + '</body>');
    await page.evaluate(applyRules, L.readList(shape.list).rules);
    const got = await page.evaluate(hiddenIds);
    const lost = shape.stay.filter(id => got.includes(id));
    const kept = (shape.hide || []).filter(id => !got.includes(id));
    check(engine, `${shape.list}, if ${shape.name}`, lost.length === 0 && kept.length === 0, `hid [${lost}] left [${kept}]`);
  }
  // A list for one site does nothing on the other.
  await page.goto('https://x.com/home');
  await page.evaluate(applyRules, topics.filter(l => l.site === 'instagram').flatMap(l => l.rules));
  check(engine, 'the Instagram lists hide nothing on X', (await page.evaluate(hiddenIds)).length === 0, 'something hidden');
  await page.goto('https://www.instagram.com/');
  await page.evaluate(applyRules, topics.filter(l => l.site === 'x').flatMap(l => l.rules));
  check(engine, 'the X lists hide nothing on Instagram', (await page.evaluate(hiddenIds)).length === 0, 'something hidden');
  await browser.close();
}

(async () => {
  const reporter = createReporter();
  formChecks(reporter.check);
  // Every id in the expectations and in NEVER must exist in a sample, or a typo would pass silently.
  const ids = { instagram: sample('instagram'), x: sample('x') };
  for (const [file, pages] of Object.entries(EXPECTED)) {
    const missing = union(Object.values(pages)).filter(id => !ids[L.siteOf(file)].includes(`id="${id}"`));
    reporter.check('form', file + ': every expected id is in the sample page', missing.length === 0, missing.join());
  }
  for (const site of Object.keys(NEVER)) {
    const missing = NEVER[site].filter(id => !ids[site].includes(`id="${id}"`));
    reporter.check('form', site + ': every "never hide" id is in the sample page', missing.length === 0, missing.join());
    const all = union(Object.entries(EXPECTED).filter(([f]) => L.siteOf(f) === site).flatMap(([, pages]) => Object.values(pages)));
    const clash = NEVER[site].filter(id => all.includes(id));
    reporter.check('form', site + ': nothing is both expected hidden and never to be hidden', clash.length === 0, clash.join());
    const unknown = KNOWN_WRONG[site].filter(id => !all.includes(id));
    reporter.check('form', site + ': every known wrong hide is still in the expectations', unknown.length === 0, unknown.join());
  }
  // An empty list must not pass: every topic list hides something somewhere.
  for (const [file, pages] of Object.entries(EXPECTED)) {
    reporter.check('form', file + ' is expected to hide something', union(Object.values(pages)).length > 0, 'nothing');
  }
  const engines = (process.env.ENGINES || 'chromium,firefox,webkit').split(',');
  for (const engine of engines) await engineChecks(engine, reporter.check);
  reporter.finish('list');
})().catch(e => { console.error(e); process.exit(1); });
