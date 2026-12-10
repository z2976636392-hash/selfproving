export type PronunciationAccent = 'en-US' | 'en-GB';

export interface SpeakWordResult {
  supported: boolean;
  spoken: boolean;
  word: string;
  accent: PronunciationAccent;
}

const ACCENT_STORAGE_KEY = 'selfproving.pronunciation.accent.v1';

export function getSavedAccent(): PronunciationAccent {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'en-US';
    const raw = window.localStorage.getItem(ACCENT_STORAGE_KEY);
    return raw === 'en-GB' ? 'en-GB' : 'en-US';
  } catch {
    return 'en-US';
  }
}

export function saveAccent(accent: PronunciationAccent): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ACCENT_STORAGE_KEY, accent);
    }
  } catch {
    // Ignore storage quota or restricted context
  }
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

/**
 * Safely pronounce an English word or short phrase using Web Speech API.
 * Gracefully degrades when speechSynthesis is unavailable (e.g., SSR, tests, older WebViews).
 */
export function speakWord(
  word: string,
  accent: PronunciationAccent = 'en-US',
): SpeakWordResult {
  const cleaned = word.trim();
  if (!cleaned || !isSpeechSynthesisSupported()) {
    return {
      supported: false,
      spoken: false,
      word: cleaned,
      accent,
    };
  }

  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new window.SpeechSynthesisUtterance(cleaned);
    utterance.lang = accent;
    utterance.rate = 0.94;

    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const matched = voices.find((v) =>
      v.lang?.toLowerCase().startsWith(accent.toLowerCase()),
    );
    if (matched) {
      utterance.voice = matched;
    }

    synth.speak(utterance);
    return {
      supported: true,
      spoken: true,
      word: cleaned,
      accent,
    };
  } catch {
    return {
      supported: false,
      spoken: false,
      word: cleaned,
      accent,
    };
  }
}
