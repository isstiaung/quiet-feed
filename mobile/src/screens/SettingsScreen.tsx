import React, { useCallback } from 'react';
import {
  SectionList,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  FILTERS,
  EnabledMap,
  FilterRule,
  SITES,
  SettingsMap,
  filtersForSite,
  getDefaults,
  getSettingDefaults,
} from '../utils/filters';
import type { Reporter } from '../utils/report/reporter';
import ReportSettings from './ReportSettings';
import { useStyles } from '../theme';
import type { Theme } from '../utils/theme';

const SECTIONS = SITES.map(site => ({ title: site.label, data: filtersForSite(site.id) }));

interface Props {
  enabledMap: EnabledMap;
  settings: SettingsMap;
  onChangeEnabled: (enabledMap: EnabledMap) => void;
  onChangeSettings: (settings: SettingsMap) => void;
  reporter: Reporter;
  onBack: () => void;
}

// The choices live in App, already read from storage, so this screen never
// shows defaults first or saves over choices it hasn't loaded yet.
export default function SettingsScreen({ enabledMap, settings, onChangeEnabled, onChangeSettings, reporter, onBack }: Props) {
  const toggleFilter = useCallback(
    (id: string) => onChangeEnabled({ ...enabledMap, [id]: !enabledMap[id] }),
    [enabledMap, onChangeEnabled],
  );

  const updateSetting = useCallback(
    (key: string, value: number) => onChangeSettings({ ...settings, [key]: value }),
    [settings, onChangeSettings],
  );

  const [styles, t] = useStyles(makeStyles);

  const allOff = FILTERS.every(f => !enabledMap[f.id]);
  const defaults = getDefaults();
  const settingDefaults = getSettingDefaults();
  const atDefaults = FILTERS.every(f => !!enabledMap[f.id] === !!defaults[f.id]) &&
    Object.keys(settingDefaults).every(key => settings[key] === settingDefaults[key]);

  const turnAllOff = useCallback(() => {
    const updated: EnabledMap = {};
    for (const f of FILTERS) updated[f.id] = false;
    onChangeEnabled(updated);
  }, [onChangeEnabled]);

  const backToDefaults = useCallback(() => {
    onChangeEnabled(getDefaults());
    onChangeSettings(getSettingDefaults());
  }, [onChangeEnabled, onChangeSettings]);

  const renderItem = ({ item }: { item: FilterRule }) => {
    const on = !!enabledMap[item.id];
    const setting = item.setting;
    return (
      <View style={styles.row}>
        <View style={styles.rowMain}>
          <View style={styles.info}>
            <Text style={styles.label}>{item.label}</Text>
            <Text style={styles.desc}>{item.description}</Text>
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
        <Text style={styles.headerTitle}>Filter Settings</Text>
        <View style={styles.backBtn} />
      </View>
      <SectionList
        sections={SECTIONS}
        extraData={{ enabledMap, settings }}
        keyExtractor={item => item.id}
        renderItem={renderItem}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionHeader}>{section.title}</Text>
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
                accessibilityState={{ disabled: atDefaults }}>
                <Text style={styles.toggleAllText}>Back to defaults</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.toggleAllBtn, allOff && styles.disabled]}
                onPress={turnAllOff}
                disabled={allOff}
                accessibilityRole="button"
                accessibilityState={{ disabled: allOff }}>
                <Text style={styles.toggleAllText}>Turn all off</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.footnote}>Changes apply when you go back. Your place is kept.</Text>
            <ReportSettings reporter={reporter} />
          </View>
        }
      />
    </SafeAreaView>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: t.bg,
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
    minHeight: 44,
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
    marginBottom: 24,
  },
});
