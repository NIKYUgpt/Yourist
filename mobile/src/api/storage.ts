import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { TokenPair } from '../types/api';

const TOKENS_KEY = 'yourist_tokens_v1';
const SETTINGS_KEY = 'yourist_settings_v1';

export interface StoredSettings {
  useMock: boolean;
  apiBaseUrl: string;
  corpusBaseUrl: string;
}

export const DEFAULT_SETTINGS: StoredSettings = {
  useMock: true, // Демо-режим включён из коробки, чтобы сразу тестировать на телефоне
  apiBaseUrl: 'http://127.0.0.1:8000',
  corpusBaseUrl: 'http://127.0.0.1:8001',
};

// На Web токены не пишутся в localStorage (как и в референсном client/api.mjs)
let webMemoryTokens: TokenPair | null = null;
let webMemorySettings: StoredSettings = { ...DEFAULT_SETTINGS };

export async function saveTokens(tokens: TokenPair | null): Promise<void> {
  if (Platform.OS === 'web') {
    webMemoryTokens = tokens;
    return;
  }
  try {
    if (!tokens) {
      await SecureStore.deleteItemAsync(TOKENS_KEY);
    } else {
      await SecureStore.setItemAsync(TOKENS_KEY, JSON.stringify(tokens));
    }
  } catch {
    webMemoryTokens = tokens;
  }
}

export async function loadTokens(): Promise<TokenPair | null> {
  if (Platform.OS === 'web') {
    return webMemoryTokens;
  }
  try {
    const raw = await SecureStore.getItemAsync(TOKENS_KEY);
    return raw ? (JSON.parse(raw) as TokenPair) : null;
  } catch {
    return webMemoryTokens;
  }
}

export async function saveSettings(settings: StoredSettings): Promise<void> {
  webMemorySettings = settings;
  if (Platform.OS === 'web') {
    try {
      globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota / privacy mode
    }
    return;
  }
  try {
    await SecureStore.setItemAsync(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // fallback in memory
  }
}

export async function loadSettings(): Promise<StoredSettings> {
  if (Platform.OS === 'web') {
    try {
      const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
      if (raw) {
        return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<StoredSettings>) };
      }
    } catch {
      // ignore
    }
    return webMemorySettings;
  }
  try {
    const raw = await SecureStore.getItemAsync(SETTINGS_KEY);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<StoredSettings>) };
    }
  } catch {
    // ignore
  }
  return webMemorySettings;
}
