import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Linking, Platform, StyleSheet, View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import WebViewScreen, { OpenedLink } from './src/screens/WebViewScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import { EnabledMap, SettingsMap } from './src/utils/filters';
import { loadFilters, loadSettings, saveFilters, saveSettings } from './src/utils/storage';
import type { PageState } from './src/utils/settingsView';
import { readLink } from './src/utils/incomingLink';
import { reporter } from './src/report';
import { matchBackgroundSend } from './src/backgroundSend';
import { useTheme } from './src/theme';

/** How often waiting records are sent while the app is open. */
const SYNC_EVERY_MS = 5 * 60_000;
/** How often waiting records are written to storage. */
const SAVE_EVERY_MS = 30_000;

export interface Config {
  enabledMap: EnabledMap;
  settings: SettingsMap;
}

/**
 * Owns the filter choices and which screen is showing. The sites stay
 * mounted behind Settings, so going there and back keeps your place.
 */
export default function App() {
  const theme = useTheme();
  const [screen, setScreen] = useState<'webview' | 'settings'>('webview');
  // null until the saved choices are read, so nothing renders with defaults
  // that a late read would then replace.
  const [config, setConfig] = useState<Config | null>(null);
  // Settings opens on the site you were looking at, with what each loaded
  // site's page says it is doing (asked afresh each time Settings opens).
  const [settingsSite, setSettingsSite] = useState('');
  const [pageStates, setPageStates] = useState<Record<string, PageState | null>>({});
  const openSettings = useCallback((siteId: string, loaded: string[]) => {
    setSettingsSite(siteId);
    setPageStates(Object.fromEntries(loaded.map(id => [id, null])));
    setScreen('settings');
  }, []);
  // Closed, the answers are dropped, so a page can't keep the app redrawing.
  const closeSettings = useCallback(() => {
    setPageStates({});
    setScreen('webview');
  }, []);
  const gotPageState = useCallback((siteId: string, state: PageState) => {
    setPageStates(current => (siteId in current ? { ...current, [siteId]: state } : current));
  }, []);

  // A link to one of the sites, tapped in another app or sent here with
  // Share, opens in the app (see incomingLink.ts for what is accepted).
  const [link, setLink] = useState<OpenedLink | null>(null);
  useEffect(() => {
    const take = (text: unknown) => {
      const found = readLink(text);
      if (!found) return false;
      setLink(last => ({ ...found, n: (last ? last.n : 0) + 1 }));
      // The page shows, even if Settings was open.
      setPageStates({});
      setScreen('webview');
      return true;
    };
    // What was shared is read once and then forgotten, so coming back to
    // the app later doesn't open it again.
    const takeShared = () => {
      try {
        const shared = Sharing.getSharedPayloads();
        if (!shared.length) return;
        Sharing.clearSharedPayloads();
        for (const item of shared) {
          if ((item.shareType === 'text' || item.shareType === 'url') && take(item.value)) return;
        }
      } catch (e) { /* nothing shared, or sharing isn't available */ }
    };
    void Linking.getInitialURL().then(url => { take(url); }).catch(() => undefined);
    takeShared();
    const links = Linking.addEventListener('url', event => {
      take(event.url);
      takeShared();
    });
    const state = AppState.addEventListener('change', next => {
      if (next === 'active') takeShared();
    });
    return () => {
      links.remove();
      state.remove();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Reporting is off unless switched on; trouble reading its saved state
    // must not keep the app from opening.
    Promise.all([loadFilters(), loadSettings(), reporter.ensureLoaded().catch(() => undefined)]).then(([enabledMap, settings]) => {
      if (!cancelled) setConfig({ enabledMap, settings });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Reporting to Rot Report, when the user has switched it on: send what is
  // waiting when the app opens, every few minutes while it is open, and
  // when it is put away. With reporting off these calls do nothing.
  const [appActive, setAppActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    if (!config) return;
    void reporter.sync();
    // The background job exists only while reporting is on and paired.
    void matchBackgroundSend();
    const unsubscribe = reporter.subscribe(() => void matchBackgroundSend());
    const sync = setInterval(() => void reporter.sync(), SYNC_EVERY_MS);
    const save = setInterval(() => void reporter.saveRecords(), SAVE_EVERY_MS);
    const subscription = AppState.addEventListener('change', next => {
      setAppActive(next === 'active');
      if (next === 'active') {
        void reporter.sync();
      } else {
        // Saved and sent at once: Android stops this app's timers while it
        // is in the background, so a delay would wait until you came back.
        // The pages hand over their last records a moment later; each of
        // those is saved as it arrives (see WebViewScreen).
        void reporter.saveRecords();
        void reporter.sync();
      }
    });
    return () => {
      unsubscribe();
      clearInterval(sync);
      clearInterval(save);
      subscription.remove();
    };
  }, [config !== null]);

  // Android back closes Settings instead of leaving the app.
  useEffect(() => {
    if (Platform.OS !== 'android' || screen !== 'settings') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSettings();
      return true;
    });
    return () => subscription.remove();
  }, [screen, closeSettings]);

  const changeEnabled = useCallback((enabledMap: EnabledMap) => {
    setConfig(current => (current ? { ...current, enabledMap } : current));
    saveFilters(enabledMap);
  }, []);

  const changeSettings = useCallback((settings: SettingsMap) => {
    setConfig(current => (current ? { ...current, settings } : current));
    saveSettings(settings);
  }, []);

  if (!config) {
    return (
      <SafeAreaProvider>
        <View style={[styles.loading, { backgroundColor: theme.surface }]}>
          <ActivityIndicator color={theme.muted} />
        </View>
      </SafeAreaProvider>
    );
  }

  // The app draws edge to edge, so the clock and status icons take the
  // colour that shows on the header, and each screen keeps clear of the
  // system bars.
  return (
    <SafeAreaProvider>
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
      <View style={[styles.fill, screen !== 'webview' && styles.hidden]}>
        <WebViewScreen
          config={config}
          active={screen === 'webview'}
          appActive={appActive}
          reporter={reporter}
          link={link}
          onOpenSettings={openSettings}
          onPageState={gotPageState}
        />
      </View>
      {screen === 'settings' ? (
        <SettingsScreen
          enabledMap={config.enabledMap}
          settings={config.settings}
          onChangeEnabled={changeEnabled}
          onChangeSettings={changeSettings}
          site={settingsSite}
          pageStates={pageStates}
          reporter={reporter}
          onBack={closeSettings}
        />
      ) : null}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  hidden: {
    display: 'none',
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
