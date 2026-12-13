/** Look-and-feel settings, shared by the side panel and the options page. */

import type { MessageKey } from './i18n';

export const THEME_MODES = ['system', 'light', 'dark'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const DENSITIES = ['normal', 'compact'] as const;
export type Density = (typeof DENSITIES)[number];

export const ACCENT_KEYS = ['blue', 'teal', 'green', 'orange', 'red', 'pink', 'purple', 'grey'] as const;
export type AccentKey = (typeof ACCENT_KEYS)[number];

export const ACCENTS: Record<AccentKey, { label: MessageKey; light: string; dark: string }> = {
  blue: { label: 'colorBlue', light: '#1a73e8', dark: '#8ab4f8' },
  teal: { label: 'colorTeal', light: '#007b83', dark: '#78d9ec' },
  green: { label: 'colorGreen', light: '#188038', dark: '#81c995' },
  orange: { label: 'colorOrange', light: '#c26401', dark: '#fcad70' },
  red: { label: 'colorRed', light: '#c5221f', dark: '#f28b82' },
  pink: { label: 'colorPink', light: '#b80672', dark: '#ff8bcb' },
  purple: { label: 'colorPurple', light: '#8430ce', dark: '#c58af9' },
  grey: { label: 'colorGrey', light: '#5f6368', dark: '#bdc1c6' },
};

export interface Appearance {
  theme: ThemeMode;
  accent: AccentKey;
  density: Density;
}

export const APPEARANCE_KEYS = ['theme', 'accent', 'density'] as const satisfies readonly (keyof Appearance)[];

export const DEFAULT_APPEARANCE: Readonly<Appearance> = { theme: 'system', accent: 'blue', density: 'normal' };

export const THEME_LABELS: Record<ThemeMode, MessageKey> = {
  system: 'themeSystem',
  light: 'themeLight',
  dark: 'themeDark',
};
export const DENSITY_LABELS: Record<Density, MessageKey> = { normal: 'densityNormal', compact: 'densityCompact' };

const STORAGE_KEY = 'appearance';

const isOneOf = <T extends string>(value: unknown, options: readonly T[]): value is T =>
  options.some((option) => option === value);

/** A property of an unknown stored value, or undefined. */
const field = (raw: unknown, key: string): unknown =>
  typeof raw === 'object' && raw !== null ? Reflect.get(raw, key) : undefined;

/** Read stored settings, falling back to the default for anything missing or unknown. */
export function parseAppearance(raw: unknown): Appearance {
  const theme = field(raw, 'theme');
  const accent = field(raw, 'accent');
  const density = field(raw, 'density');
  return {
    theme: isOneOf(theme, THEME_MODES) ? theme : DEFAULT_APPEARANCE.theme,
    accent: isOneOf(accent, ACCENT_KEYS) ? accent : DEFAULT_APPEARANCE.accent,
    density: isOneOf(density, DENSITIES) ? density : DEFAULT_APPEARANCE.density,
  };
}

/** Synced storage, so the look follows the user to other devices. */
export async function loadAppearance(): Promise<Appearance> {
  const stored = await chrome.storage.sync.get(STORAGE_KEY);
  return parseAppearance(stored[STORAGE_KEY]);
}

export async function saveAppearance(appearance: Appearance): Promise<void> {
  await chrome.storage.sync.set({ [STORAGE_KEY]: appearance });
}

export function applyAppearance(appearance: Appearance, root: HTMLElement = document.documentElement): void {
  if (appearance.theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = appearance.theme;
  root.dataset.density = appearance.density;
  const accent = ACCENTS[appearance.accent];
  root.style.setProperty('--accent', `light-dark(${accent.light}, ${accent.dark})`);
}

/** Apply the stored appearance now and whenever it changes (in any window). */
export async function initAppearance(onChange?: (appearance: Appearance) => void): Promise<Appearance> {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !(STORAGE_KEY in changes)) return;
    const next = parseAppearance(changes[STORAGE_KEY]?.newValue);
    applyAppearance(next);
    onChange?.(next);
  });
  const appearance = await loadAppearance();
  applyAppearance(appearance);
  return appearance;
}
