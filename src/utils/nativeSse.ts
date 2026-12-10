import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface NativeSsePlugin {
  startStream(options: {
    streamId: string;
    url: string;
    headers: Record<string, string>;
    body: string;
  }): Promise<void>;
  abortStream(options: { streamId: string }): Promise<void>;
  addListener(
    eventName: 'sseChunk',
    listenerFunc: (event: { streamId: string; chunk: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'sseDone',
    listenerFunc: (event: { streamId: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'sseError',
    listenerFunc: (event: { streamId: string; status?: number; message?: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeSse = registerPlugin<NativeSsePlugin>('NativeSse');

let streamSeq = 0;

export function isNativeSseAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeSse');
  } catch {
    return false;
  }
}

export async function streamViaNativeSse(params: {
  url: string;
  headers: Record<string, string>;
  body: string;
  signal?: AbortSignal;
  onChunk: (chunk: string) => void;
}): Promise<void> {
  if (params.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const streamId = `sse-${Date.now()}-${++streamSeq}`;
  const listeners: PluginListenerHandle[] = [];
  let settled = false;
  let onAbort: (() => void) | null = null;

  const cleanup = async () => {
    if (onAbort && params.signal) {
      params.signal.removeEventListener('abort', onAbort);
      onAbort = null;
    }
    await Promise.all(
      listeners.map((handle) => handle.remove().catch(() => undefined)),
    );
    listeners.length = 0;
  };

  try {
    await new Promise<void>((resolve, reject) => {
      const finishResolve = () => {
        if (settled) return;
        settled = true;
        resolve();
      };

      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      onAbort = () => {
        void NativeSse.abortStream({ streamId }).catch(() => undefined);
        finishReject(new DOMException('Aborted', 'AbortError'));
      };
      if (params.signal) {
        params.signal.addEventListener('abort', onAbort, { once: true });
      }

      void (async () => {
        try {
          const chunkHandle = await NativeSse.addListener('sseChunk', (event) => {
            if (event.streamId === streamId && typeof event.chunk === 'string') {
              params.onChunk(event.chunk);
            }
          });
          listeners.push(chunkHandle);

          const doneHandle = await NativeSse.addListener('sseDone', (event) => {
            if (event.streamId === streamId) {
              finishResolve();
            }
          });
          listeners.push(doneHandle);

          const errHandle = await NativeSse.addListener('sseError', (event) => {
            if (event.streamId !== streamId) return;
            const status = event.status ?? 0;
            const detail = event.message || '原生流式请求失败';
            const msg = status > 0 ? `接口返回错误（HTTP ${status}）：${detail}` : detail;
            finishReject(new Error(msg));
          });
          listeners.push(errHandle);

          if (params.signal?.aborted) {
            onAbort?.();
            return;
          }

          await NativeSse.startStream({
            streamId,
            url: params.url,
            headers: params.headers,
            body: params.body,
          });
        } catch (err) {
          finishReject(err instanceof Error ? err : new Error(String(err)));
        }
      })();
    });
  } finally {
    await cleanup();
  }
}
