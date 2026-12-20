import { useEffect, useState } from 'react';
import { BookOpen, Calendar, Lock, Moon, Plus, Settings, Sun, Trash2 } from 'lucide-react';
import { BrandMark } from './components/BrandMark';
import { DatePickerModal } from './components/DatePickerModal';
import { AuthScreen } from './screens/AuthScreen';
import { ChatPane } from './screens/ChatPane';
import { SettingsPane } from './screens/SettingsPane';
import { AppProvider, useApp } from './state/AppContext';
import { ThemeProvider, useTheme } from './theme/ThemeContext';
import type { DialogOut } from './types/api';
import { formatRuDate, getSessionTtlStatus, todayIsoDate } from './utils/date';

function WorkspaceShell() {
  const { mode, toggleMode } = useTheme();
  const {
    booting,
    user,
    settings,
    dialogs,
    dialogsLoading,
    refreshDialogs,
    createDialog,
    deleteDialog,
  } = useApp();

  const [selectedDialogId, setSelectedDialogId] = useState<string | null>(null);
  const [view, setView] = useState<'chat' | 'settings'>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState(todayIsoDate());
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (user) {
      void refreshDialogs();
    }
  }, [user, refreshDialogs]);

  useEffect(() => {
    if (!selectedDialogId && dialogs.length > 0) {
      setSelectedDialogId(dialogs[0].id);
    } else if (selectedDialogId && dialogs.length > 0 && !dialogs.some((d) => d.id === selectedDialogId)) {
      setSelectedDialogId(dialogs[0].id);
    } else if (dialogs.length === 0) {
      setSelectedDialogId(null);
    }
  }, [dialogs, selectedDialogId]);

  if (booting) {
    return (
      <div className="boot-screen">
        <div className="spinner" />
        <span>Загрузка Yourist…</span>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  const activeDialog = dialogs.find((d) => d.id === selectedDialogId) || null;

  const handleNewDialog = async (customDate?: string) => {
    setCreating(true);
    try {
      const created = await createDialog(customDate || selectedDate);
      setSelectedDialogId(created.id);
      setView('chat');
      setSidebarOpen(false);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Не удалось создать диалог');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteDialog = (dialog: DialogOut) => {
    if (!window.confirm('Удалить этот диалог и его таблицу меток?')) return;
    void deleteDialog(dialog.id);
  };

  return (
    <div className="shell">
      {sidebarOpen ? (
        <div className="sidebar-scrim" onClick={() => setSidebarOpen(false)} />
      ) : null}

      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <BrandMark size="sm" />
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="icon-btn"
              onClick={toggleMode}
              title={mode === 'light' ? 'Тёмная тема' : 'Светлая тема'}
              aria-label="Сменить тему"
            >
              {mode === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setView('settings');
                setSidebarOpen(false);
              }}
              title="Настройки"
              aria-label="Настройки"
            >
              <Settings size={16} />
            </button>
          </div>
        </div>

        <div className="sidebar-new">
          <button
            type="button"
            className="primary-btn"
            style={{ width: '100%' }}
            onClick={() => void handleNewDialog()}
            disabled={creating}
          >
            <Plus size={17} />
            <span>{creating ? 'Создаём…' : 'Новая консультация'}</span>
          </button>

          <button
            type="button"
            className="date-chip-btn"
            onClick={() => setDateModalOpen(true)}
            title="Выбрать дату редакции ТК РФ"
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Calendar size={14} color="var(--accent)" />
              ТК РФ на {formatRuDate(selectedDate)}
            </span>
          </button>
        </div>

        <div className="sidebar-section-label">
          <span>ДИАЛОГИ ({dialogs.length})</span>
          <span style={{ fontWeight: 600 }}>{settings.useMock ? 'ДЕМО' : 'API'}</span>
        </div>

        <div className="dialogs-list">
          {dialogsLoading && dialogs.length === 0 ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}>
              <div className="spinner spinner-sm" />
            </div>
          ) : dialogs.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '24px 12px', fontSize: 13, color: 'var(--text-muted)' }}>
              Диалогов пока нет. Нажмите «Новая консультация».
            </div>
          ) : (
            dialogs.map((d) => {
              const ttl = getSessionTtlStatus(d.expires_at);
              const isActive = view === 'chat' && d.id === selectedDialogId;
              return (
                <div
                  key={d.id}
                  role="button"
                  tabIndex={0}
                  className={`dialog-item ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedDialogId(d.id);
                    setView('chat');
                    setSidebarOpen(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedDialogId(d.id);
                      setView('chat');
                      setSidebarOpen(false);
                    }
                  }}
                >
                  <div className="dialog-item-top">
                    <span className="dialog-item-title">
                      {d.preview || `Диалог от ${formatRuDate(d.created_at)}`}
                    </span>
                    <button
                      type="button"
                      className="dialog-del-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteDialog(d);
                      }}
                      title="Удалить диалог"
                      aria-label="Удалить диалог"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="dialog-meta-row">
                    <span className="meta-pill">
                      <BookOpen size={11} />
                      {formatRuDate(d.on_date)}
                    </span>
                    <span className={`meta-pill ${ttl.expired ? '' : 'ok'}`}>
                      {ttl.expired ? 'закрыт' : 'активен'}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="sidebar-footer">
          <div className="user-info">
            <div className="user-email">{user.email}</div>
            <div className="user-mode" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <Lock size={11} />
              <span>152-ФЗ · Windows DPAPI</span>
            </div>
          </div>
        </div>
      </aside>

      {view === 'settings' ? (
        <SettingsPane onBack={() => setView('chat')} />
      ) : activeDialog ? (
        <ChatPane
          dialog={activeDialog}
          onOpenMenu={() => setSidebarOpen(true)}
          onSwitchDialog={(next) => {
            setSelectedDialogId(next.id);
            setView('chat');
          }}
          onDeleteDialog={handleDeleteDialog}
        />
      ) : (
        <div className="main-panel" style={{ alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }}>
          <BrandMark size="lg" subtitle="Создайте новую консультацию, чтобы начать анализ по ТК РФ" />
          <button type="button" className="primary-btn" onClick={() => void handleNewDialog()}>
            <Plus size={18} />
            <span>Новая консультация</span>
          </button>
        </div>
      )}

      <DatePickerModal
        visible={dateModalOpen}
        currentDate={selectedDate}
        onSelect={(d) => setSelectedDate(d)}
        onClose={() => setDateModalOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AppProvider>
        <WorkspaceShell />
      </AppProvider>
    </ThemeProvider>
  );
}
