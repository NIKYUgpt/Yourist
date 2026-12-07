import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { RADII } from '../theme/tokens';
import type { QuestionSource } from '../types/api';

const STEPS_BY_SOURCE: Record<QuestionSource, string[]> = {
  text: [
    'Скрываем персональные данные (152-ФЗ)',
    'Ищем актуальные статьи ТК РФ на дату',
    'Формируем ответ со ссылками на нормы',
    'Программная сверка ссылок и проверка ИИ',
  ],
  voice: [
    'Распознаём речь в защищённом контуре deid',
    'Обезличиваем персональные данные (152-ФЗ)',
    'Ищем статьи ТК РФ и формируем ответ',
    'Сверяем ссылки и выводы второй моделью',
  ],
  photo: [
    'Считываем текст документа (OCR в контуре deid)',
    'Скрываем ФИО, реквизиты и организации',
    'Сопоставляем документ с нормами ТК РФ',
    'Проверяем ссылки и замечания второй моделью',
  ],
};

interface PipelineProgressProps {
  source: QuestionSource;
}

export function PipelineProgress({ source }: PipelineProgressProps) {
  const { palette } = useTheme();
  const steps = STEPS_BY_SOURCE[source];
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
    const id = setInterval(() => {
      setActiveIndex((prev) => (prev < steps.length - 1 ? prev + 1 : prev));
    }, 2200);
    return () => clearInterval(id);
  }, [steps.length, source]);

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: palette.surface, borderColor: palette.border },
      ]}
    >
      <View style={styles.header}>
        <ActivityIndicator size="small" color={palette.accent} />
        <Text style={[styles.title, { color: palette.text }]}>
          Yourist анализирует ситуацию…
        </Text>
      </View>

      <View style={styles.list}>
        {steps.map((label, idx) => {
          const done = idx < activeIndex;
          const active = idx === activeIndex;
          return (
            <View key={label} style={styles.stepRow}>
              <Ionicons
                name={
                  done
                    ? 'checkmark-circle'
                    : active
                      ? 'radio-button-on'
                      : 'ellipse-outline'
                }
                size={15}
                color={
                  done
                    ? palette.success
                    : active
                      ? palette.accent
                      : palette.borderStrong
                }
              />
              <Text
                style={[
                  styles.stepText,
                  {
                    color: done
                      ? palette.textSecondary
                      : active
                        ? palette.text
                        : palette.textMuted,
                    fontWeight: active ? '600' : '400',
                  },
                ]}
              >
                {label}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: 14,
    marginVertical: 8,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
  },
  list: {
    gap: 7,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepText: {
    fontSize: 12.5,
    lineHeight: 17,
    flex: 1,
  },
});
