import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bot,
  CheckCircle2,
  ListFilter,
  Search,
  Shuffle,
  Sparkles,
  Star,
  Volume2,
  XCircle,
} from 'lucide-react';
import { db } from '../db/database';
import { getTodayDateKey } from '../db/seedData';
import type {
  AiDraftPayload,
  VocabBookId,
  VocabEntry,
  VocabProgress,
} from '../types/models';
import { calculateNextSrs, isDueForReview, type SrsRating } from '../utils/srs';
import { hapticLight, hapticSelection } from '../utils/haptics';
import { useSwipeCard } from '../utils/useSwipeCard';
import {
  buildQuizOptions,
  loadHongbaoshuVocab,
  VOCAB_BOOK_INFO,
  type LoadedVocabDataset,
} from '../utils/vocabLoader';
import {
  getSavedAccent,
  saveAccent,
  speakWord,
  type PronunciationAccent,
} from '../utils/pronunciation';
import { enqueueFlashcardForReview } from '../utils/reviewQueue';

interface VocabTrainerProps {
  vocabProgress: VocabProgress[];
  onAskAi: (draft: AiDraftPayload) => void;
}

type DrillMode = 'flashcard' | 'quiz' | 'list';
type QueueFilter = 'due' | 'starred' | 'mastered' | 'all';

const POS_REGEX = /\b(vt\.|vi\.|vlink\.|v\.|n\.|adj\.|adv\.|prep\.|conj\.|pron\.|num\.|art\.|int\.|aux\.|pl\.)/g;

