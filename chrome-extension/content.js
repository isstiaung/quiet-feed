/**
 * Content script — bridges chrome.storage with the shared filter engine.
 * Loaded on all instagram.com pages.
 */

(function () {
  'use strict';

  const FILTERS = window.__INSTA_FILTERS;
  const { initFilters, updateFilters } = window.__INSTA_INJECTOR;

  // Load saved preferences and start filtering
  chrome.storage.sync.get('enabledFilters', (result) => {
    const enabledMap = result.enabledFilters || getDefaults();
    initFilters(FILTERS, enabledMap);
  });

  // Listen for changes from popup
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.enabledFilters) {
      updateFilters(changes.enabledFilters.newValue);
    }
  });

  function getDefaults() {
    const defaults = {};
    for (const filter of FILTERS) {
      defaults[filter.id] = filter.defaultEnabled;
    }
    return defaults;
  }
})();
