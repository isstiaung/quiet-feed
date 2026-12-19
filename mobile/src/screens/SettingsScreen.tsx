import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  SectionList,
  Share,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { EnabledMap, FilterRule, SITES, SettingsMap } from '../utils/filters';
import {
  PageState,
  diagnosticsText,
  sectionsFor,
  siteAllOff,
  siteAtDefaults,
  siteToShow,
  statusCard,
  withSiteDefaults,
  withSiteOff,
} from '../utils/settingsView';
import type { Reporter } from '../utils/report/reporter';
import ReportSettings from './ReportSettings';
import { useStyles } from '../theme';
import type { Theme } from '../utils/theme';

const VERSION = Constants.expoConfig?.version ?? '';

interface Props {
  enabledMap: EnabledMap;
  settings: SettingsMap;
  onChangeEnabled: (enabledMap: EnabledMap) => void;
  onChangeSettings: (settings: SettingsMap) => void;
  /** The site that was showing when Settings was opened. */
  site: string;
  /**
   * What each loaded site's page said it is doing, asked as Settings opened.
   * A site the app hasn't loaded has no entry; one that hasn't answered has null.
   */
  pageStates: Record<string, PageState | null>;
  reporter: Reporter;
  onBack: () => void;
}

// The choices live in App, already read from storage, so this screen never
// shows defaults first or saves over choices it hasn't loaded yet.
//
// One site's settings show at a time, starting with the site you came from,
// under the same headings as the extension's popup.
export default function SettingsScreen({ enabledMap, settings, onChangeEnabled, onChangeSettings, site, pageStates, reporter, onBack }: Props) {
  const [shown, setShown] = useState(() => siteToShow(site));
  const list = useRef<SectionList<FilterRule>>(null);
  const sections = useMemo(() => sectionsFor(shown), [shown]);
  const label = SITES.find(s => s.id === shown)?.label ?? '';
  const state = pageStates[shown] ?? null;
  const card = statusCard(shown, shown in pageStates, state);

  const show = (siteId: string) => {
    if (siteId === shown) return;
    setShown(siteId);
    // Each site's list starts from its top.
    list.current?.getScrollResponder()?.scrollTo({ y: 0, animated: false });
  };

  const toggleFilter = useCallback(
    (id: string) => onChangeEnabled({ ...enabledMap, [id]: !enabledMap[id] }),
    [enabledMap, onChangeEnabled],
  );

  const updateSetting = useCallback(
    (key: string, value: number) => onChangeSettings({ ...settings, [key]: value }),
    [settings, onChangeSettings],
  );

  const [styles, t] = useStyles(makeStyles);

  // Both buttons act on the site that is showing, and on nothing else.
  const allOff = siteAllOff(shown, enabledMap);
  const atDefaults = siteAtDefaults(shown, enabledMap, settings);

  const turnAllOff = () => onChangeEnabled(withSiteOff(shown, enabledMap));

  const backToDefaults = () => {
    const next = withSiteDefaults(shown, enabledMap, settings);
    onChangeEnabled(next.enabledMap);
    onChangeSettings(next.settings);
  };

  const [shareFailed, setShareFailed] = useState(false);
  const shareDiagnostics = () => {
    if (!state) return;
    setShareFailed(false);
    Share.share({ message: diagnosticsText(VERSION, state) }).catch(() => setShareFailed(true));
  };

  const renderItem = ({ item }: { item: FilterRule }) => {
    const on = !!enabledMap[item.id];
    const setting = item.setting;
    const hidden = on && state ? state.hidden[item.id] || 0 : 0;
    return (
      <View style={styles.row}>
        <View style={styles.rowMain}>
          <View style={styles.info}>
            <Text style={styles.label}>{item.label}</Text>
            <Text style={styles.desc}>{item.description}</Text>
            {hidden > 0 ? <Text style={styles.count}>{hidden} hidden on this page</Text> : null}
          </View>
          <Switch
            value={on}
            onValueChange={() => toggleFilter(item.id)}
            trackColor={{ false: t.trackOff, true: t.accent }}
            thumbColor={t.thumb}
            accessibilityLabel={item.label}
          />
        </View>
        {setting && on ? (
          <View style={styles.setting}>
            <Text style={styles.settingLabel}>{setting.label}</Text>
            <View style={styles.chips}>
              {setting.choices.map(choice => {
                const active = settings[setting.key] === choice;
                return (
                  <TouchableOpacity
                    key={choice}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => updateSetting(setting.key, choice)}
                    accessibilityRole="button"
                    accessibilityLabel={`${choice} ${setting.label}`}
                    accessibilityState={{ selected: active }}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{choice}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Back">
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle} accessibilityRole="header">Settings</Text>
        <View style={styles.backBtn} />
      </View>
      <View style={styles.top}>
        <View style={styles.tabs} accessibilityRole="tablist">
          {SITES.map(s => {
            const active = s.id === shown;
            return (
              <TouchableOpacity
                key={s.id}
                style={[styles.tab, active && styles.tabActive]}
                onPress={() => show(s.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}>
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{s.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {/* A fixed height, so the list below doesn't move as the card changes. */}
        <View style={styles.status} accessible={true} accessibilityLiveRegion="polite">
          <Text style={styles.statusMain}>
            {card.number !== null ? <Text style={styles.statusNumber}>{card.number} </Text> : null}
            {card.main}
          </Text>
          {card.sub ? <Text style={styles.statusSub}>{card.sub}</Text> : null}
          {card.share !== null ? (
            <View style={styles.meter}>
              <View style={[styles.meterFill, card.tone === 'warn' && styles.meterFillWarn, { width: `${Math.round(card.share * 100)}%` }]} />
            </View>
          ) : null}
        </View>
      </View>
      {/* Makes room for the keyboard, which would otherwise cover the
          pairing fields at the end of the list. */}
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
      <SectionList
        ref={list}
        sections={sections}
        extraData={{ enabledMap, settings, state }}
        keyExtractor={item => item.id}
        renderItem={renderItem}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionHeader} accessibilityRole="header">{section.title}</Text>
        )}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        ListFooterComponent={
          <View>
            <View style={styles.actions}>
              <TouchableOpacity
                style={[styles.toggleAllBtn, atDefaults && styles.disabled]}
                onPress={backToDefaults}
                disabled={atDefaults}
                accessibilityRole="button"
                accessibilityLabel={`${label}: back to defaults`}
                accessibilityState={{ disabled: atDefaults }}>
                <Text style={styles.toggleAllText}>Back to defaults</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.toggleAllBtn, allOff && styles.disabled]}
                onPress={turnAllOff}
                disabled={allOff}
                accessibilityRole="button"
                accessibilityLabel={`${label}: turn all off`}
                accessibilityState={{ disabled: allOff }}>
                <Text style={styles.toggleAllText}>Turn all off</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.footnote}>
              These two buttons change {label} only. Changes apply when you go back, and your place is kept.
            </Text>
            {state ? (
              <View style={styles.diagnostics}>
                <TouchableOpacity style={styles.linkBtn} onPress={shareDiagnostics} accessibilityRole="button">
                  <Text style={styles.linkText}>Share diagnostics for {label}</Text>
                </TouchableOpacity>
                <Text style={styles.diagnosticsNote}>
                  {shareFailed
                    ? "Couldn't open sharing."
                    : 'What Quiet Feed is doing on the open page, for reporting a problem. Check it for anything private before you send it.'}
                </Text>
              </View>
            ) : null}
            <ReportSettings reporter={reporter} />
            {VERSION ? <Text style={styles.version}>Quiet Feed {VERSION}</Text> : null}
          </View>
        }
      />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: t.bg,
  },
  fill: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: t.line,
    backgroundColor: t.surface,
  },
  backBtn: {
    minWidth: 72,
    minHeight: 48,
    justifyContent: 'center',
  },
  backText: {
    fontSize: 16,
    color: t.accentText,
    fontWeight: '500',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: t.text,
  },
  top: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: t.surface,
    borderBottomWidth: 1,
    borderBottomColor: t.line,
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: t.sunken,
    borderRadius: 24,
    padding: 3,
  },
  tab: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
  },
  tabActive: {
    backgroundColor: t.accent,
  },
  tabText: {
    fontSize: 15,
    fontWeight: '600',
    color: t.text,
  },
  tabTextActive: {
    color: t.onAccent,
  },
  // Tall enough for its fullest content at the usual text size, so the
  // list below doesn't move as the card changes; it grows with larger text.
  status: {
    minHeight: 76,
    paddingVertical: 8,
    marginTop: 12,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: t.sunken,
  },
  statusMain: {
    fontSize: 15,
    fontWeight: '600',
    color: t.text,
  },
  statusNumber: {
    fontSize: 22,
    fontWeight: '700',
    color: t.text,
  },
  statusSub: {
    fontSize: 13,
    color: t.text,
    marginTop: 2,
  },
  meter: {
    height: 4,
    marginTop: 6,
    borderRadius: 2,
    backgroundColor: t.line,
    overflow: 'hidden',
  },
  meterFill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: t.accent,
  },
  meterFillWarn: {
    backgroundColor: t.danger,
  },
  count: {
    fontSize: 12,
    fontWeight: '600',
    color: t.accentText,
    marginTop: 4,
  },
  diagnostics: {
    marginHorizontal: 16,
    marginBottom: 24,
    alignItems: 'center',
  },
  linkBtn: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  linkText: {
    fontSize: 14,
    fontWeight: '600',
    color: t.accentText,
  },
  diagnosticsNote: {
    fontSize: 13,
    color: t.muted,
    textAlign: 'center',
  },
  version: {
    fontSize: 12,
    color: t.muted,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 24,
  },
  sectionHeader: {
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 6,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: t.accentText,
  },
  row: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: t.surface,
    borderBottomWidth: 1,
    borderBottomColor: t.lineSoft,
  },
  rowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  info: {
    flex: 1,
    marginRight: 12,
  },
  label: {
    fontSize: 15,
    fontWeight: '500',
    color: t.text,
  },
  desc: {
    fontSize: 13,
    color: t.muted,
    marginTop: 2,
  },
  setting: {
    marginTop: 10,
  },
  settingLabel: {
    fontSize: 13,
    color: t.muted,
    marginBottom: 6,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minWidth: 48,
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: t.line,
    backgroundColor: t.surface,
    alignItems: 'center',
  },
  chipActive: {
    borderColor: t.accent,
    backgroundColor: t.accent,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: t.text,
  },
  chipTextActive: {
    color: t.onAccent,
  },
  toggleAllBtn: {
    flex: 1,
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: t.line,
    backgroundColor: t.surface,
    alignItems: 'center',
  },
  toggleAllText: {
    fontSize: 14,
    fontWeight: '600',
    color: t.text,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    margin: 16,
    marginBottom: 8,
  },
  disabled: {
    opacity: 0.5,
  },
  footnote: {
    fontSize: 13,
    color: t.muted,
    textAlign: 'center',
    marginHorizontal: 16,
    marginBottom: 16,
  },
});
