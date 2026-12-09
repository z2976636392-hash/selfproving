import type { SrsFields } from '../types/models';

export type SrsRating = 'again' | 'hard' | 'good' | 'easy';

export const SRS_RATING_META: Record<
  SrsRating,
  { label: string; hint: string; colorClass: string }
> = {
  again: {
    label: '忘记',
    hint: '10分钟后重背',
    colorClass: 'bg-rose-50 text-rose-700 border-rose-200 active:bg-rose-100',
  },
  hard: {
    label: '模糊',
    hint: '缩短间隔',
    colorClass: 'bg-amber-50 text-amber-700 border-amber-200 active:bg-amber-100',
  },
  good: {
    label: '掌握',
    hint: '正常推进',
    colorClass: 'bg-sky-50 text-[#0F4C81] border-sky-200 active:bg-sky-100',
  },
  easy: {
    label: '秒杀',
    hint: '拉长间隔',
    colorClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 active:bg-emerald-100',
  },
};

const DAY_MS = 24 * 60 * 60 * 1000;
const TEN_MINUTES_MS = 10 * 60 * 1000;

export function calculateNextSrs(
  current: SrsFields,
  rating: SrsRating,
  now = Date.now(),
): SrsFields {
  let { intervalDays, easeFactor, repetitions } = current;
  easeFactor = Number.isFinite(easeFactor) ? easeFactor : 2.5;
  intervalDays = Number.isFinite(intervalDays) ? intervalDays : 0;
  repetitions = Number.isFinite(repetitions) ? repetitions : 0;

  if (rating === 'again') {
    return {
      intervalDays: 0,
      easeFactor: Math.max(1.3, Number((easeFactor - 0.2).toFixed(2))),
      repetitions: 0,
      nextReviewAt: now + TEN_MINUTES_MS,
      lastReviewedAt: now,
    };
  }

  let nextInterval = 1;
  let nextEase = easeFactor;
  const nextRepetitions = repetitions + 1;

  if (rating === 'hard') {
    nextEase = Math.max(1.3, Number((easeFactor - 0.15).toFixed(2)));
    nextInterval = repetitions === 0 ? 1 : Math.max(1, Math.round(intervalDays * 1.2));
  } else if (rating === 'good') {
    if (repetitions === 0) {
      nextInterval = 1;
    } else if (repetitions === 1) {
      nextInterval = 3;
    } else {
      nextInterval = Math.max(1, Math.round(intervalDays * easeFactor));
    }
  } else {
    // easy
    nextEase = Math.min(3.0, Number((easeFactor + 0.15).toFixed(2)));
    if (repetitions === 0) {
      nextInterval = 4;
    } else if (repetitions === 1) {
      nextInterval = 7;
    } else {
      nextInterval = Math.max(2, Math.round(intervalDays * easeFactor * 1.3));
    }
  }

  return {
    intervalDays: nextInterval,
    easeFactor: nextEase,
    repetitions: nextRepetitions,
    nextReviewAt: now + nextInterval * DAY_MS,
    lastReviewedAt: now,
  };
}

export function isDueForReview(nextReviewAt: number, now = Date.now()): boolean {
  return nextReviewAt <= now;
}

export function formatReviewDueText(nextReviewAt: number, now = Date.now()): string {
  const diff = nextReviewAt - now;
  if (diff <= 0) return '待复习';
  const minutes = Math.round(diff / (60 * 1000));
  if (minutes < 60) return `${Math.max(1, minutes)} 分钟后`;
  const hours = Math.round(diff / (60 * 60 * 1000));
  if (hours < 24) return `${hours} 小时后`;
  const days = Math.round(diff / DAY_MS);
  return `${days} 天后`;
}
