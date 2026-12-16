import React, { useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import type { Reporter } from '../utils/report/reporter';
import { pairMessage, syncLine } from '../utils/report/text';

interface Props {
  reporter: Reporter;
}

/**
 * Reporting to the user's own Rot Report server. Off until switched on, and
 * nothing is collected until the phone is paired.
 */
export default function ReportSettings({ reporter }: Props) {
  const state = useSyncExternalStore(
    listener => reporter.subscribe(listener),
    () => reporter.getState(),
  );
  const [server, setServer] = useState(state.server ?? '');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pair = async () => {
    setBusy(true);
    setError('');
    const outcome = await reporter.pair(server, code);
    setBusy(false);
    if (outcome === 'ok') setCode('');
    else setError(pairMessage(outcome));
  };

  const sendNow = async () => {
    setBusy(true);
    await reporter.sync(true);
    setBusy(false);
  };

  const needsPairing = state.status === 'unpaired' || state.status === 'repair';

  return (
    <View>
      <Text style={styles.sectionHeader}>Rot Report</Text>
      <View style={styles.row}>
        <View style={styles.rowMain}>
          <View style={styles.info}>
            <Text style={styles.label}>Send to my Rot Report server</Text>
            <Text style={styles.desc}>
              Off unless you switch it on. Sends the pages and posts you see on Instagram and X, and what Quiet
              Feed hid, to a server you run. Messages are never read.
            </Text>
          </View>
          <Switch
            value={state.enabled}
            onValueChange={value => {
              setError('');
              void reporter.setEnabled(value);
            }}
            trackColor={{ false: '#dbdbdb', true: '#0F766E' }}
            thumbColor="#ffffff"
            accessibilityLabel="Send to my Rot Report server"
          />
        </View>

        {state.enabled ? <Text style={styles.status}>{syncLine(state, Date.now())}</Text> : null}

        {state.enabled && needsPairing ? (
          <View style={styles.form}>
            <Text style={styles.fieldLabel}>Server address</Text>
            <TextInput
              style={styles.input}
              value={server}
              onChangeText={setServer}
              placeholder="rotreport.example.com"
              placeholderTextColor="#a8a8a8"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              accessibilityLabel="Server address"
            />
            <Text style={styles.fieldLabel}>Pairing code from your dashboard</Text>
            <TextInput
              style={styles.input}
              value={code}
              onChangeText={setCode}
              placeholder="ABCDE-12345"
              placeholderTextColor="#a8a8a8"
              autoCapitalize="characters"
              autoCorrect={false}
              accessibilityLabel="Pairing code"
            />
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <TouchableOpacity
              style={[styles.button, styles.primary, busy && styles.disabled]}
              onPress={pair}
              disabled={busy}
              accessibilityRole="button">
              {busy ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.primaryText}>Pair this phone</Text>}
            </TouchableOpacity>
          </View>
        ) : null}

        {state.enabled && state.status === 'ready' ? (
          <View style={styles.form}>
            <Text style={styles.paired}>
              Paired with {state.server?.replace(/^https:\/\//, '')}
              {state.deviceName ? ` as ${state.deviceName}` : ''}.
            </Text>
            <View style={styles.buttons}>
              <TouchableOpacity
                style={[styles.button, styles.secondary, busy && styles.disabled]}
                onPress={sendNow}
                disabled={busy}
                accessibilityRole="button">
                <Text style={styles.secondaryText}>Send now</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.button, styles.secondary]}
                onPress={() => void reporter.disconnect()}
                accessibilityRole="button">
                <Text style={styles.dangerText}>Disconnect</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.hint}>
              Disconnect removes this phone's pairing and anything still waiting to be sent. What your server
              already has stays there.
            </Text>
          </View>
        ) : null}

        {state.enabled && state.status === 'repair' ? (
          <TouchableOpacity style={styles.link} onPress={() => void reporter.disconnect()} accessibilityRole="button">
            <Text style={styles.dangerText}>Disconnect instead</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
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
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#efefef',
  },
  rowMain: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  info: { flex: 1, marginRight: 12 },
  label: { fontSize: 16, fontWeight: '500', color: '#262626' },
  desc: { fontSize: 13, color: '#8e8e8e', marginTop: 2 },
  status: { fontSize: 13, color: '#262626', marginTop: 10 },
  form: { marginTop: 12 },
  fieldLabel: { fontSize: 13, color: '#8e8e8e', marginBottom: 4, marginTop: 8 },
  input: {
    borderWidth: 1,
    borderColor: '#dbdbdb',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: '#262626',
    backgroundColor: '#fafafa',
  },
  error: { fontSize: 13, color: '#B42318', marginTop: 8 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 10 },
  button: { minHeight: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  primary: { backgroundColor: '#0F766E', marginTop: 12 },
  primaryText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
  secondary: { borderWidth: 1, borderColor: '#dbdbdb', backgroundColor: '#ffffff' },
  secondaryText: { color: '#262626', fontSize: 15, fontWeight: '500' },
  dangerText: { color: '#B42318', fontSize: 15, fontWeight: '500' },
  disabled: { opacity: 0.6 },
  paired: { fontSize: 14, color: '#262626' },
  hint: { fontSize: 12, color: '#8e8e8e', marginTop: 8 },
  link: { marginTop: 10, minHeight: 44, justifyContent: 'center' },
});
