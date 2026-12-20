import type { TokenPair } from '../types/api';

const SETTINGS_KEY = 'yourist_windows_settings_v1';
const THEME_KEY = 'yourist_windows_theme_v1';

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

let ramTokens: TokenPair | null = null;

/**
 * В Windows-приложении (Electron) токены шифруются через системный Windows DPAPI (safeStorage).
 * При запуске вне Electron (в браузерном предпросмотре) остаются только в RAM.
 */
export async function saveTokens(tokens: TokenPair | null): Promise<void> {
  ramTokens = tokens;
  const bridge = typeof window !== 'undefined' ? window.youristDesktop : undefined;
  if (bridge) {
    try {
      await bridge.saveTokens(tokens ? JSON.stringify(tokens) : null);
    } catch {
      // fallback in RAM
    }
  }
}

export async function loadTokens(): Promise<TokenPair | null> {
  const bridge = typeof window !== 'undefined' ? window.youristDesktop : undefined;
  if (bridge) {
    try {
      const raw = await bridge.loadTokens();
      if (raw) {
        ramTokens = JSON.parse(raw) as TokenPair;
        return ramTokens;
      }
    } catch {
      return ramTokens;
    }
  }
  return ramTokens;
}

export function saveSettings(settings: StoredSettings): void {
  try {
    globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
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
