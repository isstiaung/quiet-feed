import AsyncStorage from '@react-native-async-storage/async-storage';
import { EnabledMap, getDefaults } from './filters';

const STORAGE_KEY = 'enabledFilters';

export async function loadFilters(): Promise<EnabledMap> {
  const stored = await AsyncStorage.getItem(STORAGE_KEY);
  if (stored) {
    return JSON.parse(stored);
  }
  return getDefaults();
}

export async function saveFilters(enabledMap: EnabledMap): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(enabledMap));
}
