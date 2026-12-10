import type { JournalDataset, JournalVocabItem, VocabEntry } from '../types/models';

let cachedDataset: JournalDataset | null = null;

export async function loadEnglishJournals(): Promise<JournalDataset> {
  if (cachedDataset) return cachedDataset;
  const mod = await import('../data/englishJournals.json');
  cachedDataset = mod.default as JournalDataset;
  return cachedDataset;
}

export function cleanWordToken(raw: string): string {
  return raw
    .replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '')
    .toLowerCase();
}

function buildStemCandidates(word: string): string[] {
  const candidates = new Set<string>([word]);
  // British -> American spelling variant
  if (word.includes('ise')) candidates.add(word.replace(/ise/g, 'ize'));
  if (word.includes('ising')) candidates.add(word.replace(/ising/g, 'izing'));
  if (word.includes('ised')) candidates.add(word.replace(/ised/g, 'ized'));
  if (word === 'sceptic' || word === 'sceptics') candidates.add('skeptic');

  if (word.endsWith('ies') && word.length > 4) {
    candidates.add(`${word.slice(0, -3)}y`);
  }
  if (word.endsWith('es') && word.length > 3) {
    candidates.add(word.slice(0, -2));
    candidates.add(word.slice(0, -1));
  }
  if (word.endsWith('s') && word.length > 3) {
    candidates.add(word.slice(0, -1));
  }
  if (word.endsWith('ied') && word.length > 4) {
    candidates.add(`${word.slice(0, -3)}y`);
  }
  if (word.endsWith('ed') && word.length > 4) {
    const base = word.slice(0, -2);
    candidates.add(base);
    candidates.add(`${base}e`);
    if (base.length >= 2 && base[base.length - 1] === base[base.length - 2]) {
      candidates.add(base.slice(0, -1));
    }
  }
  if (word.endsWith('ing') && word.length > 5) {
    const base = word.slice(0, -3);
    candidates.add(base);
    candidates.add(`${base}e`);
    if (base.length >= 2 && base[base.length - 1] === base[base.length - 2]) {
      candidates.add(base.slice(0, -1));
    }
  }
  if (word.endsWith('ly') && word.length > 4) {
    const base = word.slice(0, -2);
    candidates.add(base);
    candidates.add(`${base}le`);
  }

  return Array.from(candidates);
}

export interface WordLookupResult {
  query: string;
  journalMatch: JournalVocabItem | null;
  hongbaoshuMatch: VocabEntry | null;
}

export function lookupJournalWord(
  rawToken: string,
  passageVocab: JournalVocabItem[],
  hongbaoshuIndex: Map<string, VocabEntry>,
): WordLookupResult {
  const cleaned = cleanWordToken(rawToken);
  if (!cleaned) {
    return { query: rawToken, journalMatch: null, hongbaoshuMatch: null };
  }

  const stems = buildStemCandidates(cleaned);

  let journalMatch: JournalVocabItem | null = null;
  for (const item of passageVocab) {
    const tokens = item.term
      .toLowerCase()
      .split(/[/()\s,]+/)
      .filter(Boolean);
    if (stems.some((s) => tokens.includes(s))) {
      journalMatch = item;
      break;
    }
  }

  let hongbaoshuMatch: VocabEntry | null = null;
  for (const s of stems) {
    const hit = hongbaoshuIndex.get(s);
    if (hit) {
      hongbaoshuMatch = hit;
      break;
    }
  }

  return {
    query: cleaned,
    journalMatch,
    hongbaoshuMatch,
  };
}
