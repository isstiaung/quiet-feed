import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import WebView, { WebViewNavigation } from 'react-native-webview';
import { buildInjectScript, buildToastScript } from '../utils/filterBridge';
import { loadFilters, loadSettings } from '../utils/storage';
import { EnabledMap, SettingsMap, blockedMessageFor, startUrl } from '../utils/filters';

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

// Anything else (instagram://, intent://) would open the full Instagram app.
const ALLOWED_SCHEMES = /^(https?|about|data|blob):/i;

interface Props {
  onOpenSettings: () => void;
}

interface Config {
  enabledMap: EnabledMap;
  settings: SettingsMap;
}

interface LoadRequest {
  url: string;
  isTopFrame?: boolean;
}

export default function WebViewScreen({ onOpenSettings }: Props) {
  const webViewRef = useRef<WebView>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [canGoBack, setCanGoBack] = useState(false);

  // Settings load before the WebView mounts, so the first page already has
  // the right filters and start URL. Coming back from Settings remounts this
  // screen, which picks up any changes.
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadFilters(), loadSettings()]).then(([enabledMap, settings]) => {
      if (!cancelled) setConfig({ enabledMap, settings });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const injectScript = useMemo(
    () => (config ? buildInjectScript(config.enabledMap, config.settings) : ''),
    [config],
  );
  const source = useMemo(() => (config ? { uri: startUrl(config.enabledMap) } : null), [config]);

  // Handle Android back button
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const onBack = () => {
      if (canGoBack && webViewRef.current) {
        webViewRef.current.goBack();
        return true;
      }
      return false;
    };
    const subscription = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => subscription.remove();
  }, [canGoBack]);

  const onNavigationStateChange = (navState: WebViewNavigation) => {
    setCanGoBack(navState.canGoBack);
  };

  // Full page loads are checked here. In-app navigation is caught by the
  // injected engine, which the WebView can't see.
  const onShouldStartLoad = useCallback(
    (request: LoadRequest) => {
      if (!ALLOWED_SCHEMES.test(request.url)) return false;
      if (!config || request.isTopFrame === false) return true;
      const message = blockedMessageFor(request.url, config.enabledMap);
      if (message) {
        webViewRef.current?.injectJavaScript(buildToastScript(message));
        return false;
      }
      return true;
    },
    [config],
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>Quiet Feed</Text>
        <TouchableOpacity
          style={styles.headerBtn}
          onPress={onOpenSettings}
          accessibilityRole="button"
          accessibilityLabel="Filter settings">
          <Text style={styles.settingsIcon}>&#9881;</Text>
        </TouchableOpacity>
      </View>
      {config && source ? (
        <WebView
          ref={webViewRef}
          source={source}
          style={styles.webview}
          onNavigationStateChange={onNavigationStateChange}
          onShouldStartLoadWithRequest={onShouldStartLoad}
          injectedJavaScriptBeforeContentLoaded={injectScript}
          injectedJavaScript={injectScript}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          startInLoadingState={true}
          sharedCookiesEnabled={true}
          thirdPartyCookiesEnabled={true}
          userAgent={USER_AGENT}
        />
      ) : (
        <View style={styles.loading}>
          <ActivityIndicator color="#8e8e8e" />
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#dbdbdb',
    backgroundColor: '#ffffff',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#262626',
  },
  headerBtn: {
    padding: 4,
  },
  settingsIcon: {
    fontSize: 22,
    color: '#262626',
  },
  webview: {
    flex: 1,
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