function renderFormattedMeaning(meaning: string) {
  const parts = meaning.split(POS_REGEX);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <span
        key={idx}
        className="mx-0.5 inline-block rounded bg-[#0F4C81]/8 px-1 py-0.2 font-mono text-[11px] font-bold text-[#0F4C81]"
      >
        {part}
      </span>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

export function VocabTrainer({ vocabProgress, onAskAi }: VocabTrainerProps) {
  const [dataset, setDataset] = useState<LoadedVocabDataset | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const [bookId, setBookId] = useState<VocabBookId>('core');
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('due');
  const [drillMode, setDrillMode] = useState<DrillMode>('flashcard');
  const [shuffled, setShuffled] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState(1);

  // Flashcard / Quiz interactive state
  const [revealed, setRevealed] = useState(false);
  const [cardOffset, setCardOffset] = useState(0);
  const [selectedQuizOptionId, setSelectedQuizOptionId] = useState<string | null>(null);

  // List search & pagination state
  const [searchQuery, setSearchQuery] = useState('');
  const [listLimit, setListLimit] = useState(60);

  useEffect(() => {
    let active = true;
    loadHongbaoshuVocab()
      .then((data) => {
        if (active) setDataset(data);
      })
      .catch((err) => {
        if (active) setLoadErr((err as Error)?.message || '加载红宝书词库失败');
      });
    return () => {
      active = false;
    };
  }, []);

  const progressMap = useMemo(
    () => new Map(vocabProgress.map((p) => [p.wordId, p])),
    [vocabProgress],
  );

  const todayKey = getTodayDateKey();
  const todayReviewedCount = useMemo(
    () => vocabProgress.filter((p) => p.lastDateKey === todayKey).length,
    [vocabProgress, todayKey],
  );
  const totalMasteredCount = useMemo(
    () => vocabProgress.filter((p) => p.status === 'mastered').length,
    [vocabProgress],
  );
  const totalStarredCount = useMemo(
    () => vocabProgress.filter((p) => p.starred).length,
    [vocabProgress],
  );

  const bookUnits = useMemo(
    () => (dataset ? dataset.units.filter((u) => u.book === bookId) : []),
    [dataset, bookId],
  );

  // Reset unit filter when switching book
  const handleSelectBook = (nextBook: VocabBookId) => {
    setBookId(nextBook);
    setUnitFilter('all');
    setCardOffset(0);
    setRevealed(false);
    setSelectedQuizOptionId(null);
    setListLimit(60);
  };

  const scopedWords = useMemo(() => {
    if (!dataset) return [];
    const now = Date.now();
    const list = dataset.words.filter((w) => {
      if (w.book !== bookId) return false;
      if (unitFilter !== 'all' && w.unit !== unitFilter) return false;
      const p = progressMap.get(w.id);
      if (queueFilter === 'due') {
        if (!p) return true; // unseen word
        if (p.status === 'mastered') return false;
        return isDueForReview(p.nextReviewAt, now);
      }
      if (queueFilter === 'starred') {
        return Boolean(p?.starred);
      }
      if (queueFilter === 'mastered') {
        return p?.status === 'mastered';
      }
      return true;
    });

    if (!shuffled) return list;
    // Deterministic lightweight shuffle based on shuffleSeed
    const copy = [...list];
    let s = shuffleSeed * 9301 + 49297;
    for (let i = copy.length - 1; i > 0; i--) {
      s = (s * 9301 + 49297) % 233280;
      const j = Math.floor((s / 233280) * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }, [dataset, bookId, unitFilter, queueFilter, progressMap, shuffled, shuffleSeed]);

  // Global search in list mode (searches across ALL 6551 words when keyword entered!)
  const listWords = useMemo(() => {
    if (!dataset) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return scopedWords;
    return dataset.words.filter(
      (w) =>
        w.word.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q),
    );
  }, [dataset, scopedWords, searchQuery]);

  const currentWord: VocabEntry | null =
    scopedWords.length > 0 ? scopedWords[cardOffset % scopedWords.length] : null;
  const currentProgress = currentWord ? progressMap.get(currentWord.id) : undefined;

  const quizOptions = useMemo(() => {
    if (drillMode !== 'quiz' || !currentWord || !dataset) return [];
    return buildQuizOptions(currentWord, dataset.words, 4);
  }, [drillMode, currentWord?.id, dataset]);

  const handleToggleStar = async (entry: VocabEntry) => {
    const existing = progressMap.get(entry.id);
    const nextStarred = !(existing?.starred ?? false);
    const now = Date.now();
    if (existing) {
      await db.vocabProgress.update(entry.id, { starred: nextStarred });
    } else {
      await db.vocabProgress.put({
        wordId: entry.id,
        book: entry.book,
        unit: entry.unit,
        status: 'learning',
        starred: true,
        reviewCount: 0,
        lastDateKey: todayKey,
        intervalDays: 0,
        easeFactor: 2.5,
        repetitions: 0,
        nextReviewAt: now,
      });
    }
    if (nextStarred) {
      await enqueueFlashcardForReview({
        id: `review-vocab-${entry.id}`,
        subjectId: 'english2',
        category: `红宝书·${VOCAB_BOOK_INFO[entry.book].name}`,
        front: `**${entry.word}**（${entry.unit}）`,
        back: entry.meaning,
      });
    }
  };

  const handleRateWord = async (entry: VocabEntry, rating: SrsRating) => {
    if (rating === 'good' || rating === 'easy') {
      void hapticLight();
    } else {
      void hapticSelection();
    }
    const existing = progressMap.get(entry.id);
    const now = Date.now();
    const baseSrs = existing
      ? {
          intervalDays: existing.intervalDays,
          easeFactor: existing.easeFactor,
          repetitions: existing.repetitions,
          nextReviewAt: existing.nextReviewAt,
          lastReviewedAt: existing.lastReviewedAt,
        }
      : {
          intervalDays: 0,
          easeFactor: 2.5,
          repetitions: 0,
          nextReviewAt: now,
        };

    const nextSrs = calculateNextSrs(baseSrs, rating, now);
    const isMastered =
      rating === 'easy' || (rating === 'good' && nextSrs.repetitions >= 3);

    await db.vocabProgress.put({
      wordId: entry.id,
      book: entry.book,
      unit: entry.unit,
      status: rating === 'again' ? 'learning' : isMastered ? 'mastered' : 'learning',
      starred: existing?.starred ?? false,
      reviewCount: (existing?.reviewCount ?? 0) + 1,
      lastDateKey: getTodayDateKey(new Date(now)),
      ...nextSrs,
    });

    if (rating === 'again' || rating === 'hard') {
      await enqueueFlashcardForReview(
        {
          id: `review-vocab-${entry.id}`,
          subjectId: 'english2',
          category: `红宝书·${VOCAB_BOOK_INFO[entry.book].name}`,
          front: `**${entry.word}**（${entry.unit}）`,
          back: entry.meaning,
        },
        { resetDueNow: true },
      );
    }

    setRevealed(false);
    setSelectedQuizOptionId(null);
    if (queueFilter !== 'due') {
      setCardOffset((prev) => prev + 1);
    }
  };

  const handleToggleMasteredQuick = async (entry: VocabEntry) => {
    const existing = progressMap.get(entry.id);
    const now = Date.now();
    const nextMastered = existing?.status !== 'mastered';
    await db.vocabProgress.put({
      wordId: entry.id,
      book: entry.book,
      unit: entry.unit,
      status: nextMastered ? 'mastered' : 'learning',
      starred: existing?.starred ?? false,
      reviewCount: (existing?.reviewCount ?? 0) + 1,
      lastDateKey: todayKey,
      intervalDays: nextMastered ? 15 : 0,
      easeFactor: existing?.easeFactor ?? 2.5,
      repetitions: nextMastered ? 3 : 0,
      nextReviewAt: nextMastered ? now + 15 * 24 * 60 * 60 * 1000 : now,
      lastReviewedAt: now,
    });
  };

  const handleQuizSelect = (option: VocabEntry) => {
    if (selectedQuizOptionId || !currentWord) return;
    setSelectedQuizOptionId(option.id);
  };

  const [accent, setAccent] = useState<PronunciationAccent>(() => getSavedAccent());
  const toggleAccent = () => {
    void hapticSelection();
    const next: PronunciationAccent = accent === 'en-US' ? 'en-GB' : 'en-US';
    setAccent(next);
    saveAccent(next);
  };

  const vocabSwipe = useSwipeCard({
    enabled: Boolean(dataset) && drillMode === 'flashcard' && Boolean(currentWord),
    onSwipeRight: () => {
      if (currentWord) void handleRateWord(currentWord, 'good');
    },
    onSwipeLeft: () => {
      if (currentWord) void handleRateWord(currentWord, 'again');
    },
  });

  if (loadErr) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
        {loadErr}
      </div>
    );
  }

  if (!dataset) {
    return (
      <div className="space-y-3" aria-label="正在加载红宝书词库">
        <div className="apple-card space-y-2.5 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <div className="skeleton-shimmer h-3.5 w-36 rounded-md" />
            <div className="skeleton-shimmer h-5 w-12 rounded-md" />
          </div>
          <div className="skeleton-shimmer h-1.5 w-full rounded-full" />
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="apple-card rounded-xl p-2.5">
              <div className="skeleton-shimmer mx-auto h-3.5 w-10 rounded" />
              <div className="skeleton-shimmer mx-auto mt-1.5 h-2.5 w-8 rounded" />
            </div>
          ))}
        </div>
        <div className="apple-card space-y-4 rounded-2xl p-6">
          <div className="flex justify-between">
            <div className="skeleton-shimmer h-5 w-24 rounded-full" />
            <div className="skeleton-shimmer h-7 w-14 rounded-lg" />
          </div>
          <div className="skeleton-shimmer mx-auto h-9 w-40 rounded-lg" />
          <div className="skeleton-shimmer mx-auto h-8 w-32 rounded-full" />
        </div>
      </div>
    );
  }

  const totalMasteredPct = Math.round((totalMasteredCount / Math.max(1, dataset.total)) * 100);

  return (
    <div className="space-y-3">
      {/* Minimalist Editorial Red Book Summary */}
      <div className="apple-card rounded-2xl p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400">
              <BookOpen className="h-3 w-3" />
              2027 红宝书 · {dataset.total.toLocaleString()} 词 · 59 单元
            </div>
            <div className="mt-0.5 flex items-baseline gap-3 text-xs text-zinc-500 tabular-nums">
              <span>
                已掌握 <strong className="font-bold text-zinc-900">{totalMasteredCount}</strong>
              </span>
              <span>
                生词 <strong className="font-bold text-zinc-900">{totalStarredCount}</strong>
              </span>
              <span>{totalMasteredPct}%</span>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-zinc-400">今日已刷</div>
            <div className="text-xl font-extrabold text-zinc-900 tabular-nums">
              <span key={todayReviewedCount} className="animate-num-pop">
                {todayReviewedCount}
              </span>
              <span className="ml-0.5 text-[11px] font-medium text-zinc-400">词</span>
            </div>
          </div>
        </div>
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
          <div
            className="h-full rounded-full bg-[#0F4C81] transition-all duration-500"
            style={{ width: `${totalMasteredPct}%` }}
          />
        </div>
      </div>

      {/* 4 Books Selector */}
      <div className="grid grid-cols-4 gap-1.5">
        {dataset.books.map((b) => {
          const active = b.id === bookId;
          const masteredInBook = vocabProgress.filter(
            (p) => p.book === b.id && p.status === 'mastered',
          ).length;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => handleSelectBook(b.id)}
              className={`rounded-xl px-1.5 py-2 text-center transition ${
                active
                  ? 'bg-zinc-900 text-white shadow-2xs'
                  : 'apple-card text-zinc-700'
              }`}
            >
              <div className="truncate text-xs font-semibold">{b.name}</div>
              <div
                className={`mt-0.5 text-[10px] tabular-nums ${
                  active ? 'text-zinc-300' : 'text-zinc-400'
                }`}
              >
                {masteredInBook}/{b.count}
              </div>
            </button>
          );
        })}
      </div>

      {/* Unit & Queue Controls */}
      <div className="apple-card space-y-2 rounded-2xl p-2.5">
        <div className="flex items-center gap-2">
          <ListFilter className="ml-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <select
            aria-label="选择红宝书单元"
            value={unitFilter}
            onChange={(e) => {
              setUnitFilter(e.target.value);
              setCardOffset(0);
              setRevealed(false);
              setSelectedQuizOptionId(null);
            }}
            className="min-w-0 flex-1 rounded-xl border border-black/[0.06] bg-[#F9F9F7] px-2.5 py-1.5 text-xs text-zinc-700 outline-none focus:border-[#0F4C81]"
          >
            <option value="all">
              本册全部单元（{dataset.books.find((b) => b.id === bookId)?.count ?? 0} 词）
            </option>
            {bookUnits.map((u) => (
              <option key={u.key} value={u.unit}>
                {u.label}（{u.count} 词）
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              setShuffled((s) => !s);
              setShuffleSeed((n) => n + 1);
              setCardOffset(0);
              setRevealed(false);
              setSelectedQuizOptionId(null);
            }}
            className={`inline-flex shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
              shuffled
                ? 'border-[#0F4C81] bg-[#0F4C81]/8 text-[#0F4C81]'
                : 'border-black/[0.06] bg-[#F9F9F7] text-zinc-600'
            }`}
          >
            <Shuffle className="h-3 w-3" />
            {shuffled ? '乱序' : '正序'}
          </button>
        </div>

        {/* Queue Status Filter */}
        <div className="grid grid-cols-4 gap-1">
          {(
            [
              { id: 'due', label: '待刷词' },
              { id: 'starred', label: '生词本' },
              { id: 'mastered', label: '已掌握' },
              { id: 'all', label: '全部词' },
            ] as Array<{ id: QueueFilter; label: string }>
          ).map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => {
                setQueueFilter(q.id);
                setCardOffset(0);
                setRevealed(false);
                setSelectedQuizOptionId(null);
              }}
              className={`rounded-lg py-1 text-[11px] font-semibold transition ${
                queueFilter === q.id
                  ? 'bg-zinc-900 text-white'
                  : 'bg-[#F6F6F3] text-zinc-500'
              }`}
            >
              {q.label}
            </button>
          ))}
        </div>

        {/* 3 Drill Modes */}
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/[0.045] p-0.5">
          {(
            [
              { id: 'flashcard', label: '闪卡速刷' },
              { id: 'quiz', label: '四选一测验' },
              { id: 'list', label: '词表速查' },
            ] as Array<{ id: DrillMode; label: string }>
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setDrillMode(m.id);
                setRevealed(false);
                setSelectedQuizOptionId(null);
              }}
              className={`rounded-[9px] py-1.5 text-xs font-semibold transition ${
                drillMode === m.id
                  ? 'bg-white text-zinc-900 shadow-2xs'
                  : 'text-zinc-500'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* MODE 1: FLASHCARD DRILL */}
      {drillMode === 'flashcard' &&
        (currentWord ? (
          <div className="space-y-2.5 overflow-x-clip">
            <div
              {...vocabSwipe.handlers}
              style={vocabSwipe.cardStyle}
              className="apple-card relative overflow-hidden rounded-2xl p-5 select-none"
            >
              {vocabSwipe.swipeDirection && (
                <div
                  className={`pointer-events-none absolute inset-0 flex items-start justify-center pt-3 transition-opacity ${
                    vocabSwipe.swipeDirection === 'right'
                      ? 'bg-emerald-500/10'
                      : 'bg-rose-500/10'
                  }`}
                  style={{ opacity: Math.min(1, vocabSwipe.swipeProgress * 1.15) }}
                >
                  <span
                    className={`rounded-full px-3 py-0.5 text-[11px] font-bold tracking-wide ${
                      vocabSwipe.swipeDirection === 'right'
                        ? 'bg-emerald-500/15 text-emerald-700'
                        : 'bg-rose-500/15 text-rose-600'
                    }`}
                  >
                    {vocabSwipe.swipeDirection === 'right' ? '认识 · 推进 →' : '← 模糊 · 再看'}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-[#0F4C81]/8 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F4C81]">
                  {currentWord.unit} · 剩余 {scopedWords.length} 词
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={toggleAccent}
                    className="rounded-lg bg-zinc-100 px-2 py-1 text-[10px] font-semibold text-zinc-600"
                    title="切换美音/英音"
                  >
                    {accent === 'en-US' ? 'US' : 'UK'}
                  </button>
                  <button
                    type="button"
                    onClick={() => speakWord(currentWord.word, accent)}
                    className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 active:bg-zinc-200"
                    aria-label="朗读单词发音"
                    title="朗读发音"
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleStar(currentWord)}
                    className={`flex h-8 w-8 items-center justify-center rounded-xl transition ${
                      currentProgress?.starred
                        ? 'bg-amber-50 text-amber-500'
                        : 'bg-zinc-100 text-zinc-400'
                    }`}
                    aria-label="收藏到生词本"
                    title="收藏生词"
                  >
                    <Star
                      className={`h-4 w-4 ${
                        currentProgress?.starred ? 'fill-current' : ''
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div
                onClick={() => {
                  if (vocabSwipe.shouldSuppressClick()) return;
                  setRevealed((r) => !r);
                }}
                className="mt-6 cursor-pointer text-center"
              >
                <div className="break-words text-3xl font-extrabold tracking-tight text-zinc-900">
                  {currentWord.word}
                </div>
                {!revealed ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRevealed(true);
                    }}
                    className="mt-6 inline-flex items-center gap-1.5 rounded-full bg-[#F6F6F3] px-4 py-2 text-xs font-semibold text-[#0F4C81] ring-1 ring-black/[0.06]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    点击查看红宝书释义
                  </button>
                ) : (
                  <div className="mt-5 rounded-xl border border-black/[0.06] bg-[#F9F9F7] p-3.5 text-left text-sm leading-relaxed text-zinc-800">
                    {renderFormattedMeaning(currentWord.meaning)}
                  </div>
                )}
              </div>

              {revealed && (
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      onAskAi({
                        personaId: 'english2',
                        prompt: `请结合考研英语二真题语境，精讲单词 **${currentWord.word}**（红宝书释义：${currentWord.meaning}）：列出高频搭配、熟词僻义、易混形近词，并给 2 句考研风格例句。`,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81]/8 px-3 py-1.5 text-xs font-semibold text-[#0F4C81]"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    让 AI 讲真题搭配与例句
                  </button>
                </div>
              )}
            </div>

            {/* 4-tier SRS Rating Buttons */}
            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => void handleRateWord(currentWord, 'again')}
                className="apple-card flex flex-col items-center rounded-2xl py-2.5 transition active:scale-95"
              >
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-900">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                  不认识
                </span>
                <span className="mt-0.5 text-[10px] text-zinc-400">10分钟</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRateWord(currentWord, 'hard')}
                className="apple-card flex flex-col items-center rounded-2xl py-2.5 transition active:scale-95"
              >
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-900">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                  模糊
                </span>
                <span className="mt-0.5 text-[10px] text-zinc-400">明天见</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRateWord(currentWord, 'good')}
                className="apple-card flex flex-col items-center rounded-2xl py-2.5 transition active:scale-95"
              >
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-900">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#0F4C81]" />
                  认识
                </span>
                <span className="mt-0.5 text-[10px] text-zinc-400">推进</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRateWord(currentWord, 'easy')}
                className="apple-card flex flex-col items-center rounded-2xl py-2.5 transition active:scale-95"
              >
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-900">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  斩词
                </span>
                <span className="mt-0.5 text-[10px] text-zinc-400">掌握</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="apple-card rounded-2xl px-6 py-10 text-center">
            <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-500" />
            <div className="mt-2 text-sm font-bold text-zinc-900">
              当前筛选范围内没有待刷单词了！
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              可以切换下一个 Unit、其他分册，或切换到「全部词」继续巩固
            </p>
          </div>
        ))}

      {/* MODE 2: 4-OPTION MULTIPLE CHOICE QUIZ */}
      {drillMode === 'quiz' &&
        (currentWord ? (
          <div className="apple-card space-y-3 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-[#0F4C81]/8 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F4C81]">
                四选一测验 · {currentWord.unit}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => speakWord(currentWord.word, accent)}
                  className="rounded-xl bg-zinc-100 p-1.5 text-zinc-700"
                  aria-label="朗读单词"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleStar(currentWord)}
                  className={`rounded-xl p-1.5 ${
                    currentProgress?.starred
                      ? 'bg-amber-50 text-amber-500'
                      : 'bg-zinc-100 text-zinc-400'
                  }`}
                  aria-label="收藏生词"
                >
                  <Star
                    className={`h-4 w-4 ${
                      currentProgress?.starred ? 'fill-current' : ''
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="py-3 text-center text-3xl font-extrabold text-zinc-900">
              {currentWord.word}
            </div>

            <div className="space-y-2">
              {quizOptions.map((opt) => {
                const isPicked = selectedQuizOptionId === opt.id;
                const isCorrect = opt.id === currentWord.id;
                let style =
                  'border-black/[0.06] bg-[#F9F9F7] text-zinc-700 active:bg-zinc-100';
                if (selectedQuizOptionId) {
                  if (isCorrect) {
                    style = 'border-emerald-500 bg-emerald-50 text-emerald-900';
                  } else if (isPicked) {
                    style = 'border-rose-400 bg-rose-50 text-rose-800';
                  } else {
                    style = 'border-black/[0.04] bg-[#F9F9F7]/50 text-zinc-400';
                  }
                }
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleQuizSelect(opt)}
                    className={`flex w-full items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs leading-relaxed transition ${style}`}
                  >
                    <span>{renderFormattedMeaning(opt.meaning)}</span>
                    {selectedQuizOptionId && isCorrect && (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    )}
                    {selectedQuizOptionId && isPicked && !isCorrect && (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                    )}
                  </button>
                );
              })}
            </div>

            {selectedQuizOptionId && (
              <div className="flex items-center justify-between gap-2 pt-1">
                {selectedQuizOptionId === currentWord.id ? (
                  <>
                    <span className="text-xs font-semibold text-emerald-700">
                      答对了！
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleRateWord(currentWord, 'easy')}
                        className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700"
                      >
                        直接斩词
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRateWord(currentWord, 'good')}
                        className="rounded-full bg-zinc-900 px-4 py-1.5 text-xs font-semibold text-white"
                      >
                        下一词
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="text-xs font-semibold text-rose-600">
                      记错了，已标出正确释义
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRateWord(currentWord, 'again')}
                      className="rounded-full bg-rose-500 px-4 py-1.5 text-xs font-semibold text-white"
                    >
                      加入重刷 · 下一词
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="apple-card rounded-2xl px-6 py-10 text-center text-xs font-semibold text-zinc-500">
            当前范围已全部测验完毕，请切换单元或筛选范围
          </div>
        ))}

      {/* MODE 3: WORD LIST & GLOBAL SEARCH */}
      {drillMode === 'list' && (
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setListLimit(60);
              }}
              placeholder="全局搜红宝书 6551 词（输入英文或中文释义）..."
              className="w-full rounded-2xl border border-black/[0.07] bg-white py-2 pl-9 pr-3 text-xs text-zinc-800 outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="flex items-center justify-between px-1 text-[11px] text-zinc-400 tabular-nums">
            <span>
              {searchQuery.trim()
                ? `全书搜索匹配 ${listWords.length} 词`
                : `当前列表共 ${listWords.length} 词`}
            </span>
            <span>显示前 {Math.min(listLimit, listWords.length)} 条</span>
          </div>

          <div className="space-y-1.5">
            {listWords.slice(0, listLimit).map((item) => {
              const p = progressMap.get(item.id);
              const mastered = p?.status === 'mastered';
              return (
                <div
                  key={item.id}
                  className="apple-card rounded-2xl px-3.5 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-bold text-zinc-900">
                        {item.word}
                      </span>
                      <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500">
                        {item.unit}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => speakWord(item.word, accent)}
                        className="rounded-lg p-1 text-zinc-400 hover:text-[#0F4C81]"
                        aria-label={`朗读 ${item.word}`}
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleStar(item)}
                        className={`rounded-lg p-1 ${
                          p?.starred ? 'text-amber-500' : 'text-zinc-300'
                        }`}
                        aria-label={`收藏 ${item.word}`}
                      >
                        <Star className={`h-3.5 w-3.5 ${p?.starred ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleMasteredQuick(item)}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          mastered
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-zinc-100 text-zinc-500'
                        }`}
                      >
                        {mastered ? '已掌握' : '斩词'}
                      </button>
                    </div>
                  </div>
                  <div className="mt-1 text-xs leading-relaxed text-zinc-600">
                    {renderFormattedMeaning(item.meaning)}
                  </div>
                </div>
              );
            })}
          </div>

          {listWords.length > listLimit && (
            <button
              type="button"
              onClick={() => setListLimit((n) => n + 80)}
              className="apple-card w-full rounded-2xl py-2.5 text-xs font-semibold text-[#0F4C81]"
            >
              加载更多（还有 {listWords.length - listLimit} 词）
            </button>
          )}
        </div>
      )}
    </div>
  );
}
