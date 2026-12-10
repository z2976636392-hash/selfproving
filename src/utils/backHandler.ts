import { useEffect, useRef } from 'react';

type BackCallback = () => boolean | void;

interface BackEntry {
  id: number;
  callback: BackCallback;
}

let nextId = 1;
const stack: BackEntry[] = [];

export function registerBackHandler(callback: BackCallback): () => void {
  const id = nextId++;
  stack.push({ id, callback });
  return () => {
    const idx = stack.findIndex((item) => item.id === id);
    if (idx >= 0) {
      stack.splice(idx, 1);
    }
  };
}

/**
 * Runs registered LIFO back handlers from newest to oldest.
 * Return `false` from a handler to pass control down to the next handler.
 */
export function dispatchBackAction(): boolean {
  for (let i = stack.length - 1; i >= 0; i--) {
    const handled = stack[i].callback();
    if (handled !== false) {
      return true;
    }
  }
  return false;
}

export function clearBackHandlersForTest(): void {
  stack.length = 0;
}

/**
 * Registers a back-button handler while `enabled` is true.
 * Handlers execute in LIFO order so nested drawers/modals close before parent views.
 */
export function useBackHandler(enabled: boolean, onBack: BackCallback): void {
  const callbackRef = useRef(onBack);
  callbackRef.current = onBack;

  useEffect(() => {
    if (!enabled) return;
    return registerBackHandler(() => callbackRef.current());
  }, [enabled]);
}
