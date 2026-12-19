import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, YouristApiClient } from '../api/client';
import {
  createInitialMockDialogs,
  MOCK_ARTICLES,
  runMockAsk,
} from '../api/mockData';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  loadTokens,
  saveSettings,
  saveTokens,
  StoredSettings,
} from '../api/storage';
import type {
  ArticleOut,
  DialogOut,
  PendingQuestionPayload,
  PeriodOut,
  PersonResolution,
  QuestionOut,
  UserProfile,
} from '../types/api';
import { todayIsoDate } from '../utils/date';

interface AppContextValue {
  booting: boolean;
  user: UserProfile | null;
  settings: StoredSettings;
  dialogs: DialogOut[];
  dialogsLoading: boolean;
  messagesByDialog: Record<string, QuestionOut[]>;
  updateSettings: (patch: Partial<StoredSettings>) => Promise<void>;
  checkHealth: () => Promise<{ ok: boolean; message: string }>;
  login: (email: string, password: string) => Promise<void>;
  loginDemo: () => Promise<void>;
  register: (email: string, password: string, pdConsent: boolean) => Promise<void>;
  verifyEmail: (token: string) => Promise<void>;
  resendVerification: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshDialogs: () => Promise<void>;
  createDialog: (onDate?: string) => Promise<DialogOut>;
  deleteDialog: (dialogId: string) => Promise<void>;
  loadDialogMessages: (dialogId: string) => Promise<QuestionOut[]>;
  askQuestion: (
    payload: PendingQuestionPayload,
    resolution?: PersonResolution,
  ) => Promise<QuestionOut>;
  fetchArticle: (
    articleKey: string,
    onDate?: string,
  ) => Promise<{ article: ArticleOut; history: PeriodOut[] }>;
}

