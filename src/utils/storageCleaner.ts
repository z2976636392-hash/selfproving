import type { KaoyanDatabase } from '../db/database';
import type { ChatMessage, MistakeItem } from '../types/models';

export interface StorageFootprintStats {
  totalBytes: number;
  mistakeImageBytes: number;
  mistakeImageCount: number;
  chatImageBytes: number;
  chatImageCount: number;
  oldChatImageBytes: number;
  oldChatImageCount: number;
  docTextBytes: number;
  otherDataBytes: number;
  oversizedImageCount: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const OVERSIZED_DATA_URL_BYTES = 140 * 1024;

function utf8Bytes(str: string | undefined): number {
  if (!str) return 0;
  return new TextEncoder().encode(str).length;
}

export function computeStorageFootprint(params: {
  mistakes: MistakeItem[];
  chatMessages: ChatMessage[];
  now?: number;
  olderThanDays?: number;
  oversizedThresholdBytes?: number;
}): StorageFootprintStats {
  const now = params.now ?? Date.now();
  const cutoff = now - (params.olderThanDays ?? 30) * DAY_MS;
  const threshold = params.oversizedThresholdBytes ?? OVERSIZED_DATA_URL_BYTES;

  let mistakeImageBytes = 0;
  let mistakeImageCount = 0;
  let chatImageBytes = 0;
  let chatImageCount = 0;
  let oldChatImageBytes = 0;
  let oldChatImageCount = 0;
  let docTextBytes = 0;
  let otherDataBytes = 0;
  let oversizedImageCount = 0;

  for (const m of params.mistakes) {
    otherDataBytes += utf8Bytes(m.title) + utf8Bytes(m.questionText) + utf8Bytes(m.answerNote) + 120;
    if (m.imageDataUrl) {
      const sz = utf8Bytes(m.imageDataUrl);
      mistakeImageBytes += sz;
      mistakeImageCount++;
      if (sz > threshold) oversizedImageCount++;
    }
  }

  for (const msg of params.chatMessages) {
    otherDataBytes += utf8Bytes(msg.content) + utf8Bytes(msg.reasoning) + 96;
    const seenUrls = new Set<string>();
    const addChatImg = (url: string | undefined) => {
      if (!url || seenUrls.has(url)) return;
      seenUrls.add(url);
      const sz = utf8Bytes(url);
      chatImageBytes += sz;
      chatImageCount++;
      if (sz > threshold) oversizedImageCount++;
      if (msg.createdAt < cutoff) {
        oldChatImageBytes += sz;
        oldChatImageCount++;
      }
    };

    addChatImg(msg.imageDataUrl);
    for (const att of msg.attachments ?? []) {
      if (att.kind === 'image') {
        addChatImg(att.dataUrl);
      } else if (att.extractedText) {
        docTextBytes += utf8Bytes(att.extractedText);
      }
    }
  }

  const totalBytes =
    mistakeImageBytes + chatImageBytes + docTextBytes + otherDataBytes;

  return {
    totalBytes,
    mistakeImageBytes,
    mistakeImageCount,
    chatImageBytes,
    chatImageCount,
    oldChatImageBytes,
    oldChatImageCount,
    docTextBytes,
    otherDataBytes,
    oversizedImageCount,
  };
}

export async function pruneChatImages(
  database: KaoyanDatabase,
  options: { olderThanDays?: number; now?: number } = {},
): Promise<{ updatedMessages: number; freedBytes: number }> {
  const olderThanDays = options.olderThanDays ?? 30;
  const now = options.now ?? Date.now();
  const cutoff = olderThanDays <= 0 ? Number.POSITIVE_INFINITY : now - olderThanDays * DAY_MS;

  const allMessages = await database.chatMessages.toArray();
  const updates: Array<{ id: string; next: ChatMessage }> = [];
  let freedBytes = 0;

  for (const msg of allMessages) {
    if (msg.createdAt >= cutoff) continue;
    let msgFreed = 0;
    let changed = false;

    let nextImageDataUrl = msg.imageDataUrl;
    if (nextImageDataUrl) {
      msgFreed += utf8Bytes(nextImageDataUrl);
      nextImageDataUrl = undefined;
      changed = true;
    }

    const nextAttachments = msg.attachments?.map((att) => {
      if (att.kind === 'image' && att.dataUrl) {
        msgFreed += utf8Bytes(att.dataUrl);
        changed = true;
        return { ...att, dataUrl: undefined };
      }
      return att;
    });

    if (changed) {
      freedBytes += msgFreed;
      updates.push({
        id: msg.id,
        next: {
          ...msg,
          imageDataUrl: nextImageDataUrl,
          attachments: nextAttachments,
        },
      });
    }
  }

  if (updates.length > 0) {
    await database.chatMessages.bulkPut(updates.map((u) => u.next));
  }

  return { updatedMessages: updates.length, freedBytes };
}

export async function compressOversizedStoredImages(
  database: KaoyanDatabase,
  compressor: (dataUrl: string, maxWidth: number, quality: number) => Promise<string>,
  options: {
    thresholdBytes?: number;
    maxWidth?: number;
    quality?: number;
  } = {},
): Promise<{ compressedCount: number; savedBytes: number }> {
  const thresholdBytes = options.thresholdBytes ?? OVERSIZED_DATA_URL_BYTES;
  const maxWidth = options.maxWidth ?? 880;
  const quality = options.quality ?? 0.62;

  let compressedCount = 0;
  let savedBytes = 0;

  const mistakes = await database.mistakes.toArray();
  const updatedMistakes: MistakeItem[] = [];
  for (const m of mistakes) {
    if (!m.imageDataUrl) continue;
    const before = utf8Bytes(m.imageDataUrl);
    if (before <= thresholdBytes) continue;
    try {
      const nextUrl = await compressor(m.imageDataUrl, maxWidth, quality);
      const after = utf8Bytes(nextUrl);
      if (after > 0 && after < before) {
        savedBytes += before - after;
        compressedCount++;
        updatedMistakes.push({ ...m, imageDataUrl: nextUrl });
      }
    } catch {
      // Skip corrupt image without breaking batch
    }
  }
  if (updatedMistakes.length > 0) {
    await database.mistakes.bulkPut(updatedMistakes);
  }

  const messages = await database.chatMessages.toArray();
  const updatedMessages: ChatMessage[] = [];
  for (const msg of messages) {
    let changed = false;
    let nextImg = msg.imageDataUrl;
    if (nextImg && utf8Bytes(nextImg) > thresholdBytes) {
      const before = utf8Bytes(nextImg);
      try {
        const compressed = await compressor(nextImg, maxWidth, quality);
        const after = utf8Bytes(compressed);
        if (after > 0 && after < before) {
          savedBytes += before - after;
          compressedCount++;
          nextImg = compressed;
          changed = true;
        }
      } catch {
        // Ignore single failure
      }
    }

    let nextAtts = msg.attachments;
    if (nextAtts && nextAtts.length > 0) {
      const rebuilt = [];
      for (const att of nextAtts) {
        if (att.kind === 'image' && att.dataUrl && utf8Bytes(att.dataUrl) > thresholdBytes) {
          const before = utf8Bytes(att.dataUrl);
          try {
            const compressed = await compressor(att.dataUrl, maxWidth, quality);
            const after = utf8Bytes(compressed);
            if (after > 0 && after < before) {
              savedBytes += before - after;
              compressedCount++;
              changed = true;
              rebuilt.push({ ...att, dataUrl: compressed });
              continue;
            }
          } catch {
            // Keep original on error
          }
        }
        rebuilt.push(att);
      }
      nextAtts = rebuilt;
    }

    if (changed) {
      updatedMessages.push({
        ...msg,
        imageDataUrl: nextImg,
        attachments: nextAtts,
      });
    }
  }
  if (updatedMessages.length > 0) {
    await database.chatMessages.bulkPut(updatedMessages);
  }

  return { compressedCount, savedBytes };
}
