import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { FONTS, RADII } from '../theme/tokens';
import { formatRuDate, isValidIsoDate, todayIsoDate } from '../utils/date';

interface DatePickerModalProps {
  visible: boolean;
  currentDate: string;
  onSelect: (isoDate: string) => void;
  onClose: () => void;
}

const PRESETS = [
  { label: 'Сегодня (актуальная)', value: () => todayIsoDate() },
  { label: '01.03.2026 (весенние поправки)', value: () => '2026-03-01' },
  { label: '01.09.2024', value: () => '2024-09-01' },
  { label: '01.01.2023', value: () => '2023-01-01' },
];

export function DatePickerModal({
  visible,
  currentDate,
  onSelect,
  onClose,
}: DatePickerModalProps) {
  const { palette } = useTheme();
  const [custom, setCustom] = useState(currentDate);
  const [error, setError] = useState<string | null>(null);

  const handleApply = () => {
    const trimmed = custom.trim();
    if (!isValidIsoDate(trimmed)) {
      setError('Укажите дату в формате ГГГГ-ММ-ДД (например, 2024-05-15)');
      return;
    }
    setError(null);
    onSelect(trimmed);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        style={[styles.backdrop, { backgroundColor: palette.overlay }]}
        onPress={onClose}
      >
        <Pressable
          onPress={() => {}}
          style={[
            styles.card,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={styles.header}>
            <Ionicons name="time-outline" size={22} color={palette.accent} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: palette.text, fontFamily: FONTS.serif }]}>
                Редакция закона на дату
              </Text>
              <Text style={[styles.sub, { color: palette.textSecondary }]}>
                Создаст новый диалог с нормами, действовавшими в указанный день
              </Text>
            </View>
          </View>

          <View style={styles.presets}>
            {PRESETS.map((p) => {
              const val = p.value();
              const active = val === currentDate;
              return (
                <Pressable
                  key={p.label}
                  onPress={() => {
                    onSelect(val);
                    onClose();
                  }}
                  style={[
                    styles.presetRow,
                    {
                      backgroundColor: active ? palette.accentSoft : palette.surfaceAlt,
                      borderColor: active ? palette.accent : palette.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.presetLabel,
                      { color: active ? palette.accent : palette.text },
                    ]}
                  >
                    {p.label}
                  </Text>
                  <Text style={[styles.presetDate, { color: palette.textMuted }]}>
                    {formatRuDate(val)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={{ gap: 6 }}>
            <Text style={[styles.inputLabel, { color: palette.textMuted }]}>
              ИЛИ ТОЧНАЯ ДАТА (ГГГГ-ММ-ДД)
            </Text>
            <View style={styles.inputRow}>
              <TextInput
                value={custom}
                onChangeText={(v) => {
                  setCustom(v);
                  setError(null);
                }}
                placeholder="2024-05-15"
                placeholderTextColor={palette.textMuted}
                autoCapitalize="none"
                style={[
                  styles.input,
                  {
                    color: palette.text,
                    backgroundColor: palette.surfaceAlt,
                    borderColor: error ? palette.danger : palette.borderStrong,
                  },
                ]}
              />
              <Pressable
                onPress={handleApply}
                style={[styles.applyBtn, { backgroundColor: palette.accent }]}
              >
                <Text style={[styles.applyText, { color: palette.accentText }]}>Применить</Text>
              </Pressable>
            </View>
            {error ? <Text style={[styles.error, { color: palette.danger }]}>{error}</Text> : null}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: 20,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  sub: {
    fontSize: 12.5,
    lineHeight: 17,
    marginTop: 2,
  },
  presets: {
    gap: 8,
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  presetLabel: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  presetDate: {
    fontSize: 12,
  },
  inputLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.sm,
    borderWidth: 1,
    fontSize: 14,
  },
  applyBtn: {
    paddingHorizontal: 14,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  error: {
    fontSize: 12,
  },
});
