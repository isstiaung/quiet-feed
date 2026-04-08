import React, { useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  Linking,
  StyleSheet,
  TouchableOpacity,
  View,
  Text,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import WebView, { WebViewNavigation } from 'react-native-webview';
import { buildInjectScript } from '../utils/filterBridge';
import { loadFilters } from '../utils/storage';
import { EnabledMap, getDefaults } from '../utils/filters';

const INSTAGRAM_URL = 'https://www.instagram.com/';

interface Props {
  onOpenSettings: () => void;
}

export default function WebViewScreen({ onOpenSettings }: Props) {
  const webViewRef = useRef<WebView>(null);
  const [enabledMap, setEnabledMap] = useState<EnabledMap>(getDefaults());
  const [canGoBack, setCanGoBack] = useState(false);

  // Load filter settings on mount and whenever screen appears
  useEffect(() => {
    loadFilters().then(setEnabledMap);
  }, []);

  // Re-inject filters when enabledMap changes
  useEffect(() => {
    if (webViewRef.current) {
      webViewRef.current.injectJavaScript(buildInjectScript(enabledMap));
    }
  }, [enabledMap]);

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

  const handleOpenSettings = () => {
    // Refresh filters when returning from settings
    onOpenSettings();
    // After settings screen closes, reload will happen via useEffect
    loadFilters().then(setEnabledMap);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>Instagram</Text>
        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.headerBtn}
            onPress={() => Linking.openURL('instagram://library')}>
            <Text style={styles.postIcon}>&#43;</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerBtn} onPress={handleOpenSettings}>
            <Text style={styles.settingsIcon}>&#9881;</Text>
          </TouchableOpacity>
        </View>
      </View>
      <WebView
        ref={webViewRef}
        source={{ uri: INSTAGRAM_URL }}
        style={styles.webview}
        onNavigationStateChange={onNavigationStateChange}
        injectedJavaScript={buildInjectScript(enabledMap)}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        startInLoadingState={true}
        sharedCookiesEnabled={true}
        thirdPartyCookiesEnabled={true}
        userAgent="Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
      />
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
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerBtn: {
    padding: 4,
  },
  postIcon: {
    fontSize: 28,
    fontWeight: '300',
    color: '#262626',
    lineHeight: 28,
  },
  settingsIcon: {
    fontSize: 22,
    color: '#262626',
  },
  webview: {
    flex: 1,
  },
});
