import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  KeyboardAvoidingView,
  Linking,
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
  buildPassScript,
  buildStateScript,
  buildToastScript,
  buildUpdateScript,
} from '../utils/filterBridge';
import { EnabledMap, SITES, SettingsMap, blockedMessageFor, isSiteUrl, isWebAddress, mayLoad, offSiteHost, startUrl } from '../utils/filters';
import { PageState, isStateMessage, readSaveNote, readState, withSaveNote } from '../utils/settingsView';
import type { IncomingLink } from '../utils/incomingLink';
import {
  buildCollectorFlushScript,
  buildCollectorFocusScript,
  buildCollectorScript,
  buildCollectorStopScript,
  buildCollectorUpdateScript,
  collectorSummaryExpr,
} from '../utils/report/collectorBridge';
import type { CollectorConfig, Reporter } from '../utils/report/reporter';
import { useStyles } from '../theme';
import type { Theme } from '../utils/theme';

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

interface Props {
  config: Config;
  /** False while Settings covers this screen. */
  active: boolean;
  /** False while the whole app is in the background. */
  appActive: boolean;
  reporter: Reporter;
  /** A link opened from outside the app, with a count that changes for each one. */
  link: OpenedLink | null;
  /** Told the site that is showing and every site that is loaded. */
  onOpenSettings: (siteId: string, loaded: string[]) => void;
  /** What a site's page answered when asked what it is doing. */
  onPageState: (siteId: string, state: PageState) => void;
}

interface Config {
  enabledMap: EnabledMap;
  settings: SettingsMap;
}

export interface OpenedLink extends IncomingLink {
  /** Goes up by one for each link, so the same address opened twice is two links. */
  n: number;
}

interface LoadRequest {
  url: string;
  isTopFrame?: boolean;
}

