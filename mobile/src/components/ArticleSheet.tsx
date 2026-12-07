import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { FONTS, RADII } from '../theme/tokens';
import type { ArticleOut, CitationOut, PeriodOut } from '../types/api';
import { formatRuDate } from '../utils/date';

interface ArticleSheetProps {
  visible: boolean;
  loading: boolean;
  citation: CitationOut | null;
  article: ArticleOut | null;
  history: PeriodOut[];
  onClose: () => void;
}

export function ArticleSheet({
  visible,
  loading,
  citation,
  article,
  history,
  onClose,
}: ArticleSheetProps) {
  const { palette } = useTheme();
  const [tab, setTab] = useState<'text' | 'history'>('text');

  const isHighlightedFragment = (ref: string[][]): boolean => {
    if (!citation?.part) return false;
    return ref.some(
      ([kind, num]) =>
        (kind === 'часть' && num === citation.part) ||
        (citation.point && kind === 'пункт' && num === citation.point),
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.overlay }]}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: palette.codexBg, borderColor: palette.codexBorder },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: palette.borderStrong }]} />

          <View style={styles.header}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[styles.kicker, { color: palette.accent }]}>
                ОФИЦИАЛЬНЫЙ КОРПУС · PRAVO.GOV.RU
              </Text>
              <Text
                style={[
                  styles.title,
                  { color: palette.text, fontFamily: FONTS.serif },
                ]}
              >
                {article?.title || citation?.text || 'Статья кодекса'}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color={palette.textMuted} />
            </Pressable>
          </View>

          {/* Переключатель Текст / История редакций */}
          <View
            style={[
              styles.tabs,
              { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
            ]}
          >
            <Pressable
              onPress={() => setTab('text')}
              style={[
                styles.tabBtn,
                tab === 'text' && { backgroundColor: palette.surface },
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  {
                    color: tab === 'text' ? palette.text : palette.textMuted,
                    fontWeight: tab === 'text' ? '700' : '500',
                  },
                ]}
              >
                Текст нормы
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setTab('history')}
              style={[
                styles.tabBtn,
                tab === 'history' && { backgroundColor: palette.surface },
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  {
                    color: tab === 'history' ? palette.text : palette.textMuted,
                    fontWeight: tab === 'history' ? '700' : '500',
                  },
                ]}
              >
                История редакций ({history.length})
              </Text>
            </Pressable>
          </View>

          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={palette.accent} />
              <Text style={[styles.loadingText, { color: palette.textMuted }]}>
                Загружаем редакцию статьи…
              </Text>
            </View>
          ) : tab === 'text' && article ? (
            <ScrollView style={styles.scroll} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
              {article.path.length > 0 ? (
                <Text style={[styles.breadcrumb, { color: palette.textMuted }]}>
                  {article.path.join('  ›  ')}
                </Text>
              ) : null}

              <Text
                style={[
                  styles.heading,
                  { color: palette.text, fontFamily: FONTS.serif },
                ]}
              >
                {article.heading}
              </Text>

              <View style={styles.metaRow}>
                <View style={[styles.metaChip, { backgroundColor: palette.successSoft }]}>
                  <Ionicons name="calendar-outline" size={12} color={palette.success} />
                  <Text style={[styles.metaChipText, { color: palette.success }]}>
                    Действует с {formatRuDate(article.text_valid_from)}
                    {article.text_valid_to ? ` по ${formatRuDate(article.text_valid_to)}` : ''}
                  </Text>
                </View>

                {citation?.changes_on && citation.changes_on.length > 0 ? (
                  <View style={[styles.metaChip, { backgroundColor: palette.goldSoft }]}>
                    <Ionicons name="time-outline" size={12} color={palette.gold} />
                    <Text style={[styles.metaChipText, { color: palette.gold }]}>
                      Изменится {formatRuDate(citation.changes_on[0])}
                    </Text>
                  </View>
                ) : null}
              </View>

              {article.fragments.length > 0 ? (
                <View style={{ gap: 10 }}>
                  {article.fragments.map((frag, idx) => {
                    const highlighted = isHighlightedFragment(frag.ref);
                    const refLabel = frag.ref.map(([k, v]) => `${k} ${v}`).join(', ');
                    return (
                      <View
                        key={idx}
                        style={[
                          styles.fragmentCard,
                          {
                            backgroundColor: highlighted ? palette.goldSoft : palette.surface,
                            borderColor: highlighted ? palette.gold : palette.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.fragRef,
                            { color: highlighted ? palette.gold : palette.accent },
                          ]}
                        >
                          {refLabel.toUpperCase()}
                        </Text>
                        <Text
                          style={[
                            styles.lawText,
                            { color: palette.text, fontFamily: FONTS.serif },
                          ]}
                        >
                          {frag.text}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ) : (
                <View
                  style={[
                    styles.fragmentCard,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <Text
                    style={[
                      styles.lawText,
                      { color: palette.text, fontFamily: FONTS.serif },
                    ]}
                  >
                    {article.text}
                  </Text>
                </View>
              )}

              {article.notes.length > 0 ? (
                <View style={[styles.notesBox, { backgroundColor: palette.surfaceAlt }]}>
                  <Text style={[styles.notesTitle, { color: palette.textMuted }]}>
                    ПРИМЕЧАНИЯ РЕДАКЦИИ
                  </Text>
                  {article.notes.map((n, i) => (
                    <Text key={i} style={[styles.noteText, { color: palette.textSecondary }]}>
                      • {n}
                    </Text>
                  ))}
                </View>
              ) : null}
            </ScrollView>
          ) : (
            <ScrollView style={styles.scroll} contentContainerStyle={{ gap: 10, paddingBottom: 24 }}>
              {history.length === 0 ? (
                <Text style={[styles.emptyHistory, { color: palette.textMuted }]}>
                  Для этой статьи история периодов пока не загружена.
                </Text>
              ) : (
                history.map((p, idx) => (
                  <View
                    key={idx}
                    style={[
                      styles.periodCard,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                  >
                    <View style={styles.periodTop}>
                      <Text style={[styles.periodDates, { color: palette.text }]}>
                        с {formatRuDate(p.valid_from)}
                        {p.valid_to ? ` по ${formatRuDate(p.valid_to)}` : ' — по настоящее время'}
                      </Text>
                      {idx === 0 ? (
                        <Text
                          style={[
                            styles.currentTag,
                            { color: palette.success, backgroundColor: palette.successSoft },
                          ]}
                        >
                          Актуальна
                        </Text>
                      ) : null}
                    </View>
                    <Text style={[styles.periodSub, { color: palette.textSecondary }]}>
                      {p.is_repealed
                        ? 'Утратила силу'
                        : p.heading || 'Текст статьи в редакции периода'}
                    </Text>
                  </View>
                ))
              )}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    height: '84%',
    borderTopLeftRadius: RADII.lg,
    borderTopRightRadius: RADII.lg,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 12,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  kicker: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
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
  tabText: {
    fontSize: 13,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13.5,
  },
  scroll: {
    flex: 1,
  },
  breadcrumb: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  heading: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 24,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADII.pill,
  },
  metaChipText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  fragmentCard: {
    padding: 14,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: 6,
  },
  fragRef: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  lawText: {
    fontSize: 15,
    lineHeight: 24,
  },
  notesBox: {
    padding: 12,
    borderRadius: RADII.sm,
    gap: 4,
  },
  notesTitle: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  noteText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  emptyHistory: {
    textAlign: 'center',
    marginTop: 28,
    fontSize: 14,
  },
  periodCard: {
    padding: 13,
    borderRadius: RADII.sm,
    borderWidth: 1,
    gap: 4,
  },
  periodTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  periodDates: {
    fontSize: 14,
    fontWeight: '700',
  },
  currentTag: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    overflow: 'hidden',
  },
  periodSub: {
    fontSize: 12.5,
  },
});
