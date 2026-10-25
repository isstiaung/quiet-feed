import AsyncStorage from '@react-native-async-storage/async-storage';
import { EnabledMap, SettingsMap, withDefaults, withSettingDefaults } from './filters';

const FILTERS_KEY = 'enabledFilters';
const SETTINGS_KEY = 'filterSettings';

async function readJson(key: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function loadFilters(): Promise<EnabledMap> {
  return withDefaults(await readJson(FILTERS_KEY));
}

export async function saveFilters(enabledMap: EnabledMap): Promise<void> {
  await AsyncStorage.setItem(FILTERS_KEY, JSON.stringify(enabledMap));
}

export async function loadSettings(): Promise<SettingsMap> {
  return withSettingDefaults(await readJson(SETTINGS_KEY));
}

export async function saveSettings(settings: SettingsMap): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
