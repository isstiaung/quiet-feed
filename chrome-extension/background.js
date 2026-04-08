/**
 * Service worker — sets default preferences on install.
 */

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.get('enabledFilters', (result) => {
    if (!result.enabledFilters) {
      // Set all filters enabled by default
      chrome.storage.sync.set({
        enabledFilters: {
          reels: true,
          ads: true,
          explore: true,
          suggestedPosts: true,
          stories: true,
          shopping: true,
          likeCounts: true,
          suggestedAccounts: true,
          threadsPromos: true,
          notificationBadges: true,
        },
      });
    }
  });
});
