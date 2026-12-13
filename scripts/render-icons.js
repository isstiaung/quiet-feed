#!/usr/bin/env node
/**
 * Renders every icon PNG from the SVG drawings in chrome-extension/icons.
 * Edit the SVGs, then run `npm run icons`. Needs Playwright's Chromium
 * (`npx playwright install chromium`).
 *
 *   icon.svg            the icon, with its rounded background
 *   adaptive-icon.svg   Android foreground only; app.json sets the colour
 *   splash-icon.svg     shown while the app starts
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const ICONS = path.join(ROOT, 'chrome-extension/icons');

// [drawing, output, size in pixels]
const OUTPUTS = [
  ['icon.svg', 'chrome-extension/icons/icon16.png', 16],
  ['icon.svg', 'chrome-extension/icons/icon48.png', 48],
  ['icon.svg', 'chrome-extension/icons/icon128.png', 128],
  ['icon.svg', 'mobile/assets/icon.png', 1024],
  ['icon.svg', 'mobile/assets/favicon.png', 48],
  ['adaptive-icon.svg', 'mobile/assets/adaptive-icon.png', 1024],
  ['splash-icon.svg', 'mobile/assets/splash-icon.png', 200],
];

(async () => {
  const browser = await chromium.launch();
  for (const [drawing, out, size] of OUTPUTS) {
    const svg = fs.readFileSync(path.join(ICONS, drawing), 'utf8');
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(
      `<body style="margin:0"><img src="data:image/svg+xml,${encodeURIComponent(svg)}" style="display:block;width:${size}px;height:${size}px"></body>`,
    );
    await page.screenshot({ path: path.join(ROOT, out), omitBackground: true });
    await page.close();
    console.log(`wrote ${out} (${size}px)`);
  }
  await browser.close();
})();
