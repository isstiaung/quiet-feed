/**
 * Service worker — fills in defaults on install and update.
 * Existing choices are kept. Filters added since the last version get their
 * default, except for someone who had switched every filter off.
 */

importScripts('shared/filters.js');

chrome.runtime.onInstalled.addListener(() => {
  const { resolveEnabled, resolveSettings } = self.__INSTA_FILTER_STATE;
  chrome.storage.sync.get(['enabledFilters', 'filterSettings'], (result) => {
    chrome.storage.sync.set({
      enabledFilters: resolveEnabled(result.enabledFilters),
      filterSettings: resolveSettings(result.filterSettings),
    });
  });
});
