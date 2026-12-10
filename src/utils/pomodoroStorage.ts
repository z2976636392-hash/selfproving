export interface PersistedPomodoroState {
  isRunning: boolean;
  presetMinutes: number;
  focusSubjectId: string;
  endAt: number | null;
  pausedRemainingSeconds: number;
}

const STORAGE_KEY = 'selfproving_pomodoro_v1';

export function computeRemainingSeconds(
  state: Pick<PersistedPomodoroState, 'isRunning' | 'endAt' | 'pausedRemainingSeconds'>,
  now = Date.now(),
): number {
  if (!state.isRunning || !state.endAt) {
    return Math.max(0, Math.round(state.pausedRemainingSeconds));
  }
  return Math.max(0, Math.ceil((state.endAt - now) / 1000));
}

export function loadPomodoroState(
  defaultMinutes: number,
  defaultSubjectId: string,
): PersistedPomodoroState {
  const fallback: PersistedPomodoroState = {
    isRunning: false,
    presetMinutes: defaultMinutes,
    focusSubjectId: defaultSubjectId,
    endAt: null,
    pausedRemainingSeconds: defaultMinutes * 60,
  };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedPomodoroState>;
    const presetMinutes =
      typeof parsed.presetMinutes === 'number' && parsed.presetMinutes > 0
        ? parsed.presetMinutes
        : defaultMinutes;
    const pausedRemainingSeconds =
      typeof parsed.pausedRemainingSeconds === 'number' && parsed.pausedRemainingSeconds >= 0
        ? parsed.pausedRemainingSeconds
        : presetMinutes * 60;
    return {
      isRunning: Boolean(parsed.isRunning),
      presetMinutes,
      focusSubjectId:
        typeof parsed.focusSubjectId === 'string' && parsed.focusSubjectId
          ? parsed.focusSubjectId
          : defaultSubjectId,
      endAt: typeof parsed.endAt === 'number' ? parsed.endAt : null,
      pausedRemainingSeconds,
    };
  } catch {
    return fallback;
  }
}

export function savePomodoroState(state: PersistedPomodoroState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function triggerPomodoroCompleteAlert(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([180, 90, 220]);
    }
  } catch {
    // Ignore vibration unsupported errors
  }
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.46);
  } catch {
    // Ignore audio context autoplay restriction
  }
}
