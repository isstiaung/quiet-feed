export interface FilterRule {
  id: string;
  label: string;
  description: string;
  defaultEnabled: boolean;
}

export const FILTERS: FilterRule[] = [
  { id: 'reels', label: 'Reels', description: 'Hide Reels tab and reels in feed', defaultEnabled: true },
  { id: 'ads', label: 'Ads', description: 'Hide sponsored posts', defaultEnabled: true },
  { id: 'explore', label: 'Explore', description: 'Hide Explore/Search page', defaultEnabled: true },
  { id: 'suggestedPosts', label: 'Suggested Posts', description: 'Hide "Suggested for you" posts after feed', defaultEnabled: true },
  { id: 'stories', label: 'Stories', description: 'Hide stories tray at top of feed', defaultEnabled: true },
  { id: 'shopping', label: 'Shopping', description: 'Hide Shopping tab and shop sections', defaultEnabled: true },
  { id: 'likeCounts', label: 'Like Counts', description: 'Hide like and follower counts', defaultEnabled: true },
  { id: 'suggestedAccounts', label: 'Suggested Accounts', description: 'Hide "Follow" suggestion cards in feed', defaultEnabled: true },
  { id: 'threadsPromos', label: 'Threads Promos', description: 'Hide Threads cross-app promotions', defaultEnabled: true },
  { id: 'notificationBadges', label: 'Notification Badges', description: 'Hide red notification dots and unread counts', defaultEnabled: true },
];

export type EnabledMap = Record<string, boolean>;

export function getDefaults(): EnabledMap {
  const defaults: EnabledMap = {};
  for (const filter of FILTERS) {
    defaults[filter.id] = filter.defaultEnabled;
  }
  return defaults;
}
