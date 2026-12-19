import React, { useEffect, useMemo, useState } from 'react';
import {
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
import type {
  IdentityMention,
  IdentityRequiredDetail,
  PendingQuestionPayload,
  PersonBinding,
  PersonResolution,
} from '../types/api';
import { buildHighlightSegments, sliceCodePoints } from '../utils/unicode';

interface IdentityModalProps {
  visible: boolean;
  detail: IdentityRequiredDetail | null;
  pendingPayload: PendingQuestionPayload | null;
  submitting: boolean;
  errorText?: string | null;
  onConfirm: (resolution: PersonResolution) => void;
  onCancel: () => void;
}

interface FlatMention {
  key: string;
  groupIndex: number;
  mentionIndex: number;
  mention: IdentityMention;
  label: string;
  candidates: Array<{ id: string; title: string }>;
}

const REASON_LABELS: Record<string, string> = {
  repeated_name: 'Повтор имени',
  name_variant: 'Полное и короткое имя',
  explicit_alias: 'Упомянутый псевдоним',
};

const questionIds = new WeakMap<PendingQuestionPayload, string>();
let serial = 0;

function questionId(payload: PendingQuestionPayload | null) {
  if (!payload) return 'empty';
  if (!questionIds.has(payload)) {
    questionIds.set(payload, Date.now().toString(36) + '_' + (++serial).toString(36));
  }
  return questionIds.get(payload)!;
}

export function IdentityModal({
  visible,
  detail,
  pendingPayload,
  submitting,
  errorText,
  onConfirm,
  onCancel,
}: IdentityModalProps) {
  const { palette } = useTheme();
  const [assignments, setAssignments] = useState<Record<string, string>>({});

  const prefix = questionId(pendingPayload);
  const person = (group: number, index: number) => 'person_' + prefix + '_' + group + '_' + index;
  const isTextSource = pendingPayload?.kind === 'text';
  const sourceText = isTextSource ? pendingPayload.text : '';

  const flatMentions = useMemo<FlatMention[]>(() => {
    if (!detail) return [];
    const list: FlatMention[] = [];
    let counter = 0;

    detail.groups.forEach((group, gIdx) => {
      const existingCandidates = (group.candidates || []).map((c, idx) => ({
        id: c,
        title: c + ' (уже в диалоге #' + (idx + 1) + ')',
      }));

      group.mentions.forEach((m, mIdx) => {
        const extracted =
          m.text || (isTextSource ? sliceCodePoints(sourceText, m.start, m.end) : m.placeholder);
        list.push({
          key: `${gIdx}:${m.start}:${m.end}`,
          groupIndex: gIdx,
          mentionIndex: counter++,
          mention: m,
          label: extracted || m.placeholder,
          candidates: [
            ...existingCandidates,
            ...Array.from({ length: Math.max(3, group.mentions.length) }, (_, index) => ({
              id: person(gIdx, index),
              title: 'Участник ' + ('АБВ'[index] || String(index + 1)),
            })),
          ],
        });
        void mIdx;
      });
    });

    return list;
  }, [detail, isTextSource, sourceText, prefix]);

  // Инициализация дефолтных назначений при каждом новом 409 (по умолчанию — разные участники, безопасно)
  useEffect(() => {
    if (!detail) {
      setAssignments({});
      return;
    }
    const init: Record<string, string> = {};
    detail.groups.forEach((group, gIdx) => {
      group.mentions.forEach((m, mIdx) => {
        const key = `${gIdx}:${m.start}:${m.end}`;
        init[key] = person(gIdx, mIdx);
      });
    });
    setAssignments(init);
  }, [detail, prefix]);

  const segments = useMemo(() => {
    if (!isTextSource || !sourceText || flatMentions.length === 0) return [];
    return buildHighlightSegments(
      sourceText,
      flatMentions.map((fm) => ({
        start: fm.mention.start,
        end: fm.mention.end,
        mentionIndex: fm.mentionIndex,
      })),
    );
  }, [flatMentions, isTextSource, sourceText]);

  const setGroupSame = (groupIndex: number) => {
    if (!detail) return;
    const group = detail.groups[groupIndex];
    const target = group.candidates?.[0] || person(groupIndex, 0);
    setAssignments((prev) => {
      const next = { ...prev };
      group.mentions.forEach((m) => {
        next[`${groupIndex}:${m.start}:${m.end}`] = target;
      });
      return next;
    });
  };

  const setGroupDifferent = (groupIndex: number) => {
    if (!detail) return;
    const group = detail.groups[groupIndex];
    setAssignments((prev) => {
      const next = { ...prev };
      group.mentions.forEach((m, mIdx) => {
        next[`${groupIndex}:${m.start}:${m.end}`] = person(groupIndex, mIdx);
      });
      return next;
    });
  };

  const handleSubmit = () => {
    if (!detail) return;
    const bindings: PersonBinding[] = flatMentions.map((fm) => ({
      start: fm.mention.start,
      end: fm.mention.end,
      participant: assignments[fm.key] || person(fm.groupIndex, 0),
    }));

    onConfirm({
      text_sha256: detail.text_sha256,
      bindings,
    });
  };

  if (!detail) return null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <View style={[styles.backdrop, { backgroundColor: palette.overlay }]}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: palette.borderStrong }]} />

          <View style={styles.headerRow}>
            <View style={[styles.iconWrap, { backgroundColor: palette.goldSoft }]}>
              <Ionicons name="people-outline" size={20} color={palette.gold} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: palette.text, fontFamily: FONTS.serif }]}>
                Уточните участников
              </Text>
              <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
                Чтобы ИИ не перепутал роли в ситуации
              </Text>
            </View>
            <Pressable onPress={onCancel} hitSlop={10}>
              <Ionicons name="close" size={22} color={palette.textMuted} />
            </Pressable>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={{ gap: 14, paddingBottom: 12 }}>
            <Text style={[styles.message, { color: palette.textSecondary }]}>
              {detail.message}
            </Text>

            {errorText ? (
              <View style={[styles.errorBox, { backgroundColor: palette.dangerSoft }]}>
                <Ionicons name="alert-circle" size={16} color={palette.danger} />
                <Text style={[styles.errorText, { color: palette.danger }]}>{errorText}</Text>
              </View>
            ) : null}

            {/* Подсвеченный контекст */}
            <View
              style={[
                styles.previewBox,
                { backgroundColor: palette.codexBg, borderColor: palette.codexBorder },
              ]}
            >
              <Text style={[styles.sectionLabel, { color: palette.textMuted }]}>
                {isTextSource ? 'ФРАГМЕНТ ВАШЕГО ВОПРОСА' : 'ОБЕЗЛИЧЕННЫЙ ФРАГМЕНТ (МЕДИА)'}
              </Text>
              {isTextSource && segments.length > 0 ? (
                <Text style={[styles.previewText, { color: palette.text }]}>
                  {segments.map((seg, idx) => {
                    if (seg.mentionIndex === null) {
                      return <Text key={idx}>{seg.text}</Text>;
                    }
                    const color =
                      palette.mentionColors[seg.mentionIndex % palette.mentionColors.length];
                    return (
                      <Text
                        key={idx}
                        style={{
                          backgroundColor: color.bg,
                          color: color.text,
                          fontWeight: '700',
                        }}
                      >
                        {' '}
                        {seg.text}{' '}
                      </Text>
                    );
                  })}
                </Text>
              ) : (
                <Text style={[styles.previewText, { color: palette.text }]}>
                  {detail.masked_text}
                </Text>
              )}
            </View>

            {/* Группы совпадений */}
            {detail.groups.map((group, gIdx) => {
              const groupMentions = flatMentions.filter((fm) => fm.groupIndex === gIdx);
              const assignedValues = new Set(groupMentions.map((fm) => assignments[fm.key]));
              const allSame = assignedValues.size === 1;

              return (
                <View
                  key={gIdx}
                  style={[
                    styles.groupCard,
                    { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                  ]}
                >
                  <View style={styles.groupHeader}>
                    <Text style={[styles.groupTitle, { color: palette.text }]}>
                      Совпадение #{gIdx + 1}
                    </Text>
                    {group.reason ? (
                      <Text style={[styles.reasonTag, { color: palette.gold, backgroundColor: palette.goldSoft }]}>
                        {REASON_LABELS[group.reason] || group.reason}
                      </Text>
                    ) : null}
                  </View>

                  {/* Быстрый выбор в 1 тап */}
                  <View style={styles.quickRow}>
                    <Pressable
                      onPress={() => setGroupSame(gIdx)}
                      style={[
                        styles.quickBtn,
                        {
                          backgroundColor: allSame ? palette.accent : palette.surface,
                          borderColor: allSame ? palette.accent : palette.borderStrong,
                        },
                      ]}
                    >
                      <Ionicons
                        name="link-outline"
                        size={15}
                        color={allSame ? palette.accentText : palette.text}
                      />
                      <Text
                        style={[
                          styles.quickBtnText,
                          { color: allSame ? palette.accentText : palette.text },
                        ]}
                      >
                        Один человек
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => setGroupDifferent(gIdx)}
                      style={[
                        styles.quickBtn,
                        {
                          backgroundColor: !allSame ? palette.accent : palette.surface,
                          borderColor: !allSame ? palette.accent : palette.borderStrong,
                        },
                      ]}
                    >
                      <Ionicons
                        name="git-branch-outline"
                        size={15}
                        color={!allSame ? palette.accentText : palette.text}
                      />
                      <Text
                        style={[
                          styles.quickBtnText,
                          { color: !allSame ? palette.accentText : palette.text },
                        ]}
                      >
                        Разные люди
                      </Text>
                    </Pressable>
                  </View>

                  {/* Точная привязка каждого упоминания */}
                  <View style={styles.mentionsList}>
                    {groupMentions.map((fm) => {
                      const color =
                        palette.mentionColors[fm.mentionIndex % palette.mentionColors.length];
                      const selected = assignments[fm.key];

                      return (
                        <View
                          key={fm.key}
                          style={[
                            styles.mentionRow,
                            { backgroundColor: palette.surface, borderColor: palette.border },
                          ]}
                        >
                          <View
                            style={[
                              styles.mentionBadge,
                              { backgroundColor: color.bg, borderColor: color.border },
                            ]}
                          >
                            <Text style={[styles.mentionBadgeText, { color: color.text }]}>
                              «{fm.label}»
                            </Text>
                          </View>

                          <View style={styles.candidateChips}>
                            {fm.candidates.map((cand) => {
                              const active = selected === cand.id;
                              return (
                                <Pressable
                                  key={cand.id}
                                  onPress={() =>
                                    setAssignments((prev) => ({ ...prev, [fm.key]: cand.id }))
                                  }
                                  style={[
                                    styles.candChip,
                                    {
                                      backgroundColor: active
                                        ? palette.accentSoft
                                        : palette.surfaceAlt,
                                      borderColor: active ? palette.accent : palette.border,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.candText,
                                      {
                                        color: active ? palette.accent : palette.textSecondary,
                                        fontWeight: active ? '700' : '500',
                                      },
                                    ]}
                                  >
                                    {cand.title}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </ScrollView>

          <View style={styles.footer}>
            <Pressable
              onPress={onCancel}
              disabled={submitting}
              style={[
                styles.cancelBtn,
                { borderColor: palette.borderStrong, backgroundColor: palette.surfaceAlt },
              ]}
            >
              <Text style={[styles.cancelText, { color: palette.textSecondary }]}>Отмена</Text>
            </Pressable>

            <Pressable
              onPress={handleSubmit}
              disabled={submitting}
              style={[
                styles.confirmBtn,
                {
                  backgroundColor: palette.accent,
                  opacity: submitting ? 0.65 : 1,
                },
              ]}
            >
              <Ionicons name="checkmark-done-outline" size={18} color={palette.accentText} />
              <Text style={[styles.confirmText, { color: palette.accentText }]}>
                {submitting ? 'Отправляем…' : 'Подтвердить и спросить'}
              </Text>
            </Pressable>
          </View>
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
    maxHeight: '88%',
    borderTopLeftRadius: RADII.lg,
    borderTopRightRadius: RADII.lg,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 12,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12.5,
  },
  scroll: {
    flexGrow: 0,
  },
  message: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: RADII.sm,
  },
  errorText: {
    fontSize: 12.5,
    flex: 1,
    fontWeight: '600',
  },
  previewBox: {
    padding: 12,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: 6,
  },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  previewText: {
    fontSize: 14,
    lineHeight: 22,
  },
  groupCard: {
    padding: 12,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: 10,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  groupTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  reasonTag: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.xs,
    overflow: 'hidden',
  },
  quickRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  quickBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  mentionsList: {
    gap: 8,
  },
  mentionRow: {
    padding: 10,
    borderRadius: RADII.sm,
    borderWidth: 1,
    gap: 8,
  },
  mentionBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.xs,
    borderWidth: 1,
  },
  mentionBadgeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  candidateChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  candChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  candText: {
    fontSize: 12,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 4,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '600',
  },
  confirmBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: RADII.sm,
  },
  confirmText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
