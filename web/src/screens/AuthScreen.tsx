import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Moon,
  Server,
  Sparkles,
  Sun,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { useApp } from '../state/AppContext';
import { useTheme } from '../theme/ThemeContext';

export function AuthScreen() {
  const { mode, toggleMode } = useTheme();
  const { settings, updateSettings, login, loginDemo, register, verifyEmail } = useApp();

  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // По 152-ФЗ (ст. 9) согласие на обработку ПДн не должно быть проставлено по умолчанию
  const [pdConsent, setPdConsent] = useState(false);
  const [verifyToken, setVerifyToken] = useState('');
  const [showVerify, setShowVerify] = useState(false);
  const [showServerUrl, setShowServerUrl] = useState(false);
  const [apiUrlDraft, setApiUrlDraft] = useState(settings.apiBaseUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (!email.trim() || !password) {
      setError('Укажите email и пароль.');
      return;
    }
    if (tab === 'register' && !pdConsent) {
      setError('Для регистрации необходимо согласие на обработку ПДн (ст. 9 152-ФЗ).');
      return;
    }

    setBusy(true);
    try {
      if (!settings.useMock && apiUrlDraft.trim() !== settings.apiBaseUrl) {
        updateSettings({ apiBaseUrl: apiUrlDraft.trim() });
      }
      if (tab === 'login') {
        await login(email, password);
      } else {
        await register(email, password, pdConsent);
        if (!settings.useMock) {
          setShowVerify(true);
          setInfo(
            'Аккаунт создан. Вставьте токен подтверждения из письма (в dev-режиме — из логов api).',
          );
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выполнить вход');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
    if (!verifyToken.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await verifyEmail(verifyToken);
      setShowVerify(false);
      setTab('login');
      setInfo('Email подтверждён. Теперь можно войти.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка подтверждения email');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <header className="auth-topbar">
        <div className="env-pill">
          <span
            className="env-dot"
            style={{ background: settings.useMock ? 'var(--gold)' : 'var(--success)' }}
          />
          <span>{settings.useMock ? 'Демо-режим (моки ТК РФ)' : 'Живой сервер API'}</span>
        </div>

        <button
          type="button"
          className="icon-btn"
          onClick={toggleMode}
          aria-label="Переключить тему"
          title={mode === 'light' ? 'Тёмная тема' : 'Светлая тема'}
        >
          {mode === 'light' ? <Moon size={18} /> : <Sun size={18} />}
        </button>
      </header>

      <main className="auth-main">
        <div className="auth-container">
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 4 }}>
            <BrandMark
              size="lg"
              subtitle="Правовой анализ по актуальным редакциям ТК РФ с проверкой ссылок и защитой 152-ФЗ"
            />
          </div>

          <button type="button" className="demo-banner" onClick={loginDemo}>
            <div className="demo-icon">
              <Sparkles size={20} />
            </div>
            <div style={{ flex: 1 }}>
              <div className="demo-title">Открыть интерактивное демо</div>
              <div className="demo-sub">
                Без запуска Docker: чат, голос, фото, 409-уточнение и кодекс ТК РФ
              </div>
            </div>
            <ArrowRight size={18} color="var(--gold)" />
          </button>

          <form className="auth-card" onSubmit={(e) => void handleSubmit(e)}>
            <div className="tabs">
              <button
                type="button"
                className={`tab-btn ${tab === 'login' ? 'active' : ''}`}
                onClick={() => {
                  setTab('login');
                  setError(null);
                }}
              >
                Вход
              </button>
              <button
                type="button"
                className={`tab-btn ${tab === 'register' ? 'active' : ''}`}
                onClick={() => {
                  setTab('register');
                  setError(null);
                }}
              >
                Регистрация
              </button>
            </div>

            <div className="field">
              <label htmlFor="auth-email">Email</label>
              <input
                id="auth-email"
                type="email"
                className="text-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                autoComplete="email"
              />
            </div>

            <div className="field">
              <label htmlFor="auth-password">Пароль</label>
              <input
                id="auth-password"
                type="password"
                className="text-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Минимум 8 символов"
                autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
              />
            </div>

            {tab === 'register' ? (
              <label className="consent-row">
                <input
                  type="checkbox"
                  checked={pdConsent}
                  onChange={(e) => setPdConsent(e.target.checked)}
                />
                <span>
                  Даю согласие на обработку персональных данных в соответствии со ст. 9 152-ФЗ
                  (вопросы обезличиваются до обращения к ИИ).
                </span>
              </label>
            ) : null}

            {error ? (
              <div className="alert alert-danger">
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            ) : null}

            {info ? (
              <div className="alert alert-success">
                <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                <span>{info}</span>
              </div>
            ) : null}

            {showVerify ? (
              <div className="field">
                <label htmlFor="verify-token">Токен подтверждения email</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="verify-token"
                    className="text-input"
                    value={verifyToken}
                    onChange={(e) => setVerifyToken(e.target.value)}
                    placeholder="Вставьте токен"
                  />
                  <button type="button" className="primary-btn" onClick={() => void handleVerify()}>
                    ОК
                  </button>
                </div>
              </div>
            ) : null}

            <button type="submit" className="primary-btn" disabled={busy}>
              {busy ? (
                <div className="spinner spinner-sm" />
              ) : tab === 'login' ? (
                'Войти в Yourist'
              ) : (
                'Создать аккаунт'
              )}
            </button>

            <button
              type="button"
              className="server-toggle"
              onClick={() => setShowServerUrl((v) => !v)}
            >
              <Server size={15} />
              <span style={{ flex: 1 }}>Подключение к своему серверу Yourist</span>
              {showServerUrl ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>

            {showServerUrl ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="mode-chips">
                  <button
                    type="button"
                    className={`mode-chip ${settings.useMock ? 'active' : ''}`}
                    onClick={() => updateSettings({ useMock: true })}
                  >
                    Демо (Mock)
                  </button>
                  <button
                    type="button"
                    className={`mode-chip ${!settings.useMock ? 'active' : ''}`}
                    onClick={() => updateSettings({ useMock: false })}
                  >
                    Живой API
                  </button>
                </div>

                {!settings.useMock ? (
                  <input
                    className="text-input"
                    value={apiUrlDraft}
                    onChange={(e) => setApiUrlDraft(e.target.value)}
                    placeholder="http://127.0.0.1:8000"
                  />
                ) : null}
              </div>
            ) : null}
          </form>
        </div>
      </main>
    </div>
  );
}
