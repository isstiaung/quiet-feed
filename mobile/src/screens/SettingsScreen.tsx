import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FILTERS, EnabledMap, getDefaults } from '../utils/filters';
import { loadFilters, saveFilters } from '../utils/storage';

interface Props {
  onBack: () => void;
}

export default function SettingsScreen({ onBack }: Props) {
  const [enabledMap, setEnabledMap] = useState<EnabledMap>(getDefaults());

  useEffect(() => {
    loadFilters().then(setEnabledMap);
  }, []);

  const toggleFilter = useCallback(
    (id: string) => {
      const updated = { ...enabledMap, [id]: !enabledMap[id] };
      setEnabledMap(updated);
      saveFilters(updated);
    },
    [enabledMap],
  );

  const toggleAll = useCallback(() => {
    const allEnabled = FILTERS.every(f => enabledMap[f.id] !== false);
    const updated: EnabledMap = {};
    for (const f of FILTERS) {
      updated[f.id] = !allEnabled;
    }
    setEnabledMap(updated);
    saveFilters(updated);
  }, [enabledMap]);

  const allEnabled = FILTERS.every(f => enabledMap[f.id] !== false);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Filter Settings</Text>
        <View style={styles.backBtn} />
      </View>
      <FlatList
        data={FILTERS}
        keyExtractor={item => item.id}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <View style={styles.info}>
              <Text style={styles.label}>{item.label}</Text>
              <Text style={styles.desc}>{item.description}</Text>
            </View>
            <Switch
              value={enabledMap[item.id] !== false}
              onValueChange={() => toggleFilter(item.id)}
              trackColor={{ false: '#dbdbdb', true: '#0095f6' }}
              thumbColor="#ffffff"
            />
          </View>
        )}
        ListFooterComponent={
          <TouchableOpacity style={styles.toggleAllBtn} onPress={toggleAll}>
            <Text style={styles.toggleAllText}>
              {allEnabled ? 'Disable All' : 'Enable All'}
            </Text>
          </TouchableOpacity>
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
    color: '#0095f6',
    fontWeight: '500',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: '#262626',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#efefef',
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
  toggleAllBtn: {
    margin: 16,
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
});
