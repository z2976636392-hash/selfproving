export type ToastTone = 'info' | 'success' | 'error';

export interface ToastPayload {
  id: number;
  message: string;
  tone: ToastTone;
}

type ToastListener = (payload: ToastPayload) => void;

let nextToastId = 1;
const listeners = new Set<ToastListener>();

export function showGlobalToast(message: string, tone: ToastTone = 'info'): void {
  const trimmed = message.trim();
  if (!trimmed) return;
  const payload: ToastPayload = {
    id: nextToastId++,
    message: trimmed,
    tone,
  };
  listeners.forEach((listener) => {
    try {
      listener(payload);
    } catch {
      // Ignore subscriber errors so one bad listener never breaks others
    }
  });
}

export function subscribeGlobalToast(listener: ToastListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearToastListenersForTest(): void {
  listeners.clear();
}
