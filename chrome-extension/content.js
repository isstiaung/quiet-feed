/**
 * Content script — bridges chrome.storage with the shared filter engine.
 * Loaded on all instagram.com pages at document_start.
 */

(function () {
  'use strict';

  const FILTERS = window.__INSTA_FILTERS;
  const injector = window.__INSTA_INJECTOR;

  // If the shared scripts failed to load (load-order / CSP), bail loudly
  // instead of throwing an uncaught TypeError.
  if (!FILTERS || !injector) {
    console.warn('[Insta No Distraction] filter engine not available; skipping.');
    return;
  }

  const KEYS = ['enabledFilters', 'filterSettings'];

  // Missing entries fall back to each filter's default inside the engine.
  chrome.storage.sync.get(KEYS, (result) => {
    injector.initFilters(FILTERS, result.enabledFilters || {}, result.filterSettings || {});
  });

  // Apply popup changes live.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || (!changes.enabledFilters && !changes.filterSettings)) return;
    chrome.storage.sync.get(KEYS, (result) => {
      injector.updateFilters(result.enabledFilters || {}, result.filterSettings || {});
    });
  });
})();
