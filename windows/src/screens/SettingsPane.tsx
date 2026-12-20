import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Download,
  LogOut,
  Shield,
  Trash2,
  User,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { useTheme } from '../theme/ThemeContext';
import { clearTelemetryEvents, getTelemetryEvents } from '../utils/telemetry';

interface SettingsPaneProps {
  onBack: () => void;
}

export function SettingsPane({ onBack }: SettingsPaneProps) {
  const { mode, setMode } = useTheme();
  const { user, settings, updateSettings, checkHealth, logout } = useApp();

  const [apiUrl, setApiUrl] = useState(settings.apiBaseUrl);
  const [corpusUrl, setCorpusUrl] = useState(settings.corpusBaseUrl);
  const [checking, setChecking] = useState(false);
  const [healthResult, setHealthResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [telemetryCount, setTelemetryCount] = useState(() => getTelemetryEvents().length);

  const handleSaveUrls = async () => {
    updateSettings({
      apiBaseUrl: apiUrl.trim() || 'http://127.0.0.1:8000',
      corpusBaseUrl: corpusUrl.trim() || 'http://127.0.0.1:8001',
    });
    setChecking(true);
    const res = await checkHealth();
    setHealthResult(res);
    setChecking(false);
  };

  const handleExportTelemetry = async () => {
    const events = getTelemetryEvents();
    const fileName = `yourist-windows-telemetry-${new Date().toISOString().slice(0, 10)}.json`;
    const content = JSON.stringify(events, null, 2);
    if (window.youristDesktop?.saveJsonFile) {
      await window.youristDesktop.saveJsonFile(fileName, content);
      return;
    }
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="main-panel">
      <header className="main-header">
        <button type="button" className="icon-btn" onClick={onBack} aria-label="Назад">
          <ArrowLeft size={18} />
        </button>
        <div className="header-title-wrap">
          <h1 className="header-title">Настройки</h1>
          <div className="header-sub">Подключение, тема оформления и обезличенная телеметрия</div>
        </div>
      </header>

      <div className="settings-scroll">
        <div className="settings-inner">
          <section className="settings-card">
            <div className="section-label">ПРОФИЛЬ</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: '50%',
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <User size={20} />
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{user?.email}</div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  Роль: {user?.role || 'user'} · JWT защищён через Windows DPAPI / RAM (152-ФЗ)
                </div>
              </div>
            </div>
          </section>

          <section className="settings-card">
            <div className="section-label">ОФОРМЛЕНИЕ</div>
            <div className="option-grid">
              <button
                type="button"
                className={`option-card ${mode === 'light' ? 'active' : ''}`}
                onClick={() => setMode('light')}
              >
                <BookOpen size={18} />
                <strong style={{ fontSize: 14 }}>Цифровой кодекс</strong>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Светлая тема</span>
              </button>
              <button
                type="button"
                className={`option-card ${mode === 'dark' ? 'active' : ''}`}
                onClick={() => setMode('dark')}
              >
                <Shield size={18} />
                <strong style={{ fontSize: 14 }}>Private Vault</strong>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Тёмная тема</span>
              </button>
            </div>
          </section>

          <section className="settings-card">
            <div className="section-label">ИСТОЧНИК ДАННЫХ И СЕРВЕР</div>
            <div className="option-grid">
              <button
                type="button"
                className={`option-card ${settings.useMock ? 'active' : ''}`}
                onClick={() => {
                  setHealthResult(null);
                  updateSettings({ useMock: true });
                }}
              >
                <strong style={{ fontSize: 14 }}>Демо (Mock)</strong>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Локальные моки ТК РФ</span>
              </button>
              <button
                type="button"
                className={`option-card ${!settings.useMock ? 'active' : ''}`}
                onClick={() => {
                  setHealthResult(null);
                  updateSettings({ useMock: false });
                }}
              >
                <strong style={{ fontSize: 14 }}>Живой API</strong>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>FastAPI + Corpus</span>
              </button>
            </div>

            <div className="field">
              <label htmlFor="api-url">Основной API (:8000)</label>
              <input
                id="api-url"
                className="text-input"
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="http://127.0.0.1:8000"
              />
            </div>

            <div className="field">
              <label htmlFor="corpus-url">Сервис корпуса (:8001)</label>
              <input
                id="corpus-url"
                className="text-input"
                value={corpusUrl}
                onChange={(e) => setCorpusUrl(e.target.value)}
                placeholder="http://127.0.0.1:8001"
              />
            </div>

            <button
              type="button"
              className="primary-btn"
              onClick={() => void handleSaveUrls()}
              disabled={checking}
            >
              {checking ? <div className="spinner spinner-sm" /> : 'Сохранить и проверить /health'}
            </button>

            {healthResult ? (
              <div className={`alert ${healthResult.ok ? 'alert-success' : 'alert-danger'}`}>
                {healthResult.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                <span>{healthResult.message}</span>
              </div>
            ) : null}
          </section>

          <section className="settings-card">
            <div className="section-label">ОБЕЗЛИЧЕННАЯ ТЕЛЕМЕТРИЯ НИР (152-ФЗ)</div>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Записываются только тайминги (мс), HTTP-статусы, вердикты и счётчики категорий ПДн —
              без текстов вопросов, ответов, ФИО и содержимого файлов.
            </p>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void handleExportTelemetry()}
                disabled={telemetryCount === 0}
              >
                <Download size={15} />
                <span>Экспорт JSON ({telemetryCount})</span>
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  clearTelemetryEvents();
                  setTelemetryCount(0);
                }}
                disabled={telemetryCount === 0}
              >
                <Trash2 size={15} />
                <span>Очистить</span>
              </button>
            </div>
          </section>

          <button type="button" className="logout-btn" onClick={() => void logout()}>
            <LogOut size={18} />
            <span>Выйти из аккаунта</span>
          </button>
        </div>
      </div>
    </div>
  );
}
