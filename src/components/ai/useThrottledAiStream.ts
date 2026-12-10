import { useCallback, useEffect, useRef, useState } from 'react';
import type { AiStreamStage } from '../../utils/aiClient';

const STREAM_THROTTLE_MS = 55;

export function useThrottledAiStream() {
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [streamingReasoning, setStreamingReasoning] = useState('');
  const [streamStage, setStreamStage] = useState<AiStreamStage | null>(null);
  const [streamStartedAt, setStreamStartedAt] = useState<number | null>(null);

  const pendingContentRef = useRef<string | null>(null);
  const pendingReasoningRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastFlushAtRef = useRef<number>(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const flushStream = useCallback(() => {
    clearTimer();
    if (pendingContentRef.current !== null) {
      setStreamingContent(pendingContentRef.current);
      pendingContentRef.current = null;
    }
    if (pendingReasoningRef.current !== null) {
      setStreamingReasoning(pendingReasoningRef.current);
      pendingReasoningRef.current = null;
    }
    lastFlushAtRef.current = Date.now();
  }, [clearTimer]);

  const scheduleFlush = useCallback(() => {
    const elapsed = Date.now() - lastFlushAtRef.current;
    if (elapsed >= STREAM_THROTTLE_MS) {
      flushStream();
      return;
    }
    if (timerRef.current === null) {
      timerRef.current = window.setTimeout(() => {
        flushStream();
      }, STREAM_THROTTLE_MS - elapsed);
    }
  }, [flushStream]);

  const updateStreamingContent = useCallback(
    (acc: string) => {
      pendingContentRef.current = acc;
      scheduleFlush();
    },
    [scheduleFlush],
  );

  const updateStreamingReasoning = useCallback(
    (accR: string) => {
      pendingReasoningRef.current = accR;
      scheduleFlush();
    },
    [scheduleFlush],
  );

  const beginStream = useCallback(() => {
    clearTimer();
    pendingContentRef.current = null;
    pendingReasoningRef.current = null;
    lastFlushAtRef.current = 0;
    setIsStreaming(true);
    setStreamingContent('');
    setStreamingReasoning('');
    setStreamStage('connecting');
    setStreamStartedAt(Date.now());
  }, [clearTimer]);

  const endStream = useCallback(() => {
    flushStream();
    setIsStreaming(false);
    setStreamingContent('');
    setStreamingReasoning('');
    setStreamStage(null);
    setStreamStartedAt(null);
  }, [flushStream]);

  useEffect(() => {
    return () => {
      clearTimer();
    };
  }, [clearTimer]);

  return {
    isStreaming,
    streamingContent,
    streamingReasoning,
    streamStage,
    streamStartedAt,
    setStreamStage,
    beginStream,
    endStream,
    flushStream,
    updateStreamingContent,
    updateStreamingReasoning,
  };
}
