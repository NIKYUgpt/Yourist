import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Banknote,
  Camera,
  ChevronRight,
  Clock,
  FileText,
  HeartPulse,
  Menu,
  Mic,
  Paperclip,
  Scale,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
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
import { createRunId, recordTelemetry } from '../utils/telemetry';

interface ChatPaneProps {
  dialog: DialogOut;
  onOpenMenu: () => void;
  onSwitchDialog: (dialog: DialogOut) => void;
  onDeleteDialog: (dialog: DialogOut) => void;
}

const SCENARIO_CARDS = [
  {
    icon: FileText,
    title: 'Проверить приказ по фото',
    subtitle: 'Перетащите скан или выберите файл (OCR + ТК РФ)',
    action: 'photo' as const,
  },
  {
    icon: Users,
    title: 'Демо уточнения участников (409)',
    subtitle: 'Два однофамильца в одном вопросе',
    action: 'text' as const,
    prompt:
      'Иванов подал заявление на отпуск, но начальник Иванов отказался его подписывать и пригрозил увольнением за прогул. Законно ли это?',
  },
  {
    icon: HeartPulse,
    title: 'Увольнение на больничном',
    subtitle: 'Защита по ч. 6 ст. 81 ТК РФ и сроки расчёта',
    action: 'text' as const,
    prompt:
      'Меня хотят уволить за прогул, пока я нахожусь на официальном больничном. Законно ли это и когда положен расчёт?',
  },
  {
    icon: Banknote,
    title: 'Штраф за опоздание',
    subtitle: 'Проверка удержаний по ст. 192–193 ТК РФ',
    action: 'text' as const,
    prompt:
      'Работодатель хочет удержать 5000 рублей из зарплаты за опоздание на 15 минут. Имеет ли он на это право?',
  },
];

const RUN_ID = createRunId();

