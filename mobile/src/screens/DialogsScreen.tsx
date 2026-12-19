import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BrandMark } from '../components/BrandMark';
import { DatePickerModal } from '../components/DatePickerModal';
import { useApp } from '../state/AppContext';
import { useTheme } from '../theme/ThemeContext';
import { FONTS, RADII } from '../theme/tokens';
import type { DialogOut } from '../types/api';
import { formatRuDate, getSessionTtlStatus, todayIsoDate } from '../utils/date';

interface DialogsScreenProps {
  onOpenDialog: (dialog: DialogOut) => void;
  onOpenSettings: () => void;
}

function showDialogError(error: unknown) {
  const message = error instanceof Error ? error.message : 'Проверьте сеть и повторите действие.';
  if (Platform.OS === 'web') globalThis.alert?.(message);
  else Alert.alert('Не удалось выполнить действие', message);
}

export function DialogsScreen({ onOpenDialog, onOpenSettings }: DialogsScreenProps) {
  const { palette, mode, toggleMode } = useTheme();
  const {
    user,
    settings,
    dialogs,
    dialogsLoading,
    refreshDialogs,
    createDialog,
    deleteDialog,
  } = useApp();

  const [creating, setCreating] = useState(false);
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState(todayIsoDate());

  useEffect(() => {
    void refreshDialogs().catch(showDialogError);
  }, [refreshDialogs]);

  const handleNewDialog = async (customDate?: string) => {
    setCreating(true);
    try {
      const created = await createDialog(customDate || selectedDate);
      onOpenDialog(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось создать диалог';
      if (Platform.OS === 'web') {
        globalThis.alert?.(msg);
      } else {
        Alert.alert('Ошибка', msg);
      }
    } finally {
      setCreating(false);
    }
  };

  const confirmDelete = (dialog: DialogOut) => {
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.('Удалить этот диалог и его таблицу меток?')) {
        void deleteDialog(dialog.id).catch(showDialogError);
      }
      return;
    }
    Alert.alert(
      'Удалить диалог?',
      'Обезличенные сообщения в базе и временная таблица меток в deid будут удалены безвозвратно.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => void deleteDialog(dialog.id).catch(showDialogError),
        },
      ],
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
      {/* Шапка */}
      <View style={[styles.header, { borderBottomColor: palette.border }]}>
        <BrandMark size="sm" />
        <View style={styles.headerActions}>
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
          <Pressable
            onPress={onOpenSettings}
            style={[
              styles.iconBtn,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Ionicons name="settings-outline" size={18} color={palette.text} />
          </Pressable>
        </View>
      </View>

      <View style={styles.container}>
        {/* Карточка новой консультации */}
        <View
          style={[
            styles.ctaCard,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={styles.ctaTop}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[styles.kicker, { color: palette.accent }]}>
                ТРУДОВОЕ ПРАВО РФ · {settings.useMock ? 'ДЕМО' : 'ОНЛАЙН'}
              </Text>
              <Text style={[styles.ctaTitle, { color: palette.text, fontFamily: FONTS.serif }]}>
                Новая юридическая консультация
              </Text>
            </View>
          </View>

          <View style={styles.ctaControls}>
            <Pressable
              onPress={() => setDateModalOpen(true)}
              style={[
                styles.dateChip,
                { backgroundColor: palette.codexBg, borderColor: palette.codexBorder },
              ]}
            >
              <Ionicons name="calendar-outline" size={15} color={palette.accent} />
              <Text style={[styles.dateChipText, { color: palette.text }]}>
                ТК РФ на {formatRuDate(selectedDate)}
              </Text>
              <Ionicons name="chevron-down" size={14} color={palette.textMuted} />
            </Pressable>

            <Pressable
              onPress={() => void handleNewDialog()}
              disabled={creating}
              style={[
                styles.newBtn,
                { backgroundColor: palette.accent, opacity: creating ? 0.65 : 1 },
              ]}
            >
              {creating ? (
                <ActivityIndicator size="small" color={palette.accentText} />
              ) : (
                <>
                  <Ionicons name="add" size={18} color={palette.accentText} />
                  <Text style={[styles.newBtnText, { color: palette.accentText }]}>Начать</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
            ВАШИ ДИАЛОГИ ({dialogs.length})
          </Text>
          <Text style={[styles.userEmail, { color: palette.textMuted }]}>
            {user?.email}
          </Text>
        </View>

        {dialogsLoading && dialogs.length === 0 ? (
          <View style={styles.center}>
            <ActivityIndicator color={palette.accent} />
          </View>
        ) : (
          <FlatList
            data={dialogs}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
            ListEmptyComponent={
              <View
                style={[
                  styles.emptyBox,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Ionicons name="chatbubbles-outline" size={30} color={palette.textMuted} />
                <Text style={[styles.emptyTitle, { color: palette.text }]}>
                  Диалогов пока нет
                </Text>
                <Text style={[styles.emptySub, { color: palette.textSecondary }]}>
                  Нажмите «Начать», чтобы задать вопрос текстом, голосом или по фото документа.
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const ttl = getSessionTtlStatus(item.expires_at);
              return (
                <Pressable
                  onPress={() => onOpenDialog(item)}
                  style={({ pressed }) => [
                    styles.dialogCard,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <View style={styles.dialogRowTop}>
                    <Text
                      style={[
                        styles.dialogTitle,
                        { color: palette.text, fontFamily: FONTS.serif },
                      ]}
                      numberOfLines={2}
                    >
                      {item.preview || `Диалог от ${formatRuDate(item.created_at)}`}
                    </Text>
                    <Pressable
                      onPress={() => confirmDelete(item)}
                      hitSlop={10}
                      style={{ padding: 4 }}
                    >
                      <Ionicons name="trash-outline" size={17} color={palette.textMuted} />
                    </Pressable>
                  </View>

                  <View style={styles.dialogMetaRow}>
                    <View style={[styles.metaPill, { backgroundColor: palette.surfaceAlt }]}>
                      <Ionicons name="book-outline" size={12} color={palette.accent} />
                      <Text style={[styles.metaPillText, { color: palette.textSecondary }]}>
                        Закон на {formatRuDate(item.on_date)}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.metaPill,
                        {
                          backgroundColor: ttl.expired
                            ? palette.surfaceAlt
                            : palette.successSoft,
                        },
                      ]}
                    >
                      <Ionicons
                        name={ttl.expired ? 'lock-closed-outline' : 'shield-checkmark-outline'}
                        size={12}
                        color={ttl.expired ? palette.textMuted : palette.success}
                      />
                      <Text
                        style={[
                          styles.metaPillText,
                          { color: ttl.expired ? palette.textMuted : palette.success },
                        ]}
                      >
                        {ttl.label}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              );
            }}
          />
        )}

        <View style={styles.footerNote}>
          <Ionicons name="lock-closed-outline" size={13} color={palette.textMuted} />
          <Text style={[styles.footerNoteText, { color: palette.textMuted }]}>
            История на сервере хранится обезличенной (ст. 9 152-ФЗ).
          </Text>
        </View>
      </View>

      <DatePickerModal
        visible={dateModalOpen}
        currentDate={selectedDate}
        onSelect={(d) => setSelectedDate(d)}
        onClose={() => setDateModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
  },
  ctaCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: 16,
    gap: 12,
    marginBottom: 16,
  },
  ctaTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  kicker: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  ctaTitle: {
    fontSize: 19,
    fontWeight: '700',
  },
  ctaControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dateChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  dateChipText: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: RADII.sm,
  },
  newBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  userEmail: {
    fontSize: 12,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    padding: 26,
    borderRadius: RADII.md,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  dialogCard: {
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  dialogRowTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  dialogTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    flex: 1,
    lineHeight: 21,
  },
  dialogMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  metaPillText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  footerNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  footerNoteText: {
    fontSize: 11.5,
  },
});
