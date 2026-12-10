import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { hapticLight } from './haptics';

export interface UseSwipeCardOptions {
  enabled?: boolean;
  threshold?: number;
  maxRotationDeg?: number;
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
}

export interface UseSwipeCardResult {
  dx: number;
  isDragging: boolean;
  swipeDirection: 'left' | 'right' | null;
  swipeProgress: number;
  cardStyle: CSSProperties;
  shouldSuppressClick: () => boolean;
  handlers: {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
  };
}

/**
 * Lightweight pointer-based horizontal swipe gesture hook for flashcards.
 * Preserves vertical scrolling until horizontal intent is clear.
 */
export function useSwipeCard({
  enabled = true,
  threshold = 84,
  maxRotationDeg = 8,
  onSwipeLeft,
  onSwipeRight,
}: UseSwipeCardOptions): UseSwipeCardResult {
  const [dx, setDx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [flyingOut, setFlyingOut] = useState<'left' | 'right' | null>(null);

  const pointerIdRef = useRef<number | null>(null);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const axisLockRef = useRef<'x' | 'y' | null>(null);
  const suppressClickRef = useRef(false);
  const flyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (flyTimerRef.current !== null) {
        window.clearTimeout(flyTimerRef.current);
      }
    };
  }, []);

  const resetGesture = useCallback(() => {
    pointerIdRef.current = null;
    axisLockRef.current = null;
    setIsDragging(false);
    setDx(0);
  }, []);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || flyingOut) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, textarea, select')) return;

      pointerIdRef.current = e.pointerId;
      startXRef.current = e.clientX;
      startYRef.current = e.clientY;
      axisLockRef.current = null;
      suppressClickRef.current = false;
    },
    [enabled, flyingOut],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || flyingOut || pointerIdRef.current !== e.pointerId) return;
      const deltaX = e.clientX - startXRef.current;
      const deltaY = e.clientY - startYRef.current;

      if (axisLockRef.current === null) {
        if (Math.abs(deltaX) < 8 && Math.abs(deltaY) < 8) return;
        if (Math.abs(deltaY) > Math.abs(deltaX) * 1.1) {
          axisLockRef.current = 'y';
          return;
        }
        axisLockRef.current = 'x';
        suppressClickRef.current = true;
        setIsDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unsupported
        }
      }

      if (axisLockRef.current === 'x') {
        setDx(deltaX);
      }
    },
    [enabled, flyingOut],
  );

  const finishPointer = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (pointerIdRef.current !== e.pointerId) return;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }

      const wasHorizontal = axisLockRef.current === 'x';
      const finalDx = wasHorizontal ? e.clientX - startXRef.current : 0;
      pointerIdRef.current = null;
      axisLockRef.current = null;
      setIsDragging(false);

      if (!wasHorizontal) {
        setDx(0);
        return;
      }

      if (Math.abs(finalDx) >= threshold) {
        const dir: 'left' | 'right' = finalDx > 0 ? 'right' : 'left';
        void hapticLight();
        setFlyingOut(dir);
        setDx(dir === 'right' ? 360 : -360);
        if (flyTimerRef.current !== null) {
          window.clearTimeout(flyTimerRef.current);
        }
        flyTimerRef.current = window.setTimeout(() => {
          setFlyingOut(null);
          setDx(0);
          if (dir === 'right') {
            onSwipeRight?.();
          } else {
            onSwipeLeft?.();
          }
        }, 180);
      } else {
        setDx(0);
      }
    },
    [onSwipeLeft, onSwipeRight, threshold],
  );

  const shouldSuppressClick = useCallback(() => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return true;
    }
    return false;
  }, []);

  const swipeDirection: 'left' | 'right' | null =
    dx > 12 ? 'right' : dx < -12 ? 'left' : null;
  const swipeProgress = Math.min(1, Math.abs(dx) / threshold);
  const rotation = Math.max(-maxRotationDeg, Math.min(maxRotationDeg, dx * 0.045));

  const cardStyle: CSSProperties = {
    touchAction: 'pan-y',
    transform: `translate3d(${dx}px, 0, 0) rotate(${rotation.toFixed(2)}deg)`,
    opacity: flyingOut ? 0 : 1 - swipeProgress * 0.12,
    transition: isDragging
      ? 'none'
      : flyingOut
        ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out'
        : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out',
  };

  return {
    dx,
    isDragging,
    swipeDirection,
    swipeProgress,
    cardStyle,
    shouldSuppressClick,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finishPointer,
      onPointerCancel: resetGesture,
    },
  };
}
