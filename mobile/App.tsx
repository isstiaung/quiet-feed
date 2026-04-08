import React, { useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import WebViewScreen from './src/screens/WebViewScreen';
import SettingsScreen from './src/screens/SettingsScreen';

export default function App() {
  const [screen, setScreen] = useState<'webview' | 'settings'>('webview');

  return (
    <SafeAreaProvider>
      {screen === 'settings' ? (
        <SettingsScreen onBack={() => setScreen('webview')} />
      ) : (
        <WebViewScreen onOpenSettings={() => setScreen('settings')} />
      )}
    </SafeAreaProvider>
  );
}
