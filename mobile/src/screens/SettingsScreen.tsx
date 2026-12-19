import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../state/AppContext';
import { useTheme } from '../theme/ThemeContext';
import { FONTS, RADII } from '../theme/tokens';

interface SettingsScreenProps {
  onBack: () => void;
}

export function SettingsScreen({ onBack }: SettingsScreenProps) {
  const { palette, mode, setMode } = useTheme();
  const { user, settings, updateSettings, checkHealth, logout } = useApp();

  const [apiUrl, setApiUrl] = useState(settings.apiBaseUrl);
  const [corpusUrl, setCorpusUrl] = useState(settings.corpusBaseUrl);
  const [checking, setChecking] = useState(false);
  const [healthResult, setHealthResult] = useState<{ ok: boolean; message: string } | null>(null);

  const handleSaveUrls = async () => {
    try {
      await updateSettings({
      apiBaseUrl: apiUrl.trim() || 'http://127.0.0.1:8000',
      corpusBaseUrl: corpusUrl.trim() || 'http://127.0.0.1:8001',
      });
    } catch {
      setHealthResult({ok:false, message:'Проверьте HTTPS-адреса API и корпуса.'});
      return;
    }
    setChecking(true);
    const res = await checkHealth();
    setHealthResult(res);
    setChecking(false);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
      <View style={[styles.header, { borderBottomColor: palette.border }]}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: palette.text, fontFamily: FONTS.serif }]}>
          Настройки
        </Text>
        <View style={{ width: 32 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Профиль */}
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <Text style={[styles.sectionLabel, { color: palette.textMuted }]}>ПРОФИЛЬ</Text>
          <View style={styles.profileRow}>
            <View style={[styles.avatar, { backgroundColor: palette.accentSoft }]}>
              <Ionicons name="person-outline" size={20} color={palette.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.profileEmail, { color: palette.text }]}>{user?.email}</Text>
              <Text style={[styles.profileRole, { color: palette.textSecondary }]}>
                Роль: {user?.role || 'user'}
              </Text>
            </View>
          </View>
        </View>

        {/* Тема оформления */}
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <Text style={[styles.sectionLabel, { color: palette.textMuted }]}>ОФОРМЛЕНИЕ</Text>
          <View style={styles.optionRow}>
            <Pressable
              onPress={() => setMode('light')}
              style={[
                styles.optionBtn,
                {
                  backgroundColor: mode === 'light' ? palette.accentSoft : palette.surfaceAlt,
                  borderColor: mode === 'light' ? palette.accent : palette.border,
                },
              ]}
            >
              <Ionicons
                name="book-outline"
                size={18}
                color={mode === 'light' ? palette.accent : palette.textSecondary}
              />
              <Text
                style={[
                  styles.optionTitle,
                  { color: mode === 'light' ? palette.accent : palette.text },
                ]}
              >
                Цифровой кодекс
              </Text>
              <Text style={[styles.optionSub, { color: palette.textMuted }]}>Светлая</Text>
            </Pressable>

            <Pressable
              onPress={() => setMode('dark')}
              style={[
                styles.optionBtn,
                {
                  backgroundColor: mode === 'dark' ? palette.accentSoft : palette.surfaceAlt,
                  borderColor: mode === 'dark' ? palette.accent : palette.border,
                },
              ]}
            >
              <Ionicons
                name="shield-outline"
                size={18}
                color={mode === 'dark' ? palette.accent : palette.textSecondary}
              />
              <Text
                style={[
                  styles.optionTitle,
                  { color: mode === 'dark' ? palette.accent : palette.text },
                ]}
              >
                Private Vault
              </Text>
              <Text style={[styles.optionSub, { color: palette.textMuted }]}>Тёмная</Text>
            </Pressable>
          </View>
        </View>

        {/* Подключение к серверу */}
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <Text style={[styles.sectionLabel, { color: palette.textMuted }]}>
            ИСТОЧНИК ДАННЫХ И СЕРВЕР
          </Text>

          <View style={styles.optionRow}>
            <Pressable
              onPress={() => {
                setHealthResult(null);
                void updateSettings({ useMock: true });
              }}
              style={[
                styles.optionBtn,
                {
                  backgroundColor: settings.useMock ? palette.accentSoft : palette.surfaceAlt,
                  borderColor: settings.useMock ? palette.accent : palette.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.optionTitle,
                  { color: settings.useMock ? palette.accent : palette.text },
                ]}
              >
                Демо (Mock)
              </Text>
              <Text style={[styles.optionSub, { color: palette.textMuted }]}>Локальный ТК РФ</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setHealthResult(null);
                void updateSettings({ useMock: false });
              }}
              style={[
                styles.optionBtn,
                {
                  backgroundColor: !settings.useMock ? palette.accentSoft : palette.surfaceAlt,
                  borderColor: !settings.useMock ? palette.accent : palette.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.optionTitle,
                  { color: !settings.useMock ? palette.accent : palette.text },
                ]}
              >
                Живой API
              </Text>
              <Text style={[styles.optionSub, { color: palette.textMuted }]}>FastAPI + Corpus</Text>
            </Pressable>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
              Основной API (:8000)
            </Text>
            <TextInput
              value={apiUrl}
              onChangeText={setApiUrl}
              placeholder="http://192.168.1.10:8000"
              placeholderTextColor={palette.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                {
                  color: palette.text,
                  backgroundColor: palette.surfaceAlt,
                  borderColor: palette.border,
                },
              ]}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
              Сервис корпуса (:8001)
            </Text>
            <TextInput
              value={corpusUrl}
              onChangeText={setCorpusUrl}
              placeholder="http://192.168.1.10:8001"
              placeholderTextColor={palette.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                {
                  color: palette.text,
                  backgroundColor: palette.surfaceAlt,
                  borderColor: palette.border,
                },
              ]}
            />
          </View>

          <Pressable
            onPress={() => void handleSaveUrls()}
            disabled={checking}
            style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
          >
            {checking ? (
              <ActivityIndicator color={palette.accentText} />
            ) : (
              <Text style={[styles.primaryBtnText, { color: palette.accentText }]}>
                Сохранить и проверить /health
              </Text>
            )}
          </Pressable>

          {healthResult ? (
            <View
              style={[
                styles.healthBox,
                {
                  backgroundColor: healthResult.ok
                    ? palette.successSoft
                    : palette.dangerSoft,
                },
              ]}
            >
              <Ionicons
                name={healthResult.ok ? 'checkmark-circle' : 'alert-circle'}
                size={16}
                color={healthResult.ok ? palette.success : palette.danger}
              />
              <Text
                style={[
                  styles.healthText,
                  { color: healthResult.ok ? palette.success : palette.danger },
                ]}
              >
                {healthResult.message}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Выход */}
        <Pressable
          onPress={() => void logout()}
          style={[
            styles.logoutBtn,
            { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
          ]}
        >
          <Ionicons name="log-out-outline" size={18} color={palette.danger} />
          <Text style={[styles.logoutText, { color: palette.danger }]}>Выйти из аккаунта</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '700',
  },
  content: {
    padding: 16,
    gap: 14,
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
  },
  card: {
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileEmail: {
    fontSize: 15,
    fontWeight: '700',
  },
  profileRole: {
    fontSize: 12.5,
    marginTop: 2,
  },
  optionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  optionBtn: {
    flex: 1,
    padding: 12,
    borderRadius: RADII.sm,
    borderWidth: 1,
    gap: 4,
    alignItems: 'flex-start',
  },
  optionTitle: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  optionSub: {
    fontSize: 11.5,
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.sm,
    borderWidth: 1,
    fontSize: 14,
  },
  primaryBtn: {
    paddingVertical: 12,
    borderRadius: RADII.sm,
    alignItems: 'center',
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  healthBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: RADII.sm,
  },
  healthText: {
    fontSize: 12.5,
    fontWeight: '600',
    flex: 1,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  logoutText: {
    fontSize: 14.5,
    fontWeight: '700',
  },
});
