import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { RADII } from '../theme/tokens';

interface PrivacyPillProps {
  pii: Record<string, number>;
  compact?: boolean;
}

const PII_LABELS: Record<string, string> = {
  ФИО: 'ФИО',
  PERSON: 'ФИО',
  PHONE: 'телефон',
  ТЕЛЕФОН: 'телефон',
  EMAIL: 'email',
  ОРГАНИЗАЦИЯ: 'организация',
  ORG: 'организация',
  ПАСПОРТ: 'паспорт',
  ДАТА_РОЖДЕНИЯ: 'дата рождения',
  ИНН: 'ИНН',
  СНИЛС: 'СНИЛС',
  АДРЕС: 'адрес',
};

export function PrivacyPill({ pii, compact = false }: PrivacyPillProps) {
  const { palette } = useTheme();
  const [open, setOpen] = useState(false);

  const entries = Object.entries(pii || {}).filter(([, count]) => count > 0);
  if (entries.length === 0) return null;

  const total = entries.reduce((acc, [, n]) => acc + n, 0);
  const summaryText = entries
    .slice(0, 2)
    .map(([k, n]) => `${n} ${PII_LABELS[k] || k.toLowerCase()}`)
    .join(', ');

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.pill,
          {
            backgroundColor: palette.accentSoft,
            borderColor: palette.border,
            opacity: pressed ? 0.78 : 1,
          },
        ]}
      >
        <Ionicons name="shield-checkmark-outline" size={14} color={palette.accent} />
        <Text style={[styles.pillText, { color: palette.accent }]} numberOfLines={1}>
          {compact ? `152-ФЗ · скрыто: ${total}` : `Скрыто перед ИИ: ${summaryText} · 152-ФЗ`}
        </Text>
        <Ionicons name="chevron-forward" size={12} color={palette.accent} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={[styles.backdrop, { backgroundColor: palette.overlay }]} onPress={() => setOpen(false)}>
          <Pressable
            onPress={() => {}}
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={styles.cardHeader}>
              <View style={[styles.iconCircle, { backgroundColor: palette.accentSoft }]}>
                <Ionicons name="shield-checkmark" size={20} color={palette.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: palette.text }]}>
                  Защита персональных данных
                </Text>
                <Text style={[styles.cardSub, { color: palette.textMuted }]}>
                  Контур обезличивания deid · ст. 9 152-ФЗ
                </Text>
              </View>
            </View>

            <Text style={[styles.bodyText, { color: palette.textSecondary }]}>
              Перед обращением к языковой модели ваши данные автоматически заменяются на метки
              ([ФИО_1], [ТЕЛЕФОН_1]) и восстанавливаются только в ответе на вашем экране. В базе
              данных хранится только обезличенная версия.
            </Text>

            <View style={[styles.statsBox, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
              {entries.map(([key, count]) => (
                <View key={key} style={styles.statRow}>
                  <Text style={[styles.statKey, { color: palette.text }]}>
                    {PII_LABELS[key] || key}
                  </Text>
                  <Text style={[styles.statVal, { color: palette.accent }]}>{count}</Text>
                </View>
              ))}
            </View>

            <Pressable
              onPress={() => setOpen(false)}
              style={[styles.closeBtn, { backgroundColor: palette.accent }]}
            >
              <Text style={[styles.closeBtnText, { color: palette.accentText }]}>Понятно</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    borderWidth: 1,
    marginBottom: 8,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '600',
  },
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
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  cardSub: {
    fontSize: 12,
    marginTop: 2,
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 20,
  },
  statsBox: {
    borderRadius: RADII.sm,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statKey: {
    fontSize: 14,
    fontWeight: '500',
  },
  statVal: {
    fontSize: 14,
    fontWeight: '700',
  },
  closeBtn: {
    borderRadius: RADII.sm,
    paddingVertical: 11,
    alignItems: 'center',
  },
  closeBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
