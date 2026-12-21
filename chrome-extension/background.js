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

const QUIET_REASONS = ['unpaired', 'not_recording'];

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || (message.type !== 'quiet-feed:save' && message.type !== 'quiet-feed:unsave')) return;
  const undo = message.type === 'quiet-feed:unsave';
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
      // Undo asks for the same post to be taken back.
      type: undo ? 'unsave' : 'save',
      tabId: tab.id,
      platform: site.id,
      item_id: message.id,
      url: message.url,
      at: typeof message.at === 'number' ? message.at : Date.now(),
    }, (reply) => {
      // No answer at all means Rot Report isn't installed: say nothing of it.
      if (chrome.runtime.lastError || !reply) return sendResponse(false);
      if (reply.ok === true) return sendResponse(true);
      // An undo is either done or not; there is no bookmark to fall back on.
      if (undo) return sendResponse(false);
      // Switched off or never set up is your own choice, so that is quiet
      // too. Anything else is Rot Report failing to take a post it should
      // have, and the page tells you the save went to the site.
      sendResponse(QUIET_REASONS.indexOf(reply.reason) === -1 ? 'declined' : false);
    });
  } catch (e) {
    sendResponse(false);
    return;
  }
  return true;
});

// Rot Report saves a post by itself when you press the site's own bookmark.
// It says so here, { type: 'saved', tabId, item_id }, and the page shows a
// message. Only Rot Report is listened to, and only the post's id is passed
// on. Answers { ok: true } when the message was shown.
function onRotReportMessage(message, sender, sendResponse) {
  if (!sender || sender.id !== ROT_REPORT_ID || !message || message.type !== 'saved') return;
  if (!Number.isInteger(message.tabId) || typeof message.item_id !== 'string' || !message.item_id) {
    sendResponse({ ok: false });
    return;
  }
  chrome.tabs.sendMessage(message.tabId, { type: 'quiet-feed:saved', id: message.item_id }, { frameId: 0 }, (shown) => {
    // No answer: Quiet Feed isn't running in that tab.
    sendResponse({ ok: !chrome.runtime.lastError && shown === true });
  });
  return true;
}
chrome.runtime.onMessageExternal.addListener(onRotReportMessage);
