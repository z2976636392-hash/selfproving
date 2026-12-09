import type { VocabBookId, VocabEntry, VocabUnitMeta } from '../types/models';

export interface VocabBookMeta {
  id: VocabBookId;
  name: string;
  desc: string;
  count: number;
}

export interface LoadedVocabDataset {
  total: number;
  books: VocabBookMeta[];
  units: VocabUnitMeta[];
  words: VocabEntry[];
}

export const VOCAB_BOOK_INFO: Record<VocabBookId, { name: string; desc: string }> = {
  core: { name: '必考词', desc: '26个Unit · 真题高频核心词' },
  basic: { name: '基础词', desc: '30个Unit · 大纲阅读写作基本盘' },
  simple: { name: '简单基础词', desc: '2个Unit · 快速过筛查漏补缺' },
  extra: { name: '超纲词', desc: '真题出现过的认知词' },
};

let cachedDataset: LoadedVocabDataset | null = null;
let loadPromise: Promise<LoadedVocabDataset> | null = null;

type RawHongbaoshuJson = {
  total: number;
  units: VocabUnitMeta[];
  words: Array<[string, VocabBookId, string, string, string]>;
};

export async function loadHongbaoshuVocab(): Promise<LoadedVocabDataset> {
  if (cachedDataset) return cachedDataset;
  if (!loadPromise) {
    loadPromise = import('../data/hongbaoshu.json').then((mod) => {
      const raw = (mod.default ?? mod) as RawHongbaoshuJson;
      const words: VocabEntry[] = raw.words.map(([id, book, unit, word, meaning]) => ({
        id,
        book,
        unit,
        word,
        meaning,
      }));
      const countByBook: Record<VocabBookId, number> = {
        core: 0,
        basic: 0,
        simple: 0,
        extra: 0,
      };
      for (const w of words) {
        countByBook[w.book] += 1;
      }
      const books: VocabBookMeta[] = (['core', 'basic', 'simple', 'extra'] as VocabBookId[]).map(
        (id) => ({
          id,
          name: VOCAB_BOOK_INFO[id].name,
          desc: VOCAB_BOOK_INFO[id].desc,
          count: countByBook[id],
        }),
      );
      cachedDataset = {
        total: words.length,
        books,
        units: raw.units,
        words,
      };
      return cachedDataset;
    });
  }
  return loadPromise;
}

export function buildQuizOptions(
  target: VocabEntry,
  allWords: VocabEntry[],
  optionCount = 4,
): VocabEntry[] {
  const result: VocabEntry[] = [target];
  const usedWords = new Set<string>([target.word.toLowerCase()]);
  const sameBookPool = allWords.filter((w) => w.book === target.book && w.id !== target.id);
  const sourcePool = sameBookPool.length >= optionCount ? sameBookPool : allWords;

  let attempts = 0;
  while (result.length < optionCount && attempts < 80 && sourcePool.length > 0) {
    attempts += 1;
    const candidate = sourcePool[Math.floor(Math.random() * sourcePool.length)];
    if (!candidate || usedWords.has(candidate.word.toLowerCase())) continue;
    usedWords.add(candidate.word.toLowerCase());
    result.push(candidate);
  }

  // Fisher-Yates shuffle
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function speakEnglishWord(word: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(word);
    utterance.lang = 'en-US';
    utterance.rate = 0.92;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore on platforms where TTS is unavailable
  }
}
