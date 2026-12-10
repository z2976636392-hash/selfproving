import type { ThemeMode } from '../types/models';

export const THEME_MODE_OPTIONS: Array<{ value: ThemeMode; label: string }> = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '暖炭深色' },
  { value: 'system', label: '跟随系统' },
];

/**
 * Resolve whether dark theme should be active from user preference and OS setting.
 * Defaults to light mode when themeMode is undefined for backward compatibility.
 */
export function resolveThemeIsDark(
  themeMode: ThemeMode | undefined,
  systemPrefersDark: boolean,
): boolean {
  if (themeMode === 'dark') return true;
  if (themeMode === 'system') return systemPrefersDark;
  return false;
}
