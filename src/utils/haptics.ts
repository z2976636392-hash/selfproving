import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

function canUseHaptics(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Haptics');
  } catch {
    return false;
  }
}

export async function hapticLight(): Promise<void> {
  if (!canUseHaptics()) return;
  try {
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    // Ignore on unsupported devices or older native shells
  }
}

export async function hapticSelection(): Promise<void> {
  if (!canUseHaptics()) return;
  try {
    await Haptics.selectionChanged();
  } catch {
    // Ignore on unsupported devices or older native shells
  }
}

export async function hapticSuccess(): Promise<void> {
  if (!canUseHaptics()) return;
  try {
    await Haptics.notification({ type: NotificationType.Success });
  } catch {
    // Ignore on unsupported devices or older native shells
  }
}