export default function WebViewScreen({ config, active, appActive, reporter, link, onOpenSettings, onPageState }: Props) {
  const [styles] = useStyles(makeStyles);
  // The app opens on its first site, or on the site of the link that opened it.
  const [activeSite, setActiveSite] = useState(link ? link.siteId : SITES[0].id);
  // Sites opened so far. Each keeps its WebView, so switching keeps your place.
  const [opened, setOpened] = useState<string[]>([link ? link.siteId : SITES[0].id]);
  // A link that arrives while the app is open brings its site to the front.
  const shownLink = useRef(link ? link.n : 0);
  useEffect(() => {
    if (!link || link.n === shownLink.current) return;
    shownLink.current = link.n;
    setActiveSite(link.siteId);
    setOpened(prev => (prev.includes(link.siteId) ? prev : [...prev, link.siteId]));
  }, [link]);
  const backHandlers = useRef<Record<string, () => boolean>>({});
  const homeHandlers = useRef<Record<string, () => void>>({});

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

  const injectScript = useMemo(() => buildInjectScript(applied.enabledMap, applied.settings), [applied]);

  // Android back button goes back inside the visible site.
  useEffect(() => {
    if (Platform.OS !== 'android' || !active) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      const handler = backHandlers.current[activeSite];
      return handler ? handler() : false;
    });
    return () => subscription.remove();
  }, [activeSite, active]);

  // Tapping the site you are already on takes it back to its first page,
  // which is also the way out of a page that failed or wandered off the site.
  const switchTo = (siteId: string) => {
    if (siteId === activeSite) {
      homeHandlers.current[siteId]?.();
      return;
    }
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
          onPress={() => onOpenSettings(activeSite, opened)}
          accessibilityRole="button"
          accessibilityLabel="Filter settings">
          {/* The second character asks for the plain glyph, which takes the
              theme's colour; some phones draw a colour emoji otherwise. */}
          <Text style={styles.settingsIcon}>{'\u2699\uFE0E'}</Text>
        </TouchableOpacity>
      </View>
      {/* The app draws under the system bars, so Android no longer makes
          room for the keyboard by itself: without this it covers a message
          box at the bottom of the page. */}
      <KeyboardAvoidingView style={styles.body} behavior="padding">
        {opened.map(siteId => (
          <SiteWebView
            key={siteId}
            siteId={siteId}
            visible={siteId === activeSite}
            onScreen={active && appActive && siteId === activeSite}
            covered={!active}
            onPageState={onPageState}
            config={applied}
            link={link && link.siteId === siteId ? link : null}
            collector={collector}
            reporter={reporter}
            injectScript={injectScript}
            registerBack={handler => {
              backHandlers.current[siteId] = handler;
            }}
            registerHome={handler => {
              homeHandlers.current[siteId] = handler;
            }}
          />
        ))}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

interface SiteWebViewProps {
  siteId: string;
  visible: boolean;
  /** True when the user can actually see this site. */
  onScreen: boolean;
  /** True while Settings is open over the sites. */
  covered: boolean;
  onPageState: (siteId: string, state: PageState) => void;
  config: Config;
  /** A link opened from outside the app, when it is for this site. */
  link: OpenedLink | null;
  collector: CollectorConfig | null;
  reporter: Reporter;
  injectScript: string;
  registerBack: (handler: () => boolean) => void;
  registerHome: (handler: () => void) => void;
}

function SiteWebView({ siteId, visible, onScreen, covered, onPageState, config, link, collector, reporter, injectScript, registerBack, registerHome }: SiteWebViewProps) {
  const [styles, t] = useStyles(makeStyles);
  // Where the WebView is when a link has led it off the site: that page's
  // host and address. Null on the site itself.
  const [away, setAway] = useState<{ host: string; url: string } | null>(null);
  // The library's own default for this type parameter leaves no props at all.
  const webViewRef = useRef<WebView<{}>>(null);
  const canGoBack = useRef(false);
  // The address the WebView is at, for judging what it asks to load next.
  const pageUrl = useRef('');
  // Changed only to go back to the site's first page: a new source reloads
  // the page and loses your place.
  const [source, setSource] = useState(() => ({ uri: link ? link.url : startUrl(siteId, config.enabledMap) }));
  // The path of the page opened from a link someone sent. The engine lets
  // that one page through a filter that blocks its kind, and through a used-up
  // daily limit; going back to the site's first page ends it.
  const [pass, setPass] = useState<string | null>(link ? link.path : null);
  const openedLink = useRef(link ? link.n : 0);
  useEffect(() => {
    if (!link || link.n === openedLink.current) return;
    openedLink.current = link.n;
    setPass(link.path);
    // The page that is open is told now; the page about to load is told by
    // the script it loads with.
    webViewRef.current?.injectJavaScript(buildPassScript(link.path));
    // The same address again is no change, so ask the page to go there.
    if (link.url === source.uri) webViewRef.current?.injectJavaScript(`location.href = ${JSON.stringify(link.url)}; true;`);
    setSource({ uri: link.url });
  }, [link, source]);
  // A new key makes a new WebView, for when Android has killed the old one's page.
  const [viewKey, setViewKey] = useState(0);

  // What every page in this WebView runs as it loads. A page that loads while
  // you can't see it (behind Settings, behind the other site, app in the
  // background) starts out knowing that, so it counts no time and no attention.
  const pageScript = useMemo(
    () =>
      (pass ? buildInjectScript(config.enabledMap, config.settings, pass) : injectScript) +
      (onScreen ? '' : buildForegroundScript(false)) +
      (collector ? buildCollectorScript(collector, onScreen) : ''),
    [injectScript, config, pass, collector, onScreen],
  );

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
  const saveNote = useRef<string | null>(null);
  const lastCollector = useRef(collector);
  useEffect(() => {
    if (lastCollector.current === collector) return;
    const before = lastCollector.current;
    lastCollector.current = collector;
    const webView = webViewRef.current;
    if (!webView) return;
    if (!collector) saveNote.current = null;
    if (!collector) webView.injectJavaScript(buildCollectorStopScript());
    else if (!before) webView.injectJavaScript(buildCollectorScript(collector, isOnScreen.current));
    else webView.injectJavaScript(buildCollectorUpdateScript(collector));
  }, [collector]);

  // As Settings opens, each loaded page is asked what it is doing, for the
  // counts Settings shows.
  useEffect(() => {
    if (covered) webViewRef.current?.injectJavaScript(buildStateScript(collectorSummaryExpr()));
  }, [covered]);

  // A page sends two kinds of message: its answer to the question above,
  // and the collector's records. The answer is read only from a page on
  // this WebView's own site, and only numbers are taken from it. The
  // reporter checks where each record came from before keeping it.
  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const { data, url } = event.nativeEvent;
      if (isStateMessage(data)) {
        if (!isSiteUrl(url)) return;
        // How the last Save went with Rot Report is kept here, in the app,
        // and added to diagnostics; the page keeps no note of it.
        const note = readSaveNote(data);
        if (note) {
          saveNote.current = note;
          return;
        }
        const state = readState(data, siteId);
        if (state) onPageState(siteId, withSaveNote(state, saveNote.current));
        return;
      }
      // (accept takes anything a page can send and never throws.)
      const kept = reporter.accept(data, url);
      // A page hands over its last records as the app is put away. Android
      // stops this app's timers then, so they are saved as they arrive.
      if (kept && AppState.currentState !== 'active') void reporter.saveRecords();
    },
    [reporter, siteId, onPageState],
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

  useEffect(() => {
    registerHome(() => {
      const uri = startUrl(siteId, config.enabledMap);
      // Going home leaves the page a link opened.
      setPass(null);
      webViewRef.current?.injectJavaScript(buildPassScript(null));
      // The same address again is no change, so ask the page to go there.
      if (uri === source.uri) webViewRef.current?.injectJavaScript(`location.href = ${JSON.stringify(uri)}; true;`);
      setSource({ uri });
    });
  }, [registerHome, siteId, config, source]);

  const onNavigationStateChange = (navState: WebViewNavigation) => {
    canGoBack.current = navState.canGoBack;
    pageUrl.current = navState.url;
    const host = offSiteHost(navState.url);
    setAway(current => {
      if (!host) return null;
      return current && current.url === navState.url ? current : { host, url: navState.url };
    });
  };

  const goHome = () => {
    const uri = startUrl(siteId, config.enabledMap);
    setPass(null);
    webViewRef.current?.injectJavaScript(buildPassScript(null));
    if (uri === source.uri) webViewRef.current?.injectJavaScript(`location.href = ${JSON.stringify(uri)}; true;`);
    setSource({ uri });
  };

  // Full page loads are checked here. In-app navigation is caught by the
  // injected engine, which the WebView can't see.
  const onShouldStartLoad = useCallback(
    (request: LoadRequest) => {
      if (!mayLoad(request.url, pageUrl.current)) return false;
      if (request.isTopFrame === false) return true;
      const message = blockedMessageFor(request.url, config.enabledMap, pass);
      if (message) {
        webViewRef.current?.injectJavaScript(buildToastScript(message));
        return false;
      }
      return true;
    },
    [config, pass],
  );

  const siteLabel = SITES.find(site => site.id === siteId)?.label ?? 'the site';

  return (
    <View style={[styles.page, !visible && styles.hidden]}>
      {away ? (
        // A link led off the site. The filters don't run here, so the app
        // says where you are and offers the ways out.
        <View style={styles.away}>
          <Text style={styles.awayText} numberOfLines={1} accessibilityLiveRegion="polite">
            {away.host}
          </Text>
          {isWebAddress(away.url) ? (
            <TouchableOpacity style={styles.awayBtn} onPress={() => void Linking.openURL(away.url).catch(() => undefined)} accessibilityRole="button">
              <Text style={styles.awayBtnText}>Open in browser</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={styles.awayBtn} onPress={goHome} accessibilityRole="button">
            <Text style={styles.awayBtnText}>Back to {siteLabel}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      <WebView<{}>
        key={viewKey}
        ref={webViewRef}
        source={source}
        style={styles.webview}
        // Every address reaches the check below. With the library's own
        // list (http and https only), it would hand any other kind of link
        // straight to another app, the site's own app included.
        originWhitelist={['*']}
        // In the theme's colours, so a dark phone doesn't flash white while
        // a page loads.
        renderLoading={() => (
          <View style={styles.loading}>
            <ActivityIndicator color={t.muted} />
          </View>
        )}
        // A link made to open a new window loads here instead, where the
        // checks above see it. Left on, it would load in a window nobody sees.
        setSupportMultipleWindows={false}
        // Android can kill a page it needs the memory of. Start a new one.
        onRenderProcessGone={() => setViewKey(key => key + 1)}
        onContentProcessDidTerminate={() => webViewRef.current?.reload()}
        renderError={() => (
          <View style={styles.failed}>
            <Text style={styles.failedTitle}>Can't reach {away ? away.host : siteLabel}</Text>
            <Text style={styles.failedBody}>
              {away ? `This link leads outside ${siteLabel}. ` : ''}Check your connection, then try again.
            </Text>
            <TouchableOpacity
              style={styles.failedBtn}
              onPress={() => webViewRef.current?.reload()}
              accessibilityRole="button">
              <Text style={styles.failedBtnText}>Try again</Text>
            </TouchableOpacity>
            {away ? (
              <TouchableOpacity style={styles.failedLink} onPress={goHome} accessibilityRole="button">
                <Text style={styles.failedLinkText}>Back to {siteLabel}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}
        onNavigationStateChange={onNavigationStateChange}
        onShouldStartLoadWithRequest={onShouldStartLoad}
        onLoadEnd={onLoadEnd}
        onMessage={onMessage}
        injectedJavaScriptBeforeContentLoaded={pageScript}
        injectedJavaScript={pageScript}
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

const makeStyles = (t: Theme) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: t.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: t.line,
    backgroundColor: t.surface,
  },
  switcher: {
    flexDirection: 'row',
    backgroundColor: t.sunken,
    borderRadius: 27,
    padding: 3,
  },
  switchBtn: {
    paddingHorizontal: 16,
    minHeight: 48,
    minWidth: 64,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
  },
  switchBtnActive: {
    backgroundColor: t.accent,
  },
  switchText: {
    fontSize: 14,
    fontWeight: '600',
    color: t.text,
  },
  switchTextActive: {
    color: t.onAccent,
  },
  headerBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsIcon: {
    fontSize: 22,
    color: t.text,
  },
  body: {
    flex: 1,
  },
  page: {
    ...StyleSheet.absoluteFill,
  },
  hidden: {
    display: 'none',
  },
  webview: {
    flex: 1,
    backgroundColor: t.surface,
  },
  loading: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.surface,
  },
  away: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 4,
    backgroundColor: t.sunken,
    borderBottomWidth: 1,
    borderBottomColor: t.line,
  },
  awayText: {
    flex: 1,
    fontSize: 13,
    color: t.text,
  },
  awayBtn: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  awayBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: t.text,
  },
  failedLink: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 8,
  },
  failedLinkText: {
    fontSize: 15,
    fontWeight: '600',
    color: t.accentText,
  },
  failed: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    backgroundColor: t.surface,
  },
  failedTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: t.text,
    marginBottom: 8,
    textAlign: 'center',
  },
  failedBody: {
    fontSize: 14,
    color: t.muted,
    marginBottom: 20,
    textAlign: 'center',
  },
  failedBtn: {
    minHeight: 48,
    minWidth: 140,
    paddingHorizontal: 20,
    borderRadius: 8,
    backgroundColor: t.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  failedBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: t.onAccent,
  },
});
