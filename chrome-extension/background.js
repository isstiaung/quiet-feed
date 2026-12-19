/**
 * Service worker — fills in defaults when the extension is updated.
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
