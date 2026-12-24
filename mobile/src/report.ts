/**
 * The one Reporter the app uses, joined to the phone: plain settings in
 * AsyncStorage, the token in encrypted storage, waiting records in a file.
 * The logic is in utils/report/, where the tests can run it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { BUNDLED_DEFINITIONS, COLLECTOR_VERSION, DEFINITIONS_PUBLIC_KEYS } from './generated/rotReport';
import { isSiteUrl } from './utils/filters';
import { withTimeout } from './utils/report/client';
import { KeyValueStore, Reporter } from './utils/report/reporter';

const STATE_KEY = 'rotReport';
const TOKEN_KEY = 'rotReportToken';

const state: KeyValueStore = {
  get: () => AsyncStorage.getItem(STATE_KEY),
  set: value => AsyncStorage.setItem(STATE_KEY, value),
  remove: () => AsyncStorage.removeItem(STATE_KEY),
};

// Encrypted with a key held by the phone's keystore.
const token: KeyValueStore = {
  get: () => SecureStore.getItemAsync(TOKEN_KEY),
  set: value => SecureStore.setItemAsync(TOKEN_KEY, value),
  remove: () => SecureStore.deleteItemAsync(TOKEN_KEY),
};

// In the cache folder, which Android leaves out of cloud backups. The system
// may clear it when the phone is short of space; unsent records are then lost.
const recordsFile = () => new File(Paths.cache, 'rot-report-records.json');
const nextRecordsFile = () => new File(Paths.cache, 'rot-report-records.json.new');
const records: KeyValueStore = {
  async get() {
    const file = recordsFile();
    if (file.exists) return file.text();
    // A write cut short between its last two steps leaves only the new file.
    const next = nextRecordsFile();
    return next.exists ? next.text() : null;
  },
  // Written beside the real file and then moved into its place, so a write
  // cut short (the app killed) leaves the last good file or the whole new
  // one, never half of one.
  async set(value) {
    const next = nextRecordsFile();
    if (next.exists) next.delete();
    next.create();
    // Writing and moving finish later (they return promises), so each is
    // waited for: the old file must not go before the new one is whole.
    await next.write(value);
    const file = recordsFile();
    if (file.exists) file.delete();
    await next.move(file);
  },
  async remove() {
    for (const file of [recordsFile(), nextRecordsFile()]) if (file.exists) file.delete();
  },
};

/** The phone's model, to tell paired devices apart on the server's dashboard. */
function phoneModel(): string {
  const constants = Platform.constants as { Model?: string; Brand?: string } | undefined;
  const model = constants?.Model ?? '';
  return model ? `Quiet Feed on ${model}` : 'Quiet Feed';
}

export const reporter = new Reporter({
  fetch: withTimeout((url, init) => fetch(url, init)),
  now: () => Date.now(),
  state,
  token,
  records,
  collectorVersion: COLLECTOR_VERSION,
  publicKeys: DEFINITIONS_PUBLIC_KEYS,
  deviceLabel: phoneModel(),
  bundled: BUNDLED_DEFINITIONS,
  isSiteUrl,
});
