import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { AuthScreen } from './src/screens/AuthScreen';
import { ChatScreen } from './src/screens/ChatScreen';
import { DialogsScreen } from './src/screens/DialogsScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { AppProvider, useApp } from './src/state/AppContext';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import type { DialogOut } from './src/types/api';

type Route =
  | { name: 'dialogs' }
  | { name: 'chat'; dialog: DialogOut }
  | { name: 'settings' };

function AppShell() {
  const { palette, mode } = useTheme();
  const { booting, user, dialogs } = useApp();
  const [route, setRoute] = useState<Route>({ name: 'dialogs' });

  if (booting) {
    return (
      <View style={[styles.boot, { backgroundColor: palette.bg }]}>
        <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
        <ActivityIndicator size="large" color={palette.accent} />
      </View>
    );
  }

  if (!user) {
    return (
      <>
        <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
        <AuthScreen />
      </>
    );
  }

  const activeDialog =
    route.name === 'chat'
      ? dialogs.find((d) => d.id === route.dialog.id) || route.dialog
      : null;

  return (
    <>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      {route.name === 'settings' ? (
        <SettingsScreen onBack={() => setRoute({ name: 'dialogs' })} />
      ) : route.name === 'chat' && activeDialog ? (
        <ChatScreen
          dialog={activeDialog}
          onBack={() => setRoute({ name: 'dialogs' })}
          onSwitchDialog={(next) => setRoute({ name: 'chat', dialog: next })}
        />
      ) : (
        <DialogsScreen
          onOpenDialog={(dialog) => setRoute({ name: 'chat', dialog })}
          onOpenSettings={() => setRoute({ name: 'settings' })}
        />
      )}
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppProvider>
          <AppShell />
        </AppProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
