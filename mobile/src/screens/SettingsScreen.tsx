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
} from '../utils/filters';
import type { Reporter } from '../utils/report/reporter';
import ReportSettings from './ReportSettings';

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

  const allEnabled = FILTERS.every(f => enabledMap[f.id]);

  const toggleAll = useCallback(() => {
    const updated: EnabledMap = {};
    for (const f of FILTERS) {
      updated[f.id] = !allEnabled;
    }
    onChangeEnabled(updated);
  }, [allEnabled, onChangeEnabled]);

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
            trackColor={{ false: '#dbdbdb', true: '#0F766E' }}
            thumbColor="#ffffff"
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
        <TouchableOpacity onPress={onBack} style={styles.backBtn}>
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
            <TouchableOpacity style={styles.toggleAllBtn} onPress={toggleAll}>
              <Text style={styles.toggleAllText}>
                {allEnabled ? 'Disable All' : 'Enable All'}
              </Text>
            </TouchableOpacity>
            <Text style={styles.footnote}>Changes apply when you go back. Your place is kept.</Text>
            <ReportSettings reporter={reporter} />
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fafafa',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#dbdbdb',
    backgroundColor: '#ffffff',
  },
  backBtn: {
    width: 60,
  },
  backText: {
    fontSize: 16,
    color: '#0F766E',
    fontWeight: '500',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: '#262626',
  },
  sectionHeader: {
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 6,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: '#0F766E',
  },
  row: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#efefef',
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
    color: '#262626',
  },
  desc: {
    fontSize: 12,
    color: '#8e8e8e',
    marginTop: 2,
  },
  setting: {
    marginTop: 10,
  },
  settingLabel: {
    fontSize: 12,
    color: '#737373',
    marginBottom: 6,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minWidth: 44,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#dbdbdb',
    backgroundColor: '#ffffff',
    alignItems: 'center',
  },
  chipActive: {
    borderColor: '#0F766E',
    backgroundColor: '#0F766E',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#262626',
  },
  chipTextActive: {
    color: '#ffffff',
  },
  toggleAllBtn: {
    margin: 16,
    marginBottom: 8,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dbdbdb',
    backgroundColor: '#ffffff',
    alignItems: 'center',
  },
  toggleAllText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#262626',
  },
  footnote: {
    fontSize: 12,
    color: '#8e8e8e',
    textAlign: 'center',
    marginBottom: 24,
  },
});
