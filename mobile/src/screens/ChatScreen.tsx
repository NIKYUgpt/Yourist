import React, { ComponentRef, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Image,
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
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { ApiError } from '../api/client';
import { ArticleSheet } from '../components/ArticleSheet';
import { CitationChips } from '../components/CitationChips';
import { DatePickerModal } from '../components/DatePickerModal';
import { IdentityModal } from '../components/IdentityModal';
import { PipelineProgress } from '../components/PipelineProgress';
import { PrivacyPill } from '../components/PrivacyPill';
import { TrustBar } from '../components/TrustBar';
import { VoiceRecorderBar } from '../components/VoiceRecorderBar';
import { useApp } from '../state/AppContext';
import { useTheme } from '../theme/ThemeContext';
import { FONTS, RADII } from '../theme/tokens';
import type {
  ArticleOut,
  CitationOut,
  DialogOut,
  IdentityRequiredDetail,
  MediaAttachment,
  PendingQuestionPayload,
  PeriodOut,
  PersonResolution,
  QuestionSource,
} from '../types/api';
import { formatRuDate, formatTimeHm, getSessionTtlStatus } from '../utils/date';

interface ChatScreenProps {
  dialog: DialogOut;
  onBack: () => void;
  onSwitchDialog: (dialog: DialogOut) => void;
}

const SCENARIO_CARDS = [
  {
    icon: 'document-text-outline' as const,
    title: 'Проверить приказ по фото',
    subtitle: 'Скан увольнения или договора (OCR + ТК РФ)',
    action: 'photo' as const,
  },
  {
    icon: 'people-outline' as const,
    title: 'Демо уточнения участников (409)',
    subtitle: 'Два однофамильца в одном вопросе',
    action: 'text' as const,
    prompt:
      'Иванов подал заявление на отпуск, но начальник Иванов отказался его подписывать и пригрозил увольнением за прогул. Законно ли это?',
  },
  {
    icon: 'medkit-outline' as const,
    title: 'Увольнение на больничном',
    subtitle: 'Защита по ч. 6 ст. 81 ТК РФ и сроки расчёта',
    action: 'text' as const,
    prompt:
      'Меня хотят уволить за прогул, пока я нахожусь на официальном больничном. Законно ли это и когда положен расчёт?',
  },
  {
    icon: 'cash-outline' as const,
    title: 'Штраф за опоздание',
    subtitle: 'Проверка удержаний по ст. 192–193 ТК РФ',
    action: 'text' as const,
    prompt:
      'Работодатель хочет удержать 5000 рублей из зарплаты за опоздание на 15 минут. Имеет ли он на это право?',
  },
];

export function ChatScreen({ dialog, onBack, onSwitchDialog }: ChatScreenProps) {
  const { palette } = useTheme();
  const {
    settings,
    messagesByDialog,
    loadDialogMessages,
    createDialog,
    askQuestion,
    fetchArticle,
  } = useApp();

  const messages = messagesByDialog[dialog.id] || [];
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const [input, setInput] = useState('');
  const [stagedPhoto, setStagedPhoto] = useState<MediaAttachment | null>(null);
  const [recording, setRecording] = useState(false);
  const [sendingSource, setSendingSource] = useState<QuestionSource | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(
    () => getSessionTtlStatus(dialog.expires_at).expired,
  );

  // Состояние 409 person_identity_required
  const [pendingPayload, setPendingPayload] = useState<PendingQuestionPayload | null>(null);
  const [identityDetail, setIdentityDetail] = useState<IdentityRequiredDetail | null>(null);
  const [identityError, setIdentityError] = useState<string | null>(null);

  // Состояние просмотра статьи из Corpus
  const [articleOpen, setArticleOpen] = useState(false);
  const [articleLoading, setArticleLoading] = useState(false);
  const [activeCitation, setActiveCitation] = useState<CitationOut | null>(null);
  const [activeArticle, setActiveArticle] = useState<ArticleOut | null>(null);
  const [activeHistory, setActiveHistory] = useState<PeriodOut[]>([]);

  // Машина времени (выбор даты создаёт новый диалог на выбранную дату)
  const [dateModalOpen, setDateModalOpen] = useState(false);

  useEffect(() => {
    setSessionExpired(getSessionTtlStatus(dialog.expires_at).expired);
    setBannerError(null);
    let active = true;
    void loadDialogMessages(dialog.id).catch(() => {
      if (active) setBannerError('Не удалось загрузить историю. Проверьте сеть и откройте диалог снова.');
    });
    return () => { active = false; };
  }, [dialog.expires_at, dialog.id, loadDialogMessages]);

  useEffect(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, [messages.length, sendingSource]);

  const executeAsk = async (
    payload: PendingQuestionPayload,
    resolution?: PersonResolution,
  ) => {
    setBannerError(null);
    setIdentityError(null);
    setSendingSource(payload.kind);

    try {
      await askQuestion(payload, resolution);
      setPendingPayload(null);
      setIdentityDetail(null);
      setInput('');
      setStagedPhoto(null);
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.isIdentityRequired()) {
          setPendingPayload(payload);
          setIdentityDetail(err.detail);
          return;
        }
        if (err.isInvalidResolution()) {
          setPendingPayload(payload);
          if (err.detail.fresh_identity) {
            setIdentityDetail(err.detail.fresh_identity);
            setIdentityError(
              'Распознавание обновилось — проверьте уточнённые упоминания и подтвердите снова.',
            );
          } else {
            setIdentityError(err.message);
          }
          return;
        }
        if (err.isSessionExpired()) {
          setSessionExpired(true);
          setPendingPayload(null);
          setIdentityDetail(null);
          setBannerError(
            'Сеанс защиты персональных данных завершился. Создайте новый диалог, чтобы продолжить.',
          );
          return;
        }
        setBannerError(err.message);
      } else {
        setBannerError(err instanceof Error ? err.message : 'Не удалось получить ответ');
      }
    } finally {
      setSendingSource(null);
    }
  };

  const handleSendTextOrPhoto = () => {
    if (sendingSource || sessionExpired) return;
    const trimmed = input.trim();

    if (stagedPhoto) {
      void executeAsk({
        kind: 'photo',
        text: trimmed,
        dialog_id: dialog.id,
        date: dialog.on_date,
        file: stagedPhoto,
      });
      return;
    }

    if (trimmed.length < 3) {
      setBannerError('Введите вопрос длиной не менее 3 символов.');
      return;
    }

    void executeAsk({
      kind: 'text',
      text: trimmed,
      dialog_id: dialog.id,
      date: dialog.on_date,
    });
  };

  const handlePickPhoto = async (fromCamera: boolean) => {
    try {
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setBannerError('Нет доступа к камере. Разрешите доступ в настройках телефона.');
          return;
        }
        const res = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          quality: 0.85,
        });
        if (!res.canceled && res.assets[0]) {
          const asset = res.assets[0];
          setStagedPhoto({
            uri: asset.uri,
            name: asset.fileName || `document-${Date.now()}.jpg`,
            mimeType: asset.mimeType || 'image/jpeg',
          });
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setBannerError('Нет доступа к галерее.');
          return;
        }
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.85,
        });
        if (!res.canceled && res.assets[0]) {
          const asset = res.assets[0];
          setStagedPhoto({
            uri: asset.uri,
            name: asset.fileName || `document-${Date.now()}.jpg`,
            mimeType: asset.mimeType || 'image/jpeg',
          });
        }
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Не удалось выбрать фото');
    }
  };

  const openPhotoMenu = () => {
    if (settings.useMock) {
      if (Platform.OS === 'web') {
        void executeAsk({
          kind: 'photo',
          text: 'Проверьте приказ об увольнении на нарушения ТК РФ',
          dialog_id: dialog.id,
          date: dialog.on_date,
          file: {
            uri: 'mock://order-42k.jpg',
            name: 'prikaz-42k.jpg',
            mimeType: 'image/jpeg',
          },
        });
        return;
      }
      Alert.alert('Фото документа', 'Выберите источник изображения:', [
        { text: 'Снять на камеру', onPress: () => void handlePickPhoto(true) },
        { text: 'Выбрать из галереи', onPress: () => void handlePickPhoto(false) },
        {
          text: 'Демо-приказ № 42-к',
          onPress: () =>
            void executeAsk({
              kind: 'photo',
              text: 'Проверьте этот приказ об увольнении на нарушения ТК РФ',
              dialog_id: dialog.id,
              date: dialog.on_date,
              file: {
                uri: 'mock://order-42k.jpg',
                name: 'prikaz-42k.jpg',
                mimeType: 'image/jpeg',
              },
            }),
        },
        { text: 'Отмена', style: 'cancel' },
      ]);
      return;
    }

    if (Platform.OS === 'web') {
      void handlePickPhoto(false);
      return;
    }
    Alert.alert('Фото документа', 'Сфотографируйте приказ или выберите из галереи:', [
      { text: 'Камера', onPress: () => void handlePickPhoto(true) },
      { text: 'Галерея', onPress: () => void handlePickPhoto(false) },
      { text: 'Отмена', style: 'cancel' },
    ]);
  };

  const handleOpenCitation = async (citation: CitationOut) => {
    setActiveCitation(citation);
    setActiveArticle(null);
    setActiveHistory([]);
    setArticleOpen(true);
    setArticleLoading(true);
    try {
      const res = await fetchArticle(citation.key, dialog.on_date);
      setActiveArticle(res.article);
      setActiveHistory(res.history);
    } catch {
      setActiveArticle(null);
    } finally {
      setArticleLoading(false);
    }
  };

  const handleChangeLawDate = async (isoDate: string) => {
    if (isoDate === dialog.on_date) return;
    try {
      const next = await createDialog(isoDate);
      onSwitchDialog(next);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Не удалось сменить дату редакции');
    }
  };

  const ttl = getSessionTtlStatus(dialog.expires_at);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
      {/* Верхняя панель с Машиной времени */}
      <View style={[styles.header, { borderBottomColor: palette.border }]}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </Pressable>

        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: palette.text, fontFamily: FONTS.serif }]}>
            Консультация
          </Text>
          <Text style={[styles.headerSub, { color: ttl.expired ? palette.danger : palette.textMuted }]}>
            {ttl.label}
          </Text>
        </View>

        <Pressable
          onPress={() => setDateModalOpen(true)}
          style={[
            styles.dateBadge,
            { backgroundColor: palette.codexBg, borderColor: palette.codexBorder },
          ]}
        >
          <Ionicons name="time-outline" size={14} color={palette.accent} />
          <Text style={[styles.dateBadgeText, { color: palette.accent }]}>
            {formatRuDate(dialog.on_date)}
          </Text>
        </Pressable>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Пустой экран со сценариями */}
          {messages.length === 0 && !sendingSource ? (
            <View style={styles.emptyWrap}>
              <View style={[styles.emblemCircle, { backgroundColor: palette.accentSoft }]}>
                <Ionicons name="scale-outline" size={28} color={palette.accent} />
              </View>
              <Text style={[styles.emptyTitle, { color: palette.text, fontFamily: FONTS.serif }]}>
                Опишите ситуацию по ТК РФ
              </Text>
              <Text style={[styles.emptySub, { color: palette.textSecondary }]}>
                Можно написать текстом, продиктовать голосом или сфотографировать приказ. ФИО и
                реквизиты скроются автоматически до отправки в нейросеть.
              </Text>

              <View style={styles.scenarioGrid}>
                {SCENARIO_CARDS.map((card) => (
                  <Pressable
                    key={card.title}
                    onPress={() => {
                      if (card.action === 'photo') {
                        openPhotoMenu();
                      } else if (card.prompt) {
                        setInput(card.prompt);
                      }
                    }}
                    style={({ pressed }) => [
                      styles.scenarioCard,
                      {
                        backgroundColor: palette.surface,
                        borderColor: palette.border,
                        opacity: pressed ? 0.82 : 1,
                      },
                    ]}
                  >
                    <View style={[styles.scenarioIcon, { backgroundColor: palette.accentSoft }]}>
                      <Ionicons name={card.icon} size={18} color={palette.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.scenarioTitle, { color: palette.text }]}>
                        {card.title}
                      </Text>
                      <Text style={[styles.scenarioSub, { color: palette.textMuted }]}>
                        {card.subtitle}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          {/* Лента сообщений */}
          {messages.map((q) => (
            <View key={q.id} style={styles.turnWrap}>
              {/* Вопрос пользователя */}
              <View style={[styles.userBubble, { backgroundColor: palette.userBubbleBg }]}>
                {q.source !== 'text' ? (
                  <View style={styles.sourceTag}>
                    <Ionicons
                      name={q.source === 'voice' ? 'mic-outline' : 'camera-outline'}
                      size={12}
                      color={palette.userBubbleText}
                    />
                    <Text style={[styles.sourceTagText, { color: palette.userBubbleText }]}>
                      {q.source === 'voice' ? 'Голосовой вопрос' : 'Фото документа'}
                    </Text>
                  </View>
                ) : null}

                <Text style={[styles.userText, { color: palette.userBubbleText }]}>{q.text}</Text>
                <Text style={[styles.timeText, { color: 'rgba(255,255,255,0.68)' }]}>
                  {formatTimeHm(q.created_at)}
                </Text>
              </View>

              {/* Ответ ассистента в стиле «Цифрового кодекса» */}
              {q.answer ? (
                <View
                  style={[
                    styles.answerCard,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <PrivacyPill pii={q.pii} />

                  <Text style={[styles.answerText, { color: palette.text }]}>
                    {q.answer.text}
                  </Text>

                  <CitationChips
                    citations={q.answer.citations}
                    onPressCitation={(c) => void handleOpenCitation(c)}
                  />

                  <TrustBar answer={q.answer} />
                </View>
              ) : null}
            </View>
          ))}

          {sendingSource ? <PipelineProgress source={sendingSource} /> : null}
        </ScrollView>

        {/* Баннер ошибки / истёкшего сеанса */}
        {bannerError ? (
          <View
            style={[
              styles.errorBanner,
              { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
            ]}
          >
            <Ionicons name="alert-circle" size={17} color={palette.danger} />
            <Text style={[styles.errorBannerText, { color: palette.danger }]}>{bannerError}</Text>
            {sessionExpired ? (
              <Pressable
                onPress={async () => {
                  const next = await createDialog(dialog.on_date);
                  onSwitchDialog(next);
                }}
                style={[styles.restartBtn, { backgroundColor: palette.danger }]}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                  Новый диалог
                </Text>
              </Pressable>
            ) : (
              <Pressable onPress={() => setBannerError(null)} hitSlop={8}>
                <Ionicons name="close" size={17} color={palette.danger} />
              </Pressable>
            )}
          </View>
        ) : null}

        {/* Нижняя панель ввода */}
        <View
          style={[
            styles.composerOuter,
            { backgroundColor: palette.bg, borderTopColor: palette.border },
          ]}
        >
          {stagedPhoto ? (
            <View
              style={[
                styles.stagedPhotoBar,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              {!stagedPhoto.uri.startsWith('mock://') ? (
                <Image source={{ uri: stagedPhoto.uri }} style={styles.thumb} />
              ) : (
                <View style={[styles.thumbPlaceholder, { backgroundColor: palette.accentSoft }]}>
                  <Ionicons name="document-outline" size={20} color={palette.accent} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={[styles.stagedName, { color: palette.text }]} numberOfLines={1}>
                  {stagedPhoto.name}
                </Text>
                <Text style={[styles.stagedHint, { color: palette.textMuted }]}>
                  Добавьте вопрос к документу или сразу отправьте
                </Text>
              </View>
              <Pressable onPress={() => setStagedPhoto(null)} hitSlop={8}>
                <Ionicons name="close-circle" size={20} color={palette.textMuted} />
              </Pressable>
            </View>
          ) : null}

          {recording ? (
            <VoiceRecorderBar
              useMock={settings.useMock}
              onCancel={() => setRecording(false)}
              onError={(msg) => setBannerError(msg)}
              onFinish={(audio) => {
                setRecording(false);
                void executeAsk({
                  kind: 'voice',
                  text: '',
                  dialog_id: dialog.id,
                  date: dialog.on_date,
                  file: audio,
                });
              }}
            />
          ) : (
            <View
              style={[
                styles.composerRow,
                { backgroundColor: palette.surface, borderColor: palette.borderStrong },
              ]}
            >
              <Pressable
                onPress={openPhotoMenu}
                disabled={Boolean(sendingSource) || sessionExpired}
                style={styles.toolBtn}
                hitSlop={6}
              >
                <Ionicons name="camera-outline" size={22} color={palette.accent} />
              </Pressable>

              <TextInput
                value={input}
                onChangeText={setInput}
                placeholder={
                  sessionExpired
                    ? 'Сеанс завершён — начните новый диалог'
                    : stagedPhoto
                      ? 'Вопрос к фото документа (необязательно)…'
                      : 'Задайте вопрос по ТК РФ…'
                }
                placeholderTextColor={palette.textMuted}
                editable={!sendingSource && !sessionExpired}
                multiline
                maxLength={4000}
                style={[styles.textInput, { color: palette.text }]}
              />

              {input.trim().length > 0 || stagedPhoto ? (
                <Pressable
                  onPress={handleSendTextOrPhoto}
                  disabled={Boolean(sendingSource) || sessionExpired}
                  style={[
                    styles.sendBtn,
                    {
                      backgroundColor: palette.accent,
                      opacity: sendingSource || sessionExpired ? 0.5 : 1,
                    },
                  ]}
                >
                  <Ionicons name="arrow-up" size={20} color={palette.accentText} />
                </Pressable>
              ) : Platform.OS === 'web' && !settings.useMock ? null : (
                <Pressable
                  onPress={() => setRecording(true)}
                  disabled={Boolean(sendingSource) || sessionExpired}
                  style={[
                    styles.sendBtn,
                    {
                      backgroundColor: palette.accentSoft,
                      opacity: sendingSource || sessionExpired ? 0.5 : 1,
                    },
                  ]}
                >
                  <Ionicons name="mic-outline" size={20} color={palette.accent} />
                </Pressable>
              )}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>

      {/* Шторка 409 Уточнения участников */}
      <IdentityModal
        visible={Boolean(identityDetail)}
        detail={identityDetail}
        pendingPayload={pendingPayload}
        submitting={Boolean(sendingSource)}
        errorText={identityError}
        onCancel={() => {
          setIdentityDetail(null);
          setPendingPayload(null);
          setIdentityError(null);
        }}
        onConfirm={(resolution) => {
          if (pendingPayload) {
            void executeAsk(pendingPayload, resolution);
          }
        }}
      />

      {/* Шторка чтения статьи ТК РФ из Corpus */}
      <ArticleSheet
        visible={articleOpen}
        loading={articleLoading}
        citation={activeCitation}
        article={activeArticle}
        history={activeHistory}
        onClose={() => setArticleOpen(false)}
      />

      {/* Машина времени (выбор даты редакции) */}
      <DatePickerModal
        visible={dateModalOpen}
        currentDate={dialog.on_date}
        onSelect={(iso) => void handleChangeLawDate(iso)}
        onClose={() => setDateModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  backBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  headerSub: {
    fontSize: 11.5,
  },
  dateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  dateBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 20,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
  },
  emptyWrap: {
    alignItems: 'center',
    paddingTop: 18,
    gap: 10,
  },
  emblemCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 420,
    marginBottom: 8,
  },
  scenarioGrid: {
    width: '100%',
    gap: 10,
  },
  scenarioCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  scenarioIcon: {
    width: 36,
    height: 36,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scenarioTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  scenarioSub: {
    fontSize: 12,
    marginTop: 2,
  },
  turnWrap: {
    marginBottom: 18,
    gap: 10,
  },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '88%',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: RADII.md,
    borderBottomRightRadius: 4,
    gap: 5,
  },
  sourceTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    opacity: 0.85,
  },
  sourceTagText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  userText: {
    fontSize: 14.5,
    lineHeight: 21,
  },
  timeText: {
    fontSize: 10.5,
    alignSelf: 'flex-end',
  },
  answerCard: {
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: 15,
  },
  answerText: {
    fontSize: 14.5,
    lineHeight: 22,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  errorBannerText: {
    fontSize: 12.5,
    fontWeight: '600',
    flex: 1,
  },
  restartBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.xs,
  },
  composerOuter: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
  },
  stagedPhotoBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  thumb: {
    width: 40,
    height: 40,
    borderRadius: RADII.xs,
  },
  thumbPlaceholder: {
    width: 40,
    height: 40,
    borderRadius: RADII.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stagedName: {
    fontSize: 13,
    fontWeight: '600',
  },
  stagedHint: {
    fontSize: 11.5,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  toolBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    maxHeight: 110,
    paddingVertical: 8,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
