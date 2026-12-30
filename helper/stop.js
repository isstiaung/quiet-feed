/**
 * The page the helper shows in a tab once a site's time for the day is used
 * up. It is the helper's own page: nothing of the site is on it.
 */
'use strict';
const { SITES, withDefaults, usageFor, overLimit } = self.QuietFeedHelper;

async function draw() {
  const id = new URLSearchParams(location.search).get('site');
  const site = Object.prototype.hasOwnProperty.call(SITES, id) ? SITES[id] : null;
  const title = document.getElementById('title');
  const text = document.getElementById('text');
  const go = document.getElementById('go');
  const foot = document.getElementById('foot');
  if (!site) {
    title.textContent = 'Quiet Feed helper';
    text.textContent = 'This page is shown when a daily time limit is used up.';
    go.hidden = true;
    return;
  }
  const stored = await chrome.storage.local.get(['settings', 'usage']);
  const settings = withDefaults(stored.settings);
  const usage = usageFor(stored.usage, Date.now());
  if (overLimit(id, settings, usage)) {
    document.title = title.textContent = 'Time\'s up for today';
    text.textContent = 'You gave ' + site.label + ' ' + settings[id].limitMinutes + ' minutes a day, and today\'s are used.';
    go.textContent = 'Open messages';
    go.href = site.messages;
    foot.hidden = false;
  } else {
    // A new day, or the limit was changed while this page was open.
    document.title = title.textContent = 'You have time again';
    text.textContent = site.label + ' is open again.';
    go.textContent = 'Go to ' + site.label;
    go.href = site.home;
    foot.hidden = true;
  }
}

chrome.storage.onChanged.addListener(draw);
draw();

// Tell the background part this page is up, so it can tell a press of Back
// from here apart from a later visit to the same address.
chrome.runtime.sendMessage({ shown: 'stop' }).catch(() => {});
