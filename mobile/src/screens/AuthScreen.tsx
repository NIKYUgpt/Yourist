import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BrandMark } from '../components/BrandMark';
import { useApp } from '../state/AppContext';
import { useTheme } from '../theme/ThemeContext';
import { FONTS, RADII } from '../theme/tokens';

export function AuthScreen() {
  const { palette, mode, toggleMode } = useTheme();
  const { settings, updateSettings, login, loginDemo, register, verifyEmail } = useApp();

  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pdConsent, setPdConsent] = useState(true);
  const [verifyToken, setVerifyToken] = useState('');
  const [showVerify, setShowVerify] = useState(false);
  const [showServerUrl, setShowServerUrl] = useState(false);
  const [apiUrlDraft, setApiUrlDraft] = useState(settings.apiBaseUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleSubmit = async () => {
    setError(null);
    setInfo(null);

    if (!email.trim() || !password) {
      setError('Укажите email и пароль.');
      return;
    }
    if (tab === 'register' && !pdConsent) {
      setError('Для регистрации необходимо согласие на обработку ПДн (ст. 9 152-ФЗ).');
      return;
    }

    setBusy(true);
    try {
      if (!settings.useMock && apiUrlDraft.trim() !== settings.apiBaseUrl) {
        await updateSettings({ apiBaseUrl: apiUrlDraft.trim() });
      }
      if (tab === 'login') {
        await login(email, password);
      } else {
        await register(email, password, pdConsent);
        if (!settings.useMock) {
          setShowVerify(true);
          setInfo(
            'Аккаунт создан. Вставьте токен подтверждения из письма (в dev-режиме — из логов api).',
          );
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выполнить вход');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
    if (!verifyToken.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await verifyEmail(verifyToken);
      setShowVerify(false);
      setTab('login');
      setInfo('Email подтверждён. Теперь можно войти.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка подтверждения email');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.topRow}>
          <View
            style={[
              styles.envPill,
              { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
            ]}
          >
            <View
              style={[
                styles.envDot,
                { backgroundColor: settings.useMock ? palette.gold : palette.success },
              ]}
            />
            <Text style={[styles.envText, { color: palette.textSecondary }]}>
              {settings.useMock ? 'Демо-режим (моки ТК РФ)' : 'Живой сервер API'}
            </Text>
          </View>

          <Pressable
            onPress={toggleMode}
            style={[
              styles.iconBtn,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Ionicons
              name={mode === 'light' ? 'moon-outline' : 'sunny-outline'}
              size={18}
              color={palette.text}
            />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.hero}>
            <BrandMark
              size="lg"
              subtitle="Правовой анализ по актуальным редакциям ТК РФ с проверкой ссылок и защитой 152-ФЗ"
            />
          </View>

          {/* Быстрый вход в демо без сервера */}
          <Pressable
            onPress={() => void loginDemo()}
            style={({ pressed }) => [
              styles.demoBanner,
              {
                backgroundColor: palette.codexBg,
                borderColor: palette.gold,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <View style={[styles.demoIcon, { backgroundColor: palette.goldSoft }]}>
              <Ionicons name="sparkles-outline" size={20} color={palette.gold} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.demoTitle, { color: palette.text, fontFamily: FONTS.serif }]}>
                Открыть интерактивное демо
              </Text>
              <Text style={[styles.demoSub, { color: palette.textSecondary }]}>
                Без запуска Docker: чат, голос, фото, 409-уточнение и кодекс ТК РФ
              </Text>
            </View>
            <Ionicons name="arrow-forward" size={18} color={palette.gold} />
          </Pressable>

          {/* Основная карточка входа / регистрации */}
          <View
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View
              style={[
                styles.tabs,
                { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
              ]}
            >
              <Pressable
                onPress={() => {
                  setTab('login');
                  setError(null);
                }}
                style={[styles.tabBtn, tab === 'login' && { backgroundColor: palette.surface }]}
              >
                <Text
                  style={[
                    styles.tabText,
                    {
                      color: tab === 'login' ? palette.text : palette.textMuted,
                      fontWeight: tab === 'login' ? '700' : '500',
                    },
                  ]}
                >
                  Вход
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setTab('register');
                  setError(null);
                }}
                style={[styles.tabBtn, tab === 'register' && { backgroundColor: palette.surface }]}
              >
                <Text
                  style={[
                    styles.tabText,
                    {
                      color: tab === 'register' ? palette.text : palette.textMuted,
                      fontWeight: tab === 'register' ? '700' : '500',
                    },
                  ]}
                >
                  Регистрация
                </Text>
              </Pressable>
            </View>

            <View style={styles.field}>
              <Text style={[styles.label, { color: palette.textSecondary }]}>Email</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="name@example.com"
                placeholderTextColor={palette.textMuted}
                keyboardType="email-address"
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

            <View style={styles.field}>
              <Text style={[styles.label, { color: palette.textSecondary }]}>Пароль</Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Минимум 8 символов"
                placeholderTextColor={palette.textMuted}
                secureTextEntry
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

            {tab === 'register' ? (
              <Pressable
                onPress={() => setPdConsent((v) => !v)}
                style={styles.consentRow}
              >
                <Ionicons
                  name={pdConsent ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={pdConsent ? palette.accent : palette.textMuted}
                />
                <Text style={[styles.consentText, { color: palette.textSecondary }]}>
                  Даю согласие на обработку персональных данных в соответствии со ст. 9 152-ФЗ
                  (вопросы обезличиваются до обращения к ИИ).
                </Text>
              </Pressable>
            ) : null}

            {error ? (
              <View style={[styles.alert, { backgroundColor: palette.dangerSoft }]}>
                <Ionicons name="alert-circle-outline" size={16} color={palette.danger} />
                <Text style={[styles.alertText, { color: palette.danger }]}>{error}</Text>
              </View>
            ) : null}

            {info ? (
              <View style={[styles.alert, { backgroundColor: palette.successSoft }]}>
                <Ionicons name="checkmark-circle-outline" size={16} color={palette.success} />
                <Text style={[styles.alertText, { color: palette.success }]}>{info}</Text>
              </View>
            ) : null}

            {showVerify ? (
              <View style={styles.verifyBox}>
                <Text style={[styles.label, { color: palette.textSecondary }]}>
                  Токен подтверждения email
                </Text>
                <View style={styles.verifyRow}>
                  <TextInput
                    value={verifyToken}
                    onChangeText={setVerifyToken}
                    placeholder="Вставьте токен"
                    placeholderTextColor={palette.textMuted}
                    autoCapitalize="none"
                    style={[
                      styles.input,
                      {
                        flex: 1,
                        color: palette.text,
                        backgroundColor: palette.surfaceAlt,
                        borderColor: palette.border,
                      },
                    ]}
                  />
                  <Pressable
                    onPress={handleVerify}
                    style={[styles.smallBtn, { backgroundColor: palette.accent }]}
                  >
                    <Text style={{ color: palette.accentText, fontWeight: '700', fontSize: 13 }}>
                      ОК
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            <Pressable
              onPress={handleSubmit}
              disabled={busy}
              style={[
                styles.primaryBtn,
                { backgroundColor: palette.accent, opacity: busy ? 0.65 : 1 },
              ]}
            >
              {busy ? (
                <ActivityIndicator color={palette.accentText} />
              ) : (
                <Text style={[styles.primaryBtnText, { color: palette.accentText }]}>
                  {tab === 'login' ? 'Войти в Yourist' : 'Создать аккаунт'}
                </Text>
              )}
            </Pressable>

            {/* Настройка подключения к живому серверу */}
            <View style={[styles.serverSection, { borderTopColor: palette.border }]}>
              <Pressable
                onPress={() => setShowServerUrl((v) => !v)}
                style={styles.serverToggle}
              >
                <Ionicons name="server-outline" size={15} color={palette.textMuted} />
                <Text style={[styles.serverToggleText, { color: palette.textMuted }]}>
                  Подключение к своему серверу Yourist
                </Text>
                <Ionicons
                  name={showServerUrl ? 'chevron-up' : 'chevron-down'}
                  size={15}
                  color={palette.textMuted}
                />
              </Pressable>

              {showServerUrl ? (
                <View style={{ gap: 10, marginTop: 10 }}>
                  <View style={styles.modeSwitchRow}>
                    <Pressable
                      onPress={() => void updateSettings({ useMock: true })}
                      style={[
                        styles.modeChip,
                        {
                          backgroundColor: settings.useMock
                            ? palette.accentSoft
                            : palette.surfaceAlt,
                          borderColor: settings.useMock ? palette.accent : palette.border,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 12.5,
                          fontWeight: '600',
                          color: settings.useMock ? palette.accent : palette.textSecondary,
                        }}
                      >
                        Демо (Mock)
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void updateSettings({ useMock: false })}
                      style={[
                        styles.modeChip,
                        {
                          backgroundColor: !settings.useMock
                            ? palette.accentSoft
                            : palette.surfaceAlt,
                          borderColor: !settings.useMock ? palette.accent : palette.border,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 12.5,
                          fontWeight: '600',
                          color: !settings.useMock ? palette.accent : palette.textSecondary,
                        }}
                      >
                        Живой API
                      </Text>
                    </Pressable>
                  </View>

                  {!settings.useMock ? (
                    <TextInput
                      value={apiUrlDraft}
                      onChangeText={setApiUrlDraft}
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
                  ) : null}
                </View>
              ) : null}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 8,
  },
  envPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  envDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  envText: {
    fontSize: 12,
    fontWeight: '600',
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 20,
    gap: 16,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  hero: {
    marginTop: 8,
    marginBottom: 4,
    alignItems: 'center',
  },
  demoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: RADII.md,
    borderWidth: 1.5,
  },
  demoIcon: {
    width: 38,
    height: 38,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  demoTitle: {
    fontSize: 15.5,
    fontWeight: '700',
  },
  demoSub: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  tabs: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: RADII.xs,
    alignItems: 'center',
  },
  tabText: { fontSize: 13.5 },
  field: { gap: 6 },
  label: { fontSize: 12.5, fontWeight: '600' },
  input: {
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: RADII.sm,
    borderWidth: 1,
    fontSize: 14.5,
  },
  consentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  consentText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: RADII.sm,
  },
  alertText: { fontSize: 12.5, flex: 1, fontWeight: '500' },
  verifyBox: { gap: 6 },
  verifyRow: { flexDirection: 'row', gap: 8 },
  smallBtn: {
    paddingHorizontal: 14,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    paddingVertical: 13,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  serverSection: {
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  serverToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  serverToggleText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '500',
  },
  modeSwitchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
  },
});