async function allPages<T extends { id: string }>(
  fetchPage: (offset: number) => Promise<{items:T[];total:number}>,
) {
  const rows = new Map<string,T>();
  let offset = 0;
  let total = Infinity;
  while (offset < total) {
    const page = await fetchPage(offset);
    total = Math.min(total, page.total);
    if (!page.items.length) break;
    for (const item of page.items) rows.set(item.id, item);
    offset += page.items.length;
  }
  return Array.from(rows.values());
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<StoredSettings>(DEFAULT_SETTINGS);
  const [dialogs, setDialogs] = useState<DialogOut[]>([]);
  const [dialogsLoading, setDialogsLoading] = useState(false);
  const [messagesByDialog, setMessagesByDialog] = useState<Record<string, QuestionOut[]>>({});

  const messagesRef = useRef(messagesByDialog);
  messagesRef.current = messagesByDialog;
  const deleting = useRef(new Set<string>());
  const loads = useRef(new Map<string, symbol>());

  const clientRef = useRef<YouristApiClient>(
    new YouristApiClient({
      apiBaseUrl: DEFAULT_SETTINGS.apiBaseUrl,
      corpusBaseUrl: DEFAULT_SETTINGS.corpusBaseUrl,
      onTokensChanged: (tokens) => {
        void saveTokens(tokens);
        if (!tokens) {
          loads.current.clear();
          setUser(null);
          setDialogs([]);
          setMessagesByDialog({});
        }
      },
    }),
  );

  // Инициализация настроек и сохранённой сессии
  useEffect(() => {
    let active = true;
    (async () => {
      const savedSettings = await loadSettings();
      if (!active) return;
      try {
        clientRef.current.setBaseUrls(savedSettings.apiBaseUrl, savedSettings.corpusBaseUrl);
      } catch {
        await saveTokens(null);
        setBooting(false);
        return;
      }
      setSettings(savedSettings);

      if (!savedSettings.useMock) {
        const tokens = await loadTokens();
        if (tokens) {
          clientRef.current.setTokens(tokens);
          try {
            const me = await clientRef.current.me();
            if (active) setUser(me);
          } catch (error) {
            // Отказ refresh уже вызывает onTokensChanged(null). Сеть и 5xx
            // оставляют пару для повторной проверки при следующем запуске.
            if (error instanceof ApiError && error.status === 403) {
              clientRef.current.setTokens(null);
              await saveTokens(null);
            }
          }
        }
      }
      if (active) setBooting(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const updateSettings = useCallback(async (patch: Partial<StoredSettings>) => {
    const next = { ...settings, ...patch };
    if (next.useMock !== settings.useMock) {
      await clientRef.current.logout();
      setUser(null);
      setDialogs([]);
      setMessagesByDialog({});
    }
    clientRef.current.setBaseUrls(next.apiBaseUrl, next.corpusBaseUrl);
    setSettings(next);
    await saveSettings(next);
  }, [settings]);

  const checkHealth = useCallback(async () => {
    if (settings.useMock) {
      return { ok: true, message: 'Демо-режим активен (локальные моки ТК РФ)' };
    }
    try {
      const res = await clientRef.current.health();
      return { ok: true, message: `Сервер доступен (${res?.status || 'ok'})` };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Сервер недоступен',
      };
    }
  }, [settings.useMock]);

  const seedMockState = useCallback(() => {
    const initial = createInitialMockDialogs();
    setDialogs(initial.dialogs);
    setMessagesByDialog(initial.messagesByDialog);
  }, []);

  const refreshDialogs = useCallback(async () => {
    if (settings.useMock) {
      setDialogs((prev) => {
        if (prev.length > 0) return prev;
        const initial = createInitialMockDialogs();
        setMessagesByDialog(initial.messagesByDialog);
        return initial.dialogs;
      });
      return;
    }
    setDialogsLoading(true);
    try {
      setDialogs(await allPages(offset => clientRef.current.listDialogs(offset, 40)));
    } finally {
      setDialogsLoading(false);
    }
  }, [settings.useMock]);

  const loginDemo = useCallback(async () => {
    await updateSettings({ useMock: true });
    setUser({
      id: 'demo-user-1',
      email: 'demo@yourist.ru',
      role: 'user',
      is_active: true,
      is_verified: true,
    });
    seedMockState();
  }, [seedMockState, updateSettings]);

  const login = useCallback(
    async (email: string, password: string) => {
      if (settings.useMock) {
        setUser({
          id: 'demo-user-1',
          email: email.trim() || 'demo@yourist.ru',
          role: 'user',
          is_active: true,
          is_verified: true,
        });
        seedMockState();
        return;
      }
      await clientRef.current.login(email.trim(), password);
      const me = await clientRef.current.me();
      setUser(me);
    },
    [seedMockState, settings.useMock],
  );

  const register = useCallback(
    async (email: string, password: string, pdConsent: boolean) => {
      if (settings.useMock) {
        setUser({
          id: 'demo-user-1',
          email: email.trim(),
          role: 'user',
          is_active: true,
          is_verified: true,
        });
        seedMockState();
        return;
      }
      await clientRef.current.register(email.trim(), password, pdConsent);
    },
    [seedMockState, settings.useMock],
  );

  const verifyEmail = useCallback(
    async (token: string) => {
      if (settings.useMock) return;
      await clientRef.current.verifyEmail(token.trim());
    },
    [settings.useMock],
  );

  const resendVerification = useCallback(
    async (email: string) => {
      if (settings.useMock) return;
      await clientRef.current.resendVerification(email.trim());
    },
    [settings.useMock],
  );

  const logout = useCallback(async () => {
    if (!settings.useMock) {
      await clientRef.current.logout();
    }
    loads.current.clear();
    setUser(null);
    setDialogs([]);
    setMessagesByDialog({});
  }, [settings.useMock]);

  const createDialog = useCallback(
    async (onDate?: string): Promise<DialogOut> => {
      if (settings.useMock) {
        const now = new Date();
        const created: DialogOut = {
          id: `demo-dialog-${Date.now()}`,
          on_date: onDate || todayIsoDate(),
          created_at: now.toISOString(),
          updated_at: now.toISOString(),
          expires_at: new Date(now.getTime() + 24 * 3_600_000).toISOString(),
          preview: 'Новый диалог',
        };
        setDialogs((prev) => [created, ...prev]);
        setMessagesByDialog((prev) => ({ ...prev, [created.id]: [] }));
        return created;
      }
      const created = await clientRef.current.createDialog(onDate);
      setDialogs((prev) => [created, ...prev]);
      setMessagesByDialog((prev) => ({ ...prev, [created.id]: [] }));
      return created;
    },
    [settings.useMock],
  );

  const deleteDialog = useCallback(
    async (dialogId: string) => {
      if (!settings.useMock) {
        if (deleting.current.has(dialogId)) return;
        deleting.current.add(dialogId);
        try {
          await clientRef.current.deleteDialog(dialogId);
        } catch (error) {
          if (error instanceof ApiError && error.refreshed) {
            throw new Error('Вход обновлён. Повторите удаление.');
          }
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        } finally {
          deleting.current.delete(dialogId);
        }
      }
      loads.current.delete(dialogId);
      setDialogs((prev) => prev.filter((d) => d.id !== dialogId));
      setMessagesByDialog((prev) => {
        const next = { ...prev };
        delete next[dialogId];
        return next;
      });
    },
    [settings.useMock],
  );

  const loadDialogMessages = useCallback(
    async (dialogId: string): Promise<QuestionOut[]> => {
      if (settings.useMock) {
        return messagesRef.current[dialogId] || [];
      }
      const ticket = Symbol();
      loads.current.set(dialogId, ticket);
      const history = await allPages(offset => clientRef.current.dialogMessages(dialogId, offset, 50));
      if (loads.current.get(dialogId) !== ticket) return [];
      const sorted = history.sort(
        (a, b) => (a.turn_no ?? 0) - (b.turn_no ?? 0),
      );
      setMessagesByDialog((prev) => ({ ...prev, [dialogId]: sorted }));
      if (sorted[0]?.text) {
        setDialogs((prev) =>
          prev.map((d) =>
            d.id === dialogId && !d.preview
              ? { ...d, preview: sorted[0].text.slice(0, 72) }
              : d,
          ),
        );
      }
      return sorted;
    },
    [settings.useMock],
  );

  const askQuestion = useCallback(
    async (
      payload: PendingQuestionPayload,
      resolution?: PersonResolution,
    ): Promise<QuestionOut> => {
      const existing = messagesByDialog[payload.dialog_id] || [];
      const result = settings.useMock
        ? await runMockAsk(payload, existing.length + 1, resolution)
        : await clientRef.current.ask(payload, resolution);

      loads.current.delete(payload.dialog_id);
      setMessagesByDialog((prev) => ({
        ...prev,
        [payload.dialog_id]: [...(prev[payload.dialog_id] || []), result],
      }));
      setDialogs((prev) =>
        prev.map((d) =>
          d.id === payload.dialog_id
            ? {
                ...d,
                updated_at: result.created_at,
                preview:
                  d.preview && d.preview !== 'Новый диалог'
                    ? d.preview
                    : result.text.slice(0, 72),
              }
            : d,
        ),
      );
      return result;
    },
    [messagesByDialog, settings.useMock],
  );

  const fetchArticle = useCallback(
    async (
      articleKey: string,
      onDate?: string,
    ): Promise<{ article: ArticleOut; history: PeriodOut[] }> => {
      if (settings.useMock) {
        const entry = MOCK_ARTICLES[articleKey];
        if (entry) return entry;
        return {
          article: {
            key: articleKey,
            heading: `Статья ${articleKey} ТК РФ`,
            title: `ТК РФ, ст. ${articleKey}`,
            path: ['Трудовой кодекс Российской Федерации'],
            is_repealed: false,
            redaction: { valid_from: onDate || todayIsoDate(), valid_to: null },
            text_valid_from: '2024-09-01',
            text_valid_to: null,
            notes: ['Подключите живой сервис Corpus (:8001), чтобы загрузить полный текст этой статьи.'],
            text: `Полный текст статьи ${articleKey} ТК РФ загружается напрямую из официального сервиса корпуса (actual.pravo.gov.ru) на выбранную дату редакции.`,
            fragments: [],
          },
          history: [],
        };
      }

      const acts = await clientRef.current.getActs();
      const actId = acts[0]?.id ?? 1;
      const [article, history] = await Promise.all([
        clientRef.current.getArticle(actId, articleKey, onDate),
        clientRef.current.getArticleHistory(actId, articleKey).catch(() => []),
      ]);
      return { article, history };
    },
    [settings.useMock],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      booting,
      user,
      settings,
      dialogs,
      dialogsLoading,
      messagesByDialog,
      updateSettings,
      checkHealth,
      login,
      loginDemo,
      register,
      verifyEmail,
      resendVerification,
      logout,
      refreshDialogs,
      createDialog,
      deleteDialog,
      loadDialogMessages,
      askQuestion,
      fetchArticle,
    }),
    [
      askQuestion,
      booting,
      checkHealth,
      createDialog,
      deleteDialog,
      dialogs,
      dialogsLoading,
      fetchArticle,
      loadDialogMessages,
      login,
      loginDemo,
      logout,
      messagesByDialog,
      refreshDialogs,
      register,
      resendVerification,
      settings,
      updateSettings,
      user,
      verifyEmail,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
