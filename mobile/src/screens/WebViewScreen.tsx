import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  BackHandler,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import WebView, { WebViewMessageEvent, WebViewNavigation } from 'react-native-webview';
import {
  buildForegroundScript,
  buildInjectScript,
  buildToastScript,
  buildUpdateScript,
} from '../utils/filterBridge';
import { EnabledMap, SITES, SettingsMap, blockedMessageFor, startUrl } from '../utils/filters';
import {
  buildCollectorFlushScript,
  buildCollectorFocusScript,
  buildCollectorScript,
  buildCollectorStopScript,
  buildCollectorUpdateScript,
} from '../utils/report/collectorBridge';
import type { CollectorConfig, Reporter } from '../utils/report/reporter';

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

// Anything else (instagram://, twitter://, intent://) would open the site's
// own app, with every distraction this one removes.
const ALLOWED_SCHEMES = /^(https?|about|data|blob):/i;

interface Props {
  config: Config;
  /** False while Settings covers this screen. */
  active: boolean;
  /** False while the whole app is in the background. */
  appActive: boolean;
  reporter: Reporter;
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

export default function WebViewScreen({ config, active, appActive, reporter, onOpenSettings }: Props) {
  const [activeSite, setActiveSite] = useState(SITES[0].id);
  // Sites opened so far. Each keeps its WebView, so switching keeps your place.
  const [opened, setOpened] = useState<string[]>([SITES[0].id]);
  const backHandlers = useRef<Record<string, () => boolean>>({});

  // What the open pages run. It follows the choices only while this screen
  // is showing, so a round of toggles in Settings reaches the pages once.
  const [applied, setApplied] = useState(config);
  useEffect(() => {
    if (active) setApplied(config);
  }, [active, config]);

  // What Rot Report's collector should run with, or null when reporting is
  // off or the phone isn't paired. Then no collector is put in any page.
  const reportVersion = useSyncExternalStore(
    listener => reporter.subscribe(listener),
    () => reporter.getState().configVersion,
  );
  const collector = useMemo(() => reporter.collectorConfig(), [reporter, reportVersion]);

  const injectScript = useMemo(
    () =>
      buildInjectScript(applied.enabledMap, applied.settings) +
      (collector ? buildCollectorScript(collector, true) : ''),
    [applied, collector],
  );

  // Android back button goes back inside the visible site.
  useEffect(() => {
    if (Platform.OS !== 'android' || !active) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      const handler = backHandlers.current[activeSite];
      return handler ? handler() : false;
    });
    return () => subscription.remove();
  }, [activeSite, active]);

  const switchTo = (siteId: string) => {
    setActiveSite(siteId);
    setOpened(prev => (prev.includes(siteId) ? prev : [...prev, siteId]));
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <View style={styles.switcher} accessibilityRole="tablist">
          {SITES.map(site => {
            const active = site.id === activeSite;
            return (
              <TouchableOpacity
                key={site.id}
                style={[styles.switchBtn, active && styles.switchBtnActive]}
                onPress={() => switchTo(site.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}>
                <Text style={[styles.switchText, active && styles.switchTextActive]}>{site.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <TouchableOpacity
          style={styles.headerBtn}
          onPress={onOpenSettings}
          accessibilityRole="button"
          accessibilityLabel="Filter settings">
          <Text style={styles.settingsIcon}>&#9881;</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.body}>
        {opened.map(siteId => (
          <SiteWebView
            key={siteId}
            siteId={siteId}
            visible={siteId === activeSite}
            onScreen={active && appActive && siteId === activeSite}
            config={applied}
            collector={collector}
            reporter={reporter}
            injectScript={injectScript}
            registerBack={handler => {
              backHandlers.current[siteId] = handler;
            }}
          />
        ))}
      </View>
    </SafeAreaView>
  );
}

interface SiteWebViewProps {
  siteId: string;
  visible: boolean;
  /** True when the user can actually see this site. */
  onScreen: boolean;
  config: Config;
  collector: CollectorConfig | null;
  reporter: Reporter;
  injectScript: string;
  registerBack: (handler: () => boolean) => void;
}

function SiteWebView({ siteId, visible, onScreen, config, collector, reporter, injectScript, registerBack }: SiteWebViewProps) {
  const webViewRef = useRef<WebView>(null);
  const canGoBack = useRef(false);
  // Decided once. A new source would reload the page and lose your place.
  const [source] = useState(() => ({ uri: startUrl(siteId, config.enabledMap) }));

  // Changed choices reach the open page without a reload.
  const lastConfig = useRef(config);
  useEffect(() => {
    if (lastConfig.current === config) return;
    lastConfig.current = config;
    webViewRef.current?.injectJavaScript(buildUpdateScript(config.enabledMap, config.settings));
  }, [config]);

  // A site you can't see stops counting time and stops playing sound.
  const isOnScreen = useRef(onScreen);
  useEffect(() => {
    if (isOnScreen.current === onScreen) return;
    isOnScreen.current = onScreen;
    webViewRef.current?.injectJavaScript(buildForegroundScript(onScreen));
    // The collector stops counting attention, and hands over what it has
    // before the page can be put to sleep.
    webViewRef.current?.injectJavaScript(buildCollectorFocusScript(onScreen));
    if (!onScreen) webViewRef.current?.injectJavaScript(buildCollectorFlushScript());
  }, [onScreen]);

  // Reporting switched on, off or given new settings reaches the open page.
  const lastCollector = useRef(collector);
  useEffect(() => {
    if (lastCollector.current === collector) return;
    const before = lastCollector.current;
    lastCollector.current = collector;
    const webView = webViewRef.current;
    if (!webView) return;
    if (!collector) webView.injectJavaScript(buildCollectorStopScript());
    else if (!before) webView.injectJavaScript(buildCollectorScript(collector, isOnScreen.current));
    else webView.injectJavaScript(buildCollectorUpdateScript(collector));
  }, [collector]);

  // The only messages a page sends are the collector's records. The
  // reporter checks where each came from before keeping it.
  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      reporter.accept(event.nativeEvent.data, event.nativeEvent.url);
    },
    [reporter],
  );

  // A page that finishes loading while covered starts a fresh engine, which
  // assumes it is on screen.
  const onLoadEnd = () => {
    if (!isOnScreen.current) {
      webViewRef.current?.injectJavaScript(buildForegroundScript(false));
      webViewRef.current?.injectJavaScript(buildCollectorFocusScript(false));
    }
  };

  useEffect(() => {
    registerBack(() => {
      if (canGoBack.current && webViewRef.current) {
        webViewRef.current.goBack();
        return true;
      }
      return false;
    });
  }, [registerBack]);

  const onNavigationStateChange = (navState: WebViewNavigation) => {
    canGoBack.current = navState.canGoBack;
  };

  // Full page loads are checked here. In-app navigation is caught by the
  // injected engine, which the WebView can't see.
  const onShouldStartLoad = useCallback(
    (request: LoadRequest) => {
      if (!ALLOWED_SCHEMES.test(request.url)) return false;
      if (request.isTopFrame === false) return true;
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
    <View style={[styles.page, !visible && styles.hidden]}>
      <WebView
        ref={webViewRef}
        source={source}
        style={styles.webview}
        onNavigationStateChange={onNavigationStateChange}
        onShouldStartLoadWithRequest={onShouldStartLoad}
        onLoadEnd={onLoadEnd}
        onMessage={onMessage}
        injectedJavaScriptBeforeContentLoaded={injectScript}
        injectedJavaScript={injectScript}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        startInLoadingState={true}
        sharedCookiesEnabled={true}
        thirdPartyCookiesEnabled={true}
        userAgent={USER_AGENT}
      />
    </View>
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
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#dbdbdb',
    backgroundColor: '#ffffff',
  },
  switcher: {
    flexDirection: 'row',
    backgroundColor: '#efefef',
    borderRadius: 18,
    padding: 3,
  },
  switchBtn: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 15,
  },
  switchBtnActive: {
    backgroundColor: '#0F766E',
  },
  switchText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#262626',
  },
  switchTextActive: {
    color: '#ffffff',
  },
  headerBtn: {
    padding: 4,
  },
  settingsIcon: {
    fontSize: 22,
    color: '#262626',
  },
  body: {
    flex: 1,
  },
  page: {
    ...StyleSheet.absoluteFillObject,
  },
  hidden: {
    display: 'none',
  },
  webview: {
    flex: 1,
  },
});
