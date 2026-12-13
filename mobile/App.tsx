import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import WebViewScreen from './src/screens/WebViewScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import { EnabledMap, SettingsMap } from './src/utils/filters';
import { loadFilters, loadSettings, saveFilters, saveSettings } from './src/utils/storage';

export interface Config {
  enabledMap: EnabledMap;
  settings: SettingsMap;
}

/**
 * Owns the filter choices and which screen is showing. The sites stay
 * mounted behind Settings, so going there and back keeps your place.
 */
export default function App() {
  const [screen, setScreen] = useState<'webview' | 'settings'>('webview');
  // null until the saved choices are read, so nothing renders with defaults
  // that a late read would then replace.
  const [config, setConfig] = useState<Config | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadFilters(), loadSettings()]).then(([enabledMap, settings]) => {
      if (!cancelled) setConfig({ enabledMap, settings });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Android back closes Settings instead of leaving the app.
  useEffect(() => {
    if (Platform.OS !== 'android' || screen !== 'settings') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setScreen('webview');
      return true;
    });
    return () => subscription.remove();
  }, [screen]);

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
        <View style={styles.loading}>
          <ActivityIndicator color="#8e8e8e" />
        </View>
      </SafeAreaProvider>
    );
  }

  // The app draws edge to edge on a white header, so the clock and status
  // icons need to be dark, and each screen keeps clear of the system bars.
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <View style={[styles.fill, screen !== 'webview' && styles.hidden]}>
        <WebViewScreen
          config={config}
          active={screen === 'webview'}
          onOpenSettings={() => setScreen('settings')}
        />
      </View>
      {screen === 'settings' ? (
        <SettingsScreen
          enabledMap={config.enabledMap}
          settings={config.settings}
          onChangeEnabled={changeEnabled}
          onChangeSettings={changeSettings}
          onBack={() => setScreen('webview')}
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
    backgroundColor: '#ffffff',
  },
});
