/**
 * Content script — bridges chrome.storage with the shared filter engine.
 * Loaded on every supported site's pages at document_start.
 */

(function () {
  'use strict';

  const FILTERS = window.__INSTA_FILTERS;
  const injector = window.__INSTA_INJECTOR;

  // If the shared scripts failed to load (load-order / CSP), bail loudly
  // instead of throwing an uncaught TypeError.
  if (!FILTERS || !injector) {
    console.warn('[Quiet Feed] filter engine not available; skipping.');
    return;
  }

  const KEYS = ['enabledFilters', 'filterSettings'];

  // Today's count for the daily limit lives in the extension's own storage,
  // one entry per site, where the site's scripts can neither read it nor
  // change it. The engine reads and writes through this copy in memory.
  const site = window.__INSTA_FILTER_STATE.siteForHost(location.hostname);
  const USAGE_KEY = 'usage:' + (site ? site.id : location.hostname);
  let usage = null;
  const usageStore = {
    read: () => usage,
    write: (text) => {
      usage = text;
      chrome.storage.local.set({ [USAGE_KEY]: text });
    },
  };

  // Save in One at a Time offers the post to Rot Report, if that extension
  // is installed and recording this tab. The background worker asks it; the
  // answer is true only when Rot Report has the post, and 'declined' when
  // Rot Report is recording but couldn't take it. Nothing about a save is
  // written on the page.
  const keepPost = (post) => new Promise((resolve) => {
    // A post with no address can't be handed over.
    if (!post || !post.id || !post.url) return resolve(false);
    try {
      chrome.runtime.sendMessage(
        { type: 'quiet-feed:save', id: post.id, url: post.url, at: Date.now() },
        (kept) => resolve(chrome.runtime.lastError ? false : kept === true || kept === 'declined' ? kept : false)
      );
    } catch (e) {
      resolve(false);
    }
  });

  // Undo on such a save asks Rot Report to take it back. True only when it
  // did; an older Rot Report doesn't know the question and doesn't answer.
  const unkeepPost = (post) => new Promise((resolve) => {
    if (!post || !post.id || !post.url) return resolve(false);
    try {
      chrome.runtime.sendMessage(
        { type: 'quiet-feed:unsave', id: post.id, url: post.url, at: Date.now() },
        (undone) => resolve(chrome.runtime.lastError ? false : undone === true)
      );
    } catch (e) {
      resolve(false);
    }
  });

  // Both reads are asked for at once; the engine starts when both are in.
  // Missing entries fall back to each filter's default inside the engine.
  let choices = null;
  let usageRead = false;
  const begin = () => {
    if (!choices || !usageRead) return;
    injector.setUsageStore(usageStore);
    injector.setSaver(keepPost, unkeepPost);
    injector.initFilters(FILTERS, choices.enabledFilters || {}, choices.filterSettings || {});
  };
  chrome.storage.local.get(USAGE_KEY, (kept) => {
    usage = (!chrome.runtime.lastError && kept && typeof kept[USAGE_KEY] === 'string') ? kept[USAGE_KEY] : null;
    usageRead = true;
    begin();
  });
  chrome.storage.sync.get(KEYS, (result) => {
    choices = result || {};
    begin();
  });

  // The popup asks what the engine is doing on this tab; the background
  // worker passes on that Rot Report kept a post.
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message && message.type === 'quiet-feed:saved') {
      sendResponse(injector.noteSaved(message.id));
      return;
    }
    if (!message || message.type !== 'quiet-feed:inspect') return;
    sendResponse(injector.inspect());
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    // Another tab on the same site counted some time: take its total, so two
    // tabs add to one count.
    if (area === 'local' && changes[USAGE_KEY]) {
      usage = typeof changes[USAGE_KEY].newValue === 'string' ? changes[USAGE_KEY].newValue : null;
      return;
    }
    // Apply popup changes live.
    if (area !== 'sync' || (!changes.enabledFilters && !changes.filterSettings)) return;
    chrome.storage.sync.get(KEYS, (result) => {
      injector.updateFilters(result.enabledFilters || {}, result.filterSettings || {});
    });
  });
})();
