import React, { useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import type { Reporter } from '../utils/report/reporter';
import { pairMessage, syncLine } from '../utils/report/text';
import { useStyles } from '../theme';
import type { Theme } from '../utils/theme';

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
  const [styles, t] = useStyles(makeStyles);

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

  // Disconnect can't be undone from here: the pairing code is used up, and
  // anything waiting to be sent is deleted. So it asks first.
  const disconnect = () => {
    Alert.alert(
      'Disconnect this phone?',
      'This removes the pairing and deletes anything still waiting to be sent. What your server already has stays there. To report again you will need a new pairing code.',
      [
        { text: 'Keep paired', style: 'cancel' },
        { text: 'Disconnect', style: 'destructive', onPress: () => void reporter.disconnect() },
      ],
    );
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
            trackColor={{ false: t.trackOff, true: t.accent }}
            thumbColor={t.thumb}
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
              placeholderTextColor={t.placeholder}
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
              placeholderTextColor={t.placeholder}
              autoCapitalize="characters"
              autoCorrect={false}
              accessibilityLabel="Pairing code"
            />
            {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
            <TouchableOpacity
              style={[styles.button, styles.primary, busy && styles.disabled]}
              onPress={pair}
              disabled={busy}
              accessibilityRole="button">
              {busy ? <ActivityIndicator color={t.onAccent} /> : <Text style={styles.primaryText}>Pair this phone</Text>}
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
                onPress={disconnect}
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

const makeStyles = (t: Theme) => StyleSheet.create({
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
    backgroundColor: t.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: t.lineSoft,
  },
  rowMain: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  info: { flex: 1, marginRight: 12 },
  label: { fontSize: 15, fontWeight: '500', color: t.text },
  desc: { fontSize: 13, color: t.muted, marginTop: 2 },
  status: { fontSize: 13, color: t.text, marginTop: 10 },
  form: { marginTop: 12 },
  fieldLabel: { fontSize: 13, color: t.muted, marginBottom: 4, marginTop: 8 },
  input: {
    borderWidth: 1,
    borderColor: t.line,
    borderRadius: 8,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: t.text,
    backgroundColor: t.sunken,
  },
  error: { fontSize: 13, color: t.danger, marginTop: 8 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 10 },
  button: { minHeight: 48, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  primary: { backgroundColor: t.accent, marginTop: 12 },
  primaryText: { color: t.onAccent, fontSize: 16, fontWeight: '600' },
  secondary: { borderWidth: 1, borderColor: t.line, backgroundColor: t.surface },
  secondaryText: { color: t.text, fontSize: 15, fontWeight: '500' },
  dangerText: { color: t.danger, fontSize: 15, fontWeight: '500' },
  disabled: { opacity: 0.6 },
  paired: { fontSize: 14, color: t.text },
  hint: { fontSize: 13, color: t.muted, marginTop: 8 },
  link: { marginTop: 10, minHeight: 48, justifyContent: 'center' },
});
