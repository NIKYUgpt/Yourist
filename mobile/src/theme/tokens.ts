import { Platform } from 'react-native';

export type ThemeMode = 'light' | 'dark';

export interface ThemePalette {
  mode: ThemeMode;
  bg: string;
  surface: string;
  surfaceAlt: string;
  surfaceElevated: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  gold: string;
  goldSoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  userBubbleBg: string;
  userBubbleText: string;
  codexBg: string;
  codexBorder: string;
  overlay: string;
  mentionColors: Array<{ bg: string; border: string; text: string }>;
}

/**
 * Тема «Цифровой кодекс» (Editorial LegalTech):
 * — Светлая: тёплая бумажная подложка, графит и благородный юридический индиго.
 * — Тёмная («Private Vault»): глубокий сланец и приглушённое золото/сапфир.
 */
export const LIGHT_PALETTE: ThemePalette = {
  mode: 'light',
  bg: '#F7F6F2',
  surface: '#FFFFFF',
  surfaceAlt: '#F0EEE7',
  surfaceElevated: '#FFFFFF',
  border: '#E5E2D9',
  borderStrong: '#CFCAB9',
  text: '#151922',
  textSecondary: '#434B59',
  textMuted: '#757D8C',
  accent: '#1B3A5C',
  accentSoft: '#E9EFF6',
  accentText: '#FFFFFF',
  gold: '#9B7228',
  goldSoft: '#FBF4E4',
  success: '#1D7447',
  successSoft: '#E8F6EE',
  warning: '#B86B00',
  warningSoft: '#FEF4E4',
  danger: '#B42318',
  dangerSoft: '#FEECEB',
  userBubbleBg: '#1B3A5C',
  userBubbleText: '#FFFFFF',
  codexBg: '#FAF8F3',
  codexBorder: '#DDD7C7',
  overlay: 'rgba(17, 23, 34, 0.48)',
  mentionColors: [
    { bg: '#E3EEFB', border: '#5A8CC4', text: '#163554' },
    { bg: '#FBEBD6', border: '#C9892B', text: '#6D440A' },
    { bg: '#E5F5EC', border: '#3E9B6B', text: '#164E31' },
    { bg: '#F5E8F9', border: '#9E61B8', text: '#4F2462' },
  ],
};

export const DARK_PALETTE: ThemePalette = {
  mode: 'dark',
  bg: '#0E131B',
  surface: '#161D28',
  surfaceAlt: '#1D2634',
  surfaceElevated: '#212B3B',
  border: '#273244',
  borderStrong: '#38465E',
  text: '#F2F4F8',
  textSecondary: '#B7C0CF',
  textMuted: '#7E8A9E',
  accent: '#5B92D6',
  accentSoft: '#192B42',
  accentText: '#0A1019',
  gold: '#D5AE64',
  goldSoft: '#2C2518',
  success: '#3CC07A',
  successSoft: '#132C20',
  warning: '#F0A93B',
  warningSoft: '#2E2311',
  danger: '#F26B63',
  dangerSoft: '#331919',
  userBubbleBg: '#234268',
  userBubbleText: '#F4F7FB',
  codexBg: '#131A24',
  codexBorder: '#2B3649',
  overlay: 'rgba(4, 7, 12, 0.72)',
  mentionColors: [
    { bg: '#1B3250', border: '#5B92D6', text: '#BFE0FF' },
    { bg: '#352814', border: '#D5AE64', text: '#F9DC9E' },
    { bg: '#163325', border: '#3CC07A', text: '#B3F0CE' },
    { bg: '#2F1D3A', border: '#B97FD6', text: '#E7C8F7' },
  ],
};

export const FONTS = {
  sans: Platform.select({
    ios: 'System',
    android: 'sans-serif',
    default: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  }),
  serif: Platform.select({
    ios: 'Georgia',
    android: 'serif',
    default: 'Georgia, "Times New Roman", serif',
  }),
  mono: Platform.select({
    ios: 'Menlo',
    android: 'monospace',
    default: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  }),
};

export const RADII = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 20,
  pill: 999,
};
