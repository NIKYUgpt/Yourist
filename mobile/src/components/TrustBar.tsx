import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { RADII } from '../theme/tokens';
import type { AnswerOut } from '../types/api';

interface TrustBarProps {
  answer: AnswerOut;
}

export function TrustBar({ answer }: TrustBarProps) {
  const { palette } = useTheme();
  const [expanded, setExpanded] = useState(false);

  const okCitations = answer.citations.filter((c) => c.status === 'ok').length;
  const totalCitations = answer.citations.length;

  const citationBadge = (() => {
    if (answer.verdict === 'passed') {
      return {
        bg: palette.successSoft,
        fg: palette.success,
        icon: 'checkmark-circle' as const,
        label:
          totalCitations > 0
            ? `Нормы: ${okCitations}/${totalCitations} в ТК РФ`
            : 'Ссылки проверены',
      };
    }
    if (answer.verdict === 'warnings') {
      return {
        bg: palette.warningSoft,
        fg: palette.warning,
        icon: 'warning' as const,
        label: `Нормы: ${okCitations}/${totalCitations} · есть нюансы`,
      };
    }
    return {
      bg: palette.dangerSoft,
      fg: palette.danger,
      icon: 'alert-circle' as const,
      label:
        answer.verdict === 'no_sources' ? 'Нормы не найдены' : 'Ошибка проверки ссылок',
    };
  })();

  const verifyBadge = (() => {
    const v = answer.verification;
    if (!v) return null;
    if (v.verdict === 'supported') {
      return {
        bg: palette.successSoft,
        fg: palette.success,
        icon: 'sparkles' as const,
        label: 'Сверка ИИ: подтверждено',
      };
    }
    if (v.verdict === 'partially') {
      return {
        bg: palette.warningSoft,
        fg: palette.warning,
        icon: 'help-circle' as const,
        label: 'Сверка ИИ: частично',
      };
    }
    if (v.verdict === 'unsupported') {
      return {
        bg: palette.dangerSoft,
        fg: palette.danger,
        icon: 'close-circle' as const,
        label: 'Сверка ИИ: не подтверждено',
      };
    }
    return {
      bg: palette.surfaceAlt,
      fg: palette.textMuted,
      icon: 'ellipse-outline' as const,
      label: 'Сверка ИИ: не определено',
    };
  })();

  const hasDetails =
    answer.issues.length > 0 ||
    (answer.verification?.issues?.length ?? 0) > 0 ||
    Boolean(answer.verification?.missing) ||
    Boolean(answer.model);

  return (
    <View style={[styles.wrap, { borderTopColor: palette.border }]}>
      <Pressable
        onPress={() => hasDetails && setExpanded((prev) => !prev)}
        style={styles.row}
      >
        <View style={styles.chips}>
          <View style={[styles.chip, { backgroundColor: citationBadge.bg }]}>
            <Ionicons name={citationBadge.icon} size={13} color={citationBadge.fg} />
            <Text style={[styles.chipText, { color: citationBadge.fg }]}>
              {citationBadge.label}
            </Text>
          </View>

          {verifyBadge ? (
            <View style={[styles.chip, { backgroundColor: verifyBadge.bg }]}>
              <Ionicons name={verifyBadge.icon} size={13} color={verifyBadge.fg} />
              <Text style={[styles.chipText, { color: verifyBadge.fg }]}>
                {verifyBadge.label}
              </Text>
            </View>
          ) : null}
        </View>

        {hasDetails ? (
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={palette.textMuted}
          />
        ) : null}
      </Pressable>

      {expanded ? (
        <View
          style={[
            styles.details,
            { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
          ]}
        >
          {answer.issues.map((issue, idx) => (
            <View key={`i-${idx}`} style={styles.detailRow}>
              <Ionicons
                name={issue.severity === 'error' ? 'alert-circle' : 'warning-outline'}
                size={14}
                color={issue.severity === 'error' ? palette.danger : palette.warning}
              />
              <Text style={[styles.detailText, { color: palette.textSecondary }]}>
                {issue.message}
              </Text>
            </View>
          ))}

          {answer.verification?.issues?.map((issue, idx) => (
            <View key={`v-${idx}`} style={styles.detailRow}>
              <Ionicons name="shield-half-outline" size={14} color={palette.warning} />
              <Text style={[styles.detailText, { color: palette.textSecondary }]}>
                {issue.message || issue.problem || issue.claim}
              </Text>
            </View>
          ))}

          {answer.verification?.missing ? (
            <View style={styles.detailRow}>
              <Ionicons name="information-circle-outline" size={14} color={palette.accent} />
              <Text style={[styles.detailText, { color: palette.textSecondary }]}>
                Важно учесть: {answer.verification.missing}
              </Text>
            </View>
          ) : null}

          <Text style={[styles.meta, { color: palette.textMuted }]}>
            Модель: {answer.model || '—'}
            {answer.latency_ms ? ` · ${(answer.latency_ms / 1000).toFixed(1)} с` : ''}
            {answer.verification?.model ? ` · Проверка: ${answer.verification.model}` : ''}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  chipText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  details: {
    marginTop: 10,
    padding: 10,
    borderRadius: RADII.sm,
    borderWidth: 1,
    gap: 6,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  detailText: {
    fontSize: 12.5,
    lineHeight: 18,
    flex: 1,
  },
  meta: {
    fontSize: 11,
    marginTop: 2,
  },
});
