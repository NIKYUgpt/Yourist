import React, { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../theme/ThemeContext';
import { RADII } from '../theme/tokens';
import type { MediaAttachment } from '../types/api';
import { formatDuration } from '../utils/date';

interface VoiceRecorderBarProps {
  useMock: boolean;
  onFinish: (audio: MediaAttachment) => void;
  onCancel: () => void;
  onError: (msg: string) => void;
}

const MAX_SECONDS = 300; // Ограничение бэкенда: до 5 минут

export function VoiceRecorderBar({
  useMock,
  onFinish,
  onCancel,
  onError,
}: VoiceRecorderBarProps) {
  const { palette } = useTheme();
  const finishing = React.useRef(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [seconds, setSeconds] = useState(0);
  const [ready, setReady] = useState(false);
  const [pulseTick, setPulseTick] = useState(0);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        if (!useMock && Platform.OS !== 'web') {
          const perm = await requestRecordingPermissionsAsync();
          if (!perm.granted) {
            onError('Нет доступа к микрофону. Разрешите запись в настройках устройства.');
            onCancel();
            return;
          }
          await setAudioModeAsync({
            allowsRecording: true,
            playsInSilentMode: true,
          });
          await recorder.prepareToRecordAsync();
          recorder.record();
        }
        if (Platform.OS !== 'web') {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        }
        if (mounted) setReady(true);
      } catch (err) {
        if (mounted) {
          onError(
            err instanceof Error
              ? `Не удалось запустить запись: ${err.message}`
              : 'Не удалось запустить запись',
          );
          onCancel();
        }
      }
    })();

    return () => {
      mounted = false;
      if (!useMock && Platform.OS !== 'web' && recorder.isRecording) {
        void recorder.stop().catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready) return;
    const secId = setInterval(() => {
      setSeconds((prev) => {
        if (prev + 1 >= MAX_SECONDS) {
          void handleSend();
          return prev;
        }
        return prev + 1;
      });
    }, 1000);
    const waveId = setInterval(() => {
      setPulseTick((t) => t + 1);
    }, 220);

    return () => {
      clearInterval(secId);
      clearInterval(waveId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const handleCancel = async () => {
    if (!useMock && Platform.OS !== 'web' && recorder.isRecording) {
      await recorder.stop().catch(() => {});
    }
    onCancel();
  };

  const handleSend = async () => {
    if (finishing.current) return;
    finishing.current = true;
    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }

    if (Platform.OS === 'web' && !useMock) {
      onError('Запись голоса доступна в приложении на телефоне.');
      onCancel();
      return;
    }
    if (useMock) {
      onFinish({
        uri: 'mock://voice-question.m4a',
        name: `voice-${Date.now()}.m4a`,
        mimeType: 'audio/m4a',
        durationSec: Math.max(1, seconds),
      });
      return;
    }

    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) {
        onError('Аудиофайл не сохранился. Попробуйте ещё раз.');
        onCancel();
        return;
      }
      onFinish({
        uri,
        name: `voice-${Date.now()}.m4a`,
        mimeType: 'audio/m4a',
        durationSec: Math.max(1, seconds),
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Ошибка остановки записи');
      onCancel();
    }
  };

  const barHeights = [8, 16, 22, 12, 24, 18, 10, 20, 14, 22, 11];

  return (
    <View
      style={[
        styles.bar,
        { backgroundColor: palette.surface, borderColor: palette.danger },
      ]}
    >
      <Pressable onPress={handleCancel} style={styles.cancelBtn} hitSlop={8}>
        <Ionicons name="trash-outline" size={20} color={palette.textMuted} />
      </Pressable>

      <View style={styles.center}>
        <View style={styles.dotAndTime}>
          <View style={[styles.recDot, { backgroundColor: palette.danger }]} />
          <Text style={[styles.timer, { color: palette.text }]}>
            {formatDuration(seconds)}
          </Text>
        </View>

        <View style={styles.waveRow}>
          {barHeights.map((base, idx) => {
            const mod = ((pulseTick + idx * 3) % 5) * 3;
            const h = Math.max(6, Math.min(26, base - 4 + mod));
            return (
              <View
                key={idx}
                style={[
                  styles.waveBar,
                  { height: h, backgroundColor: palette.accent },
                ]}
              />
            );
          })}
        </View>
      </View>

      <Pressable
        onPress={handleSend}
        style={[styles.sendBtn, { backgroundColor: palette.accent }]}
      >
        <Ionicons name="arrow-up" size={20} color={palette.accentText} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
  },
  cancelBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dotAndTime: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  recDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  timer: {
    fontSize: 15,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  waveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
    height: 28,
  },
  waveBar: {
    width: 3,
    borderRadius: 2,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
