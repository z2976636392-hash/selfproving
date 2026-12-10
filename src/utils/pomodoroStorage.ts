export interface PersistedPomodoroState {
  isRunning: boolean;
  presetMinutes: number;
  focusSubjectId: string;
  endAt: number | null;
  pausedRemainingSeconds: number;
}

export interface PersistedStopwatchState {
  isRunning: boolean;
  focusSubjectId: string;
  startedAt: number | null;
  accumulatedSeconds: number;
}

const STOPWATCH_STORAGE_KEY = 'selfproving_stopwatch_v2';

export function computeRemainingSeconds(
  state: Pick<PersistedPomodoroState, 'isRunning' | 'endAt' | 'pausedRemainingSeconds'>,
  now = Date.now(),
): number {
  if (!state.isRunning || !state.endAt) {
    return Math.max(0, Math.round(state.pausedRemainingSeconds));
  }
  return Math.max(0, Math.ceil((state.endAt - now) / 1000));
}

export function computeElapsedSeconds(
  state: Pick<PersistedStopwatchState, 'isRunning' | 'startedAt' | 'accumulatedSeconds'>,
  now = Date.now(),
): number {
  const base = Math.max(0, Math.floor(state.accumulatedSeconds));
  if (!state.isRunning || !state.startedAt) {
    return base;
  }
  return base + Math.max(0, Math.floor((now - state.startedAt) / 1000));
}

export function formatStopwatchClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function loadStopwatchState(defaultSubjectId: string): PersistedStopwatchState {
  const fallback: PersistedStopwatchState = {
    isRunning: false,
    focusSubjectId: defaultSubjectId,
    startedAt: null,
    accumulatedSeconds: 0,
  };
  try {
    const raw = window.localStorage.getItem(STOPWATCH_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedStopwatchState>;
    return {
      isRunning: Boolean(parsed.isRunning),
      focusSubjectId:
        typeof parsed.focusSubjectId === 'string' && parsed.focusSubjectId
          ? parsed.focusSubjectId
          : defaultSubjectId,
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : null,
      accumulatedSeconds:
        typeof parsed.accumulatedSeconds === 'number' && parsed.accumulatedSeconds >= 0
          ? Math.floor(parsed.accumulatedSeconds)
          : 0,
    };
  } catch {
    return fallback;
  }
}

export function saveStopwatchState(state: PersistedStopwatchState): void {
  try {
    window.localStorage.setItem(STOPWATCH_STORAGE_KEY, JSON.stringify(state));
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
