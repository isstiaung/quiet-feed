/**
 * Service worker — fills in defaults when the extension is updated, and
 * hands saved posts to Rot Report (see the end of this file).
 *
 * Existing choices are kept. Filters added since the last version get their
 * default, except for someone who had switched every filter off.
 *
 * Nothing is written on a first install, or when nothing has been saved yet.
 * On a second computer the choices synced from the first may not have
 * arrived when this runs; writing defaults then would be the newest write
 * and could replace those choices everywhere. The page and the popup fill in
 * defaults themselves whenever they read.
 */

importScripts('shared/filters.js');

chrome.runtime.onInstalled.addListener((details) => {
  if (details && details.reason === 'install') return;
  const { resolveEnabled, resolveSettings } = self.__INSTA_FILTER_STATE;
  chrome.storage.sync.get(['enabledFilters', 'filterSettings'], (result) => {
    if (chrome.runtime.lastError || !result || !result.enabledFilters) return;
    chrome.storage.sync.set({
      enabledFilters: resolveEnabled(result.enabledFilters),
      filterSettings: resolveSettings(result.filterSettings),
    });
  });
});

// Save in One at a Time. Rot Report is a separate extension; this one talks
// to it directly, so nothing about a save is written on the page. Rot Report
// answers { ok: true } only once it has recorded the post from that tab.
// Anything else (not installed, not recording, an error, no answer) is "not
// kept", and the page then presses the site's own bookmark.
const ROT_REPORT_ID = 'nhcejipnkmlobheepoiljoggjffamkjp';

function siteOf(address) {
  try {
    return self.__INSTA_FILTER_STATE.siteForHost(new URL(address).hostname);
  } catch (e) {
    return null;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'quiet-feed:save') return;
  const tab = sender && sender.tab;
  const site = sender && sender.frameId === 0 ? siteOf(sender.url) : null;
  const post = siteOf(message.url);
  // Only a post on the site's own pages, from the tab's main page.
  if (!tab || !site || !post || post.id !== site.id || typeof message.id !== 'string' || !message.id) {
    sendResponse(false);
    return;
  }
  try {
    chrome.runtime.sendMessage(ROT_REPORT_ID, {
      type: 'save',
      tabId: tab.id,
      platform: site.id,
      item_id: message.id,
      url: message.url,
      at: typeof message.at === 'number' ? message.at : Date.now(),
    }, (reply) => {
      sendResponse(!chrome.runtime.lastError && !!reply && reply.ok === true);
    });
  } catch (e) {
    sendResponse(false);
    return;
  }
  return true;
});
