import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { FONTS, RADII } from '../theme/tokens';
import type { CitationOut } from '../types/api';
import { formatRuDate } from '../utils/date';

interface CitationChipsProps {
  citations: CitationOut[];
  onPressCitation: (citation: CitationOut) => void;
}

export function CitationChips({ citations, onPressCitation }: CitationChipsProps) {
  const { palette } = useTheme();
  if (!citations || citations.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <Text style={[styles.heading, { color: palette.textMuted }]}>
        ПРОВЕРЕННЫЕ НОРМЫ · НАЖМИТЕ, ЧТОБЫ ОТКРЫТЬ КОДЕКС
      </Text>
      <View style={styles.list}>
        {citations.map((c, idx) => {
          const dotColor =
            c.severity === 'ok'
              ? palette.success
              : c.severity === 'warning'
                ? palette.warning
                : c.severity === 'error'
                  ? palette.danger
                  : palette.textMuted;

          const hasFutureChange = c.changes_on && c.changes_on.length > 0;

          return (
            <Pressable
              key={`${c.key}-${idx}`}
              onPress={() => onPressCitation(c)}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: palette.codexBg,
                  borderColor: palette.codexBorder,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <View style={[styles.dot, { backgroundColor: dotColor }]} />
              <Text
                style={[
                  styles.label,
                  { color: palette.text, fontFamily: FONTS.serif },
                ]}
              >
                {c.text}
              </Text>
              {hasFutureChange ? (
                <View style={[styles.changeTag, { backgroundColor: palette.goldSoft }]}>
                  <Ionicons name="calendar-outline" size={10} color={palette.gold} />
                  <Text style={[styles.changeText, { color: palette.gold }]}>
                    с {formatRuDate(c.changes_on[0])}
                  </Text>
                </View>
              ) : null}
              <Ionicons name="book-outline" size={13} color={palette.accent} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 12,
    gap: 6,
  },
  heading: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  list: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
  },
  changeTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.xs,
  },
  changeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
});
