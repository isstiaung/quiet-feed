// Prints what the reference engine hides, per list and page. For writing tests/expected.js.
const { chromium } = require('playwright');
const L = require('../scripts/lists');
const { PAGES, sample, sampleFor, hiddenIds } = require('./pages');
const { applyRules } = require('./reference');
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route('**/*', r => { const s = sampleFor(new URL(r.request().url()).hostname); return s ? r.fulfill({ contentType: 'text/html', body: sample(s) }) : r.abort(); });
  const page = await ctx.newPage();
  const out = {};
  for (const file of L.topicFiles()) {
    const list = L.readList(file); out[file] = {};
    for (const p of PAGES.filter(p => p.site === list.site)) {
      await page.goto(p.url); const probs = await page.evaluate(applyRules, list.rules);
      if (probs.length) console.error('PROBLEM', file, probs);
      out[file][p.name] = await page.evaluate(hiddenIds);
    }
  }
  await browser.close();
  console.log(JSON.stringify(out, null, 1).replace(/\[\n\s+/g, '[').replace(/",\n\s+"/g, '", "').replace(/\n\s+\]/g, ']'));
})();
