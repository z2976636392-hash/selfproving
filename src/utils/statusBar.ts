import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

export type StatusBarTheme = 'light' | 'dark';

const THEME_CONFIG: Record<StatusBarTheme, { color: string; style: Style }> = {
  light: { color: '#F6F6F3', style: Style.Light },
  dark: { color: '#141413', style: Style.Dark },
};

function canUseStatusBar(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('StatusBar');
  } catch {
    return false;
  }
}

export async function syncStatusBarTheme(theme: StatusBarTheme = 'light'): Promise<void> {
  const cfg = THEME_CONFIG[theme];
  if (typeof document !== 'undefined') {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', cfg.color);
    }
  }
  if (!canUseStatusBar()) return;
  try {
    await StatusBar.setStyle({ style: cfg.style });
    await StatusBar.setBackgroundColor({ color: cfg.color });
  } catch {
    // Ignore on platforms or older native shells where status bar styling is unavailable
  }
}