export function ChatPane({ dialog, onOpenMenu, onSwitchDialog, onDeleteDialog }: ChatPaneProps) {
  const { settings, messagesByDialog, loadDialogMessages, createDialog, askQuestion, fetchArticle } =
    useApp();

  const messages = messagesByDialog[dialog.id] || [];
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [input, setInput] = useState('');
  const [stagedPhoto, setStagedPhoto] = useState<MediaAttachment | null>(null);
  const [recording, setRecording] = useState(false);
  const [sendingSource, setSendingSource] = useState<QuestionSource | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(
    () => getSessionTtlStatus(dialog.expires_at).expired,
  );

  // 409 state
  const [pendingPayload, setPendingPayload] = useState<PendingQuestionPayload | null>(null);
  const [identityDetail, setIdentityDetail] = useState<IdentityRequiredDetail | null>(null);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const modalOpenedAtRef = useRef<number | null>(null);

  // Corpus ArticleSheet
  const [articleOpen, setArticleOpen] = useState(false);
  const [articleLoading, setArticleLoading] = useState(false);
  const [activeCitation, setActiveCitation] = useState<CitationOut | null>(null);
  const [activeArticle, setActiveArticle] = useState<ArticleOut | null>(null);
  const [activeHistory, setActiveHistory] = useState<PeriodOut[]>([]);

  const [dateModalOpen, setDateModalOpen] = useState(false);

  const revokeIfBlob = (uri?: string) => {
    if (uri && uri.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(uri);
      } catch {
        // ignore
      }
    }
  };

  useEffect(() => {
    setSessionExpired(getSessionTtlStatus(dialog.expires_at).expired);
    setBannerError(null);
    let active = true;
    void loadDialogMessages(dialog.id).catch(() => {
      if (active) {
        setBannerError('Не удалось загрузить историю. Проверьте сеть и откройте диалог снова.');
      }
    });
    return () => {
      active = false;
    };
  }, [dialog.expires_at, dialog.id, loadDialogMessages]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, sendingSource]);

  // Освобождение Blob URL при размонтировании
  useEffect(() => {
    return () => {
      if (stagedPhoto?.uri) revokeIfBlob(stagedPhoto.uri);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stageFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setBannerError('Поддерживаются только изображения документов (JPEG, PNG, WebP).');
      return;
    }
    if (stagedPhoto?.uri) revokeIfBlob(stagedPhoto.uri);
    setBannerError(null);
    setStagedPhoto({
      uri: URL.createObjectURL(file),
      blob: file,
      name: file.name || `document-${Date.now()}.jpg`,
      mimeType: file.type || 'image/jpeg',
      sizeBytes: file.size,
    });
  };

  const executeAsk = async (payload: PendingQuestionPayload, resolution?: PersonResolution) => {
    setBannerError(null);
    setIdentityError(null);
    setSendingSource(payload.kind);

    const t0 = performance.now();
    const t409 =
      resolution && modalOpenedAtRef.current !== null
        ? performance.now() - modalOpenedAtRef.current
        : null;
    const payloadBytes =
      payload.file?.sizeBytes ?? new TextEncoder().encode(payload.text || '').length;

    try {
      const result = await askQuestion(payload, resolution);
      recordTelemetry({
        run_id: RUN_ID,
        platform: 'windows',
        client_version: '1.0.0',
        timestamp: new Date().toISOString(),
        source: payload.kind,
        payload_bytes: payloadBytes,
        http_status: 201,
        error_code: null,
        t_e2e_ms: performance.now() - t0,
        t_server_ms: null,
        t_409_modal_ms: t409,
        dropped_at_409: false,
        answer_verdict: result.answer?.verdict ?? null,
        verify_verdict: result.answer?.verification?.verdict ?? null,
        pii_counts: result.pii || {},
        opened_trustbar: false,
        opened_citations_count: 0,
        t_corpus_ms: null,
      });

      if (payload.file?.uri) revokeIfBlob(payload.file.uri);
      setPendingPayload(null);
      setIdentityDetail(null);
      modalOpenedAtRef.current = null;
      setInput('');
      setStagedPhoto(null);
    } catch (err) {
      if (err instanceof ApiError) {
        recordTelemetry({
          run_id: RUN_ID,
          platform: 'windows',
          client_version: '1.0.0',
          timestamp: new Date().toISOString(),
          source: payload.kind,
          payload_bytes: payloadBytes,
          http_status: err.status,
          error_code: err.code ?? null,
          t_e2e_ms: performance.now() - t0,
          t_server_ms: null,
          t_409_modal_ms: t409,
          dropped_at_409: false,
          answer_verdict: null,
          verify_verdict: null,
          pii_counts: {},
          opened_trustbar: false,
          opened_citations_count: 0,
          t_corpus_ms: null,
        });

        if (err.isIdentityRequired()) {
          modalOpenedAtRef.current = performance.now();
          setPendingPayload(payload);
          setIdentityDetail(err.detail);
          return;
        }
        if (err.isInvalidResolution()) {
          setPendingPayload(payload);
          if (err.detail.fresh_identity) {
            modalOpenedAtRef.current = performance.now();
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

  const handleSend = () => {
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

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((i) => i.type.startsWith('image/'));
    if (imgItem) {
      const f = imgItem.getAsFile();
      if (f) {
        e.preventDefault();
        stageFile(f);
      }
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!dragActive) setDragActive(true);
  };
  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget === e.target) setDragActive(false);
  };
  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) stageFile(file);
  };

  const handleOpenPhotoPicker = () => {
    if (settings.useMock) {
      fileInputRef.current?.click();
      return;
    }
    fileInputRef.current?.click();
  };

  const handleDemoOrder = () => {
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
    });
  };

  const handleOpenCitation = async (citation: CitationOut) => {
    setActiveCitation(citation);
    setActiveArticle(null);
    setActiveHistory([]);
    setArticleOpen(true);
    setArticleLoading(true);
    const t0 = performance.now();
    try {
      const res = await fetchArticle(citation.key, dialog.on_date);
      setActiveArticle(res.article);
      setActiveHistory(res.history);
      recordTelemetry({
        run_id: RUN_ID,
        platform: 'windows',
        client_version: '1.0.0',
        timestamp: new Date().toISOString(),
        source: 'text',
        payload_bytes: 0,
        http_status: 200,
        error_code: null,
        t_e2e_ms: 0,
        t_server_ms: null,
        t_409_modal_ms: null,
        dropped_at_409: false,
        answer_verdict: null,
        verify_verdict: null,
        pii_counts: {},
        opened_trustbar: false,
        opened_citations_count: 1,
        t_corpus_ms: performance.now() - t0,
      });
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
    <div
      className="main-panel"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {dragActive ? (
        <div className="drag-overlay">
          <Upload size={34} />
          <span>Отпустите фото документа для анализа (OCR + ТК РФ)</span>
        </div>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) stageFile(f);
          e.target.value = '';
        }}
      />

      <header className="main-header">
        <button
          type="button"
          className="icon-btn mobile-menu-btn"
          onClick={onOpenMenu}
          aria-label="Открыть список диалогов"
        >
          <Menu size={19} />
        </button>

        <div className="header-title-wrap">
          <h1 className="header-title">
            {dialog.preview && dialog.preview !== 'Новый диалог' ? dialog.preview : 'Консультация'}
          </h1>
          <div className={`header-sub ${ttl.expired ? 'expired' : ''}`}>{ttl.label}</div>
        </div>

        <button
          type="button"
          className="date-badge"
          onClick={() => setDateModalOpen(true)}
          title="Сменить дату редакции ТК РФ"
        >
          <Clock size={14} />
          <span>ТК РФ на {formatRuDate(dialog.on_date)}</span>
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={() => onDeleteDialog(dialog)}
          title="Удалить этот диалог"
          aria-label="Удалить диалог"
        >
          <Trash2 size={17} color="var(--text-muted)" />
        </button>
      </header>

      <div className="chat-scroll" ref={scrollRef}>
        <div className="chat-inner">
          {messages.length === 0 && !sendingSource ? (
            <div className="empty-chat">
              <div className="emblem-circle">
                <Scale size={28} />
              </div>
              <h2>Опишите ситуацию по ТК РФ</h2>
              <p>
                Напишите вопрос, продиктуйте голосом или перетащите фото приказа. ФИО и реквизиты
                автоматически скроются до отправки в нейросеть (152-ФЗ).
              </p>

              <div className="scenario-grid">
                {SCENARIO_CARDS.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      type="button"
                      className="scenario-card"
                      onClick={() => {
                        if (card.action === 'photo') {
                          if (settings.useMock) handleDemoOrder();
                          else handleOpenPhotoPicker();
                        } else if (card.prompt) {
                          setInput(card.prompt);
                        }
                      }}
                    >
                      <div className="scenario-icon">
                        <Icon size={18} />
                      </div>
                      <div style={{ flex: 1 }}>
                        <div className="scenario-title">{card.title}</div>
                        <div className="scenario-sub">{card.subtitle}</div>
                      </div>
                      <ChevronRight size={16} color="var(--text-muted)" style={{ marginTop: 4 }} />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {messages.map((q) => (
            <div key={q.id} className="turn">
              <div className="user-bubble">
                {q.source !== 'text' ? (
                  <div className="source-tag">
                    {q.source === 'voice' ? <Mic size={12} /> : <Camera size={12} />}
                    <span>{q.source === 'voice' ? 'Голосовой вопрос' : 'Фото документа'}</span>
                  </div>
                ) : null}
                <div className="user-text">{q.text}</div>
                <div className="msg-time">{formatTimeHm(q.created_at)}</div>
              </div>

              {q.answer ? (
                <div className="answer-card">
                  <PrivacyPill pii={q.pii} />
                  <div className="answer-text">{q.answer.text}</div>
                  <CitationChips
                    citations={q.answer.citations}
                    onPressCitation={(c) => void handleOpenCitation(c)}
                  />
                  <TrustBar answer={q.answer} />
                </div>
              ) : null}
            </div>
          ))}

          {sendingSource ? <PipelineProgress source={sendingSource} /> : null}
        </div>
      </div>

      {bannerError ? (
        <div className="error-banner">
          <AlertCircle size={17} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>{bannerError}</span>
          {sessionExpired ? (
            <button
              type="button"
              className="primary-btn"
              style={{ background: 'var(--danger)', color: '#fff', padding: '6px 12px', fontSize: 12.5 }}
              onClick={async () => {
                try {
                  const next = await createDialog(dialog.on_date);
                  onSwitchDialog(next);
                } catch (err) {
                  setBannerError(err instanceof Error ? err.message : 'Не удалось создать диалог');
                }
              }}
            >
              Новый диалог
            </button>
          ) : (
            <button
              type="button"
              className="icon-btn"
              style={{ width: 28, height: 28, border: 'none', background: 'transparent' }}
              onClick={() => setBannerError(null)}
              aria-label="Скрыть ошибку"
            >
              <X size={16} color="var(--danger)" />
            </button>
          )}
        </div>
      ) : null}

      <div className="composer-outer">
        <div className="composer-inner">
          {stagedPhoto ? (
            <div className="staged-bar">
              {!stagedPhoto.uri.startsWith('mock://') ? (
                <img src={stagedPhoto.uri} alt={stagedPhoto.name} className="staged-thumb" />
              ) : (
                <div className="staged-thumb-ph">
                  <FileText size={20} />
                </div>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {stagedPhoto.name}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Добавьте вопрос к документу или сразу отправьте
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  revokeIfBlob(stagedPhoto.uri);
                  setStagedPhoto(null);
                }}
                aria-label="Убрать фото"
              >
                <X size={16} />
              </button>
            </div>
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
            <>
              <div className="composer-row">
                <button
                  type="button"
                  className="tool-btn"
                  onClick={handleOpenPhotoPicker}
                  disabled={Boolean(sendingSource) || sessionExpired}
                  title="Прикрепить фото документа"
                >
                  <Paperclip size={20} />
                </button>

                <textarea
                  className="composer-textarea"
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste}
                  disabled={Boolean(sendingSource) || sessionExpired}
                  maxLength={4000}
                  placeholder={
                    sessionExpired
                      ? 'Сеанс завершён — создайте новый диалог'
                      : stagedPhoto
                        ? 'Вопрос к фото документа (необязательно)…'
                        : 'Задайте вопрос по ТК РФ… (Enter — отправить, Shift+Enter — новая строка)'
                  }
                />

                {input.trim().length > 0 || stagedPhoto ? (
                  <button
                    type="button"
                    className="send-btn"
                    onClick={handleSend}
                    disabled={Boolean(sendingSource) || sessionExpired}
                    title="Отправить вопрос"
                  >
                    <ArrowUp size={19} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="send-btn mic"
                    onClick={() => setRecording(true)}
                    disabled={Boolean(sendingSource) || sessionExpired}
                    title="Записать голосовой вопрос"
                  >
                    <Mic size={19} />
                  </button>
                )}
              </div>

              <div className="composer-hint">
                <span>Ctrl+V или drag & drop — прикрепить скан документа</span>
                {settings.useMock ? (
                  <button
                    type="button"
                    style={{
                      border: 'none',
                      background: 'none',
                      color: 'var(--accent)',
                      fontSize: 11.5,
                      fontWeight: 600,
                      padding: 0,
                    }}
                    onClick={handleDemoOrder}
                  >
                    Тест: демо-приказ № 42-к
                  </button>
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>

      <IdentityModal
        visible={Boolean(identityDetail)}
        detail={identityDetail}
        pendingPayload={pendingPayload}
        submitting={Boolean(sendingSource)}
        errorText={identityError}
        onCancel={() => {
          if (pendingPayload) {
            recordTelemetry({
              run_id: RUN_ID,
              platform: 'windows',
              client_version: '1.0.0',
              timestamp: new Date().toISOString(),
              source: pendingPayload.kind,
              payload_bytes: 0,
              http_status: 409,
              error_code: 'person_identity_required',
              t_e2e_ms: 0,
              t_server_ms: null,
              t_409_modal_ms:
                modalOpenedAtRef.current !== null ? performance.now() - modalOpenedAtRef.current : null,
              dropped_at_409: true,
              answer_verdict: null,
              verify_verdict: null,
              pii_counts: {},
              opened_trustbar: false,
              opened_citations_count: 0,
              t_corpus_ms: null,
            });
          }
          modalOpenedAtRef.current = null;
          setIdentityDetail(null);
          setPendingPayload(null);
          setIdentityError(null);
        }}
        onConfirm={(resolution) => {
          if (pendingPayload) void executeAsk(pendingPayload, resolution);
        }}
      />

      <ArticleSheet
        visible={articleOpen}
        loading={articleLoading}
        citation={activeCitation}
        article={activeArticle}
        history={activeHistory}
        onClose={() => setArticleOpen(false)}
      />

      <DatePickerModal
        visible={dateModalOpen}
        currentDate={dialog.on_date}
        onSelect={(iso) => void handleChangeLawDate(iso)}
        onClose={() => setDateModalOpen(false)}
      />
    </div>
  );
}
