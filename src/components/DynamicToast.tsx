import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { subscribeGlobalToast, type ToastPayload } from '../utils/toastBus';

export function DynamicToast() {
  const [toast, setToast] = useState<ToastPayload | null>(null);
  const [closing, setClosing] = useState(false);
  const hideTimerRef = useRef<number | null>(null);
  const clearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearTimers = () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
        clearTimerRef.current = null;
      }
    };

    const unsubscribe = subscribeGlobalToast((payload) => {
      clearTimers();
      setClosing(false);
      setToast(payload);

      hideTimerRef.current = window.setTimeout(() => {
        setClosing(true);
        clearTimerRef.current = window.setTimeout(() => {
          setToast(null);
          setClosing(false);
        }, 180);
      }, 2300);
    });

    return () => {
      unsubscribe();
      clearTimers();
    };
  }, []);

  if (!toast) return null;

  const Icon =
    toast.tone === 'success'
      ? CheckCircle2
      : toast.tone === 'error'
        ? AlertCircle
        : Info;

  const iconColor =
    toast.tone === 'success'
      ? 'text-emerald-400'
      : toast.tone === 'error'
        ? 'text-rose-400'
        : 'text-sky-400';

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed left-1/2 top-[calc(0.55rem+env(safe-area-inset-top,0px))] z-[90] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2"
    >
      <div
        key={toast.id}
        className={`dynamic-toast-pill flex items-center gap-2 rounded-full px-3.5 py-2 text-[12px] font-medium leading-snug ${
          closing ? 'animate-toast-out' : 'animate-toast-in'
        }`}
      >
        <Icon className={`h-3.5 w-3.5 shrink-0 ${iconColor}`} />
        <span className="truncate">{toast.message}</span>
      </div>
    </div>
  );
}
