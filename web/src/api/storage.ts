import type { TokenPair } from '../types/api';

const SETTINGS_KEY = 'yourist_web_settings_v1';
const THEME_KEY = 'yourist_web_theme_v1';

export interface StoredSettings {
  useMock: boolean;
  apiBaseUrl: string;
  corpusBaseUrl: string;
}

export const DEFAULT_SETTINGS: StoredSettings = {
  useMock: true,
  apiBaseUrl: 'http://127.0.0.1:8000',
  corpusBaseUrl: 'http://127.0.0.1:8001',
};

// 152-ФЗ: JWT токены в браузере хранятся только в оперативной памяти (RAM)
let ramTokens: TokenPair | null = null;

export function saveTokens(tokens: TokenPair | null): void {
  ramTokens = tokens;
}

export function loadTokens(): TokenPair | null {
  return ramTokens;
}

export function saveSettings(settings: StoredSettings): void {
  try {
    globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore privacy mode / quota
  }
}

export function loadSettings(): StoredSettings {
  try {
    const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<StoredSettings>) };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_SETTINGS };
}

export function loadThemeMode(): 'light' | 'dark' {
  try {
    const raw = globalThis.localStorage?.getItem(THEME_KEY);
    if (raw === 'dark' || raw === 'light') return raw;
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function saveThemeMode(mode: 'light' | 'dark'): void {
  try {
    globalThis.localStorage?.setItem(THEME_KEY, mode);
  } catch {
    // ignore
  }
}
