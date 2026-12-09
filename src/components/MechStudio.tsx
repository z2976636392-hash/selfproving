import { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Cog,
  Eye,
  ListFilter,
  Search,
  Star,
} from 'lucide-react';
import { db } from '../db/database';
import { MECH_DESIGN_CARDS, MECH_PRINCIPLE_CARDS } from '../data/mechData';
import { MarkdownMath } from './MarkdownMath';
import { enqueueFlashcardForReview } from '../utils/reviewQueue';
import type {
  AiDraftPayload,
  MechBookId,
  MechCardEntry,
  MechCardProgress,
} from '../types/models';

interface MechStudioProps {
  book: MechBookId;
  mechCardProgress: MechCardProgress[];
  onAskAi: (draft: AiDraftPayload) => void;
}

const MASTERY_BADGE: Record<0 | 1 | 2, { label: string; cls: string }> = {
  0: { label: '待背', cls: 'bg-slate-100 text-slate-500' },
  1: { label: '模糊', cls: 'bg-amber-50 text-amber-700' },
  2: { label: '熟练', cls: 'bg-emerald-50 text-emerald-700' },
};

export function MechStudio({
  book,
  mechCardProgress,
  onAskAi,
}: MechStudioProps) {
  const [subMode, setSubMode] = useState<'quiz' | 'lookup'>('quiz');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [cardIndex, setCardIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [reviewToast, setReviewToast] = useState<string | null>(null);

  const showReviewToast = (msg: string) => {
    setReviewToast(msg);
    setTimeout(() => setReviewToast(null), 2200);
  };

  const bookCards = book === 'principle' ? MECH_PRINCIPLE_CARDS : MECH_DESIGN_CARDS;
  const bookTitle = book === 'principle' ? '机械原理' : '机械设计';
  const bookSubtitle =
    book === 'principle'
      ? '孙桓《机械原理》第 1～12 章 · 26 张知识点记忆卡'
      : '濮良贵《机械设计》第 1～18 章 · 39 张知识点记忆卡';

  useEffect(() => {
    setChapterFilter('all');
    setOnlyStarred(false);
    setSearchQuery('');
    setCardIndex(0);
    setRevealed(false);
  }, [book]);

  const progressMap = useMemo(
    () => new Map(mechCardProgress.map((p) => [p.cardId, p])),
    [mechCardProgress],
  );

  const chapters = useMemo(() => {
    const list: string[] = [];
    for (const c of bookCards) {
      if (!list.includes(c.chapter)) list.push(c.chapter);
    }
    return list;
  }, [bookCards]);

  const masteredCount = useMemo(
    () =>
      bookCards.filter((c) => progressMap.get(c.id)?.mastery === 2).length,
    [bookCards, progressMap],
  );

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookCards.filter((c) => {
      if (chapterFilter !== 'all' && c.chapter !== chapterFilter) return false;
      const p = progressMap.get(c.id);
      if (onlyStarred && !p?.starred) return false;
      if (
        q &&
        !c.title.toLowerCase().includes(q) &&
        !c.chapter.toLowerCase().includes(q) &&
        !c.content.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [bookCards, chapterFilter, onlyStarred, searchQuery, progressMap]);

  const activeCard: MechCardEntry | null =
    filteredCards.length > 0
      ? filteredCards[((cardIndex % filteredCards.length) + filteredCards.length) % filteredCards.length]
      : null;

  const activeProgress = activeCard ? progressMap.get(activeCard.id) : undefined;

  const handleToggleStar = async (entry: MechCardEntry) => {
    const existing = progressMap.get(entry.id);
    const nextStarred = !(existing?.starred ?? false);
    await db.mechCardProgress.put({
      cardId: entry.id,
      book: entry.book,
      mastery: existing?.mastery ?? 0,
      starred: nextStarred,
      reviewCount: existing?.reviewCount ?? 0,
      updatedAt: Date.now(),
    });
    if (nextStarred) {
      await enqueueFlashcardForReview({
        id: `review-${entry.id}`,
        subjectId: 'mech-design',
        category: entry.bookName,
        front: `**${entry.title}**\n\n${entry.prompt}`,
        back: entry.content,
      });
      showReviewToast('已收藏并加入「复习」抽背本');
    }
  };

  const handleRateCard = async (entry: MechCardEntry, mastery: 0 | 1 | 2) => {
    const existing = progressMap.get(entry.id);
    await db.mechCardProgress.put({
      cardId: entry.id,
      book: entry.book,
      mastery,
      starred: existing?.starred ?? false,
      reviewCount: (existing?.reviewCount ?? 0) + 1,
      updatedAt: Date.now(),
    });
    if (mastery === 0 || mastery === 1) {
      await enqueueFlashcardForReview(
        {
          id: `review-${entry.id}`,
          subjectId: 'mech-design',
          category: entry.bookName,
          front: `**${entry.title}**\n\n${entry.prompt}`,
          back: entry.content,
        },
        { resetDueNow: true },
      );
      showReviewToast('已加入「复习」抽背本，稍后按遗忘曲线提醒');
    }
    setRevealed(false);
    setCardIndex((i) => i + 1);
  };

  return (
    <div className="space-y-3">
      {/* Amber Banner */}
      <div className="rounded-3xl bg-gradient-to-br from-amber-600 via-amber-500 to-orange-500 p-4 text-white shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1 text-[11px] text-amber-100">
              <Cog className="h-3.5 w-3.5" />
              {bookSubtitle}
            </div>
            <div className="mt-1 text-base font-bold">
              {bookTitle} · 知识点与公式记忆卡
            </div>
          </div>
          <div className="shrink-0 rounded-2xl bg-white/15 px-3 py-1.5 text-right">
            <div className="text-[10px] text-amber-100">已熟练</div>
            <div className="text-lg font-extrabold tabular-nums">
              {masteredCount}/{bookCards.length}
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-2xl bg-black/15 p-1">
          <button
            type="button"
            onClick={() => {
              setSubMode('quiz');
              setRevealed(false);
            }}
            className={`rounded-xl py-1.5 text-xs font-bold transition ${
              subMode === 'quiz' ? 'bg-white text-amber-700' : 'text-amber-50'
            }`}
          >
            逐卡遮挡自测
          </button>
          <button
            type="button"
            onClick={() => setSubMode('lookup')}
            className={`rounded-xl py-1.5 text-xs font-bold transition ${
              subMode === 'lookup' ? 'bg-white text-amber-700' : 'text-amber-50'
            }`}
          >
            全书速查搜索
          </button>
        </div>
      </div>

      {/* Chapter & Star Filter Bar */}
      <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-white p-2.5">
        <ListFilter className="h-3.5 w-3.5 shrink-0 text-amber-600" />
        <select
          aria-label="按章节筛选机械记忆卡"
          value={chapterFilter}
          onChange={(e) => {
            setChapterFilter(e.target.value);
            setCardIndex(0);
            setRevealed(false);
          }}
          className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-amber-500"
        >
          <option value="all">全部章节（{bookCards.length} 张记忆卡）</option>
          {chapters.map((ch) => (
            <option key={ch} value={ch}>
              {ch}（{bookCards.filter((c) => c.chapter === ch).length} 卡）
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            setOnlyStarred((v) => !v);
            setCardIndex(0);
            setRevealed(false);
          }}
          className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold ${
            onlyStarred
              ? 'bg-amber-500 text-white'
              : 'bg-slate-100 text-slate-600'
          }`}
        >
          <Star className={`h-3.5 w-3.5 ${onlyStarred ? 'fill-current' : ''}`} />
          收藏
        </button>
      </div>

      {/* MODE 1: OCCLUSION SELF-TEST */}
      {subMode === 'quiz' ? (
        activeCard ? (
          <div className="space-y-3">
            <div className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-700">
                    {activeCard.chapter}
                  </span>
                  <span className="shrink-0 text-[11px] text-slate-400">
                    {((cardIndex % filteredCards.length) + filteredCards.length) %
                      filteredCards.length +
                      1}
                    /{filteredCards.length}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      MASTERY_BADGE[activeProgress?.mastery ?? 0].cls
                    }`}
                  >
                    {MASTERY_BADGE[activeProgress?.mastery ?? 0].label}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleToggleStar(activeCard)}
                    className={`rounded-xl p-1.5 ${
                      activeProgress?.starred
                        ? 'bg-amber-100 text-amber-500'
                        : 'bg-slate-100 text-slate-400'
                    }`}
                    aria-label="收藏记忆卡"
                  >
                    <Star
                      className={`h-4 w-4 ${
                        activeProgress?.starred ? 'fill-current' : ''
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="mt-3 text-slate-900">
                <MarkdownMath content={`### ${activeCard.title}`} className="text-base" />
              </div>

              {!revealed ? (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-amber-300 bg-amber-50/70 py-6 text-xs font-bold text-amber-800 active:bg-amber-100"
                >
                  <Eye className="h-4 w-4" />
                  先回想核心公式与要点，点击展开完整记忆卡
                </button>
              ) : (
                <div className="mt-3 space-y-3">
                  <div className="rounded-2xl border border-amber-100 bg-slate-50/80 p-3 text-slate-800">
                    <MarkdownMath content={activeCard.content} className="text-xs" />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        onAskAi({
                          personaId: 'mech',
                          prompt: `请围绕西交大机械专硕专业课「${activeCard.bookName} · ${activeCard.title}」，帮我提炼必背口诀，并出 1 道典型简答或计算题让我练习。`,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800"
                    >
                      <Bot className="h-3.5 w-3.5" />
                      让 AI 精讲并出题
                    </button>
                  </div>
                </div>
              )}

              {/* Prev / Next Navigation Row */}
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                <button
                  type="button"
                  onClick={() => {
                    setCardIndex((i) => i - 1);
                    setRevealed(false);
                  }}
                  className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 hover:bg-slate-100"
                >
                  <ChevronLeft className="h-4 w-4" />
                  上一卡
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCardIndex((i) => i + 1);
                    setRevealed(false);
                  }}
                  className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 hover:bg-slate-100"
                >
                  下一卡
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {reviewToast && (
              <div className="rounded-xl bg-slate-800 px-3 py-1.5 text-center text-xs text-white">
                {reviewToast}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => void handleRateCard(activeCard, 0)}
                className="rounded-2xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-700"
              >
                没记住 · 入抽背
              </button>
              <button
                type="button"
                onClick={() => void handleRateCard(activeCard, 1)}
                className="rounded-2xl border border-amber-200 bg-amber-50 py-2.5 text-xs font-bold text-amber-700"
              >
                模糊 · 入抽背
              </button>
              <button
                type="button"
                onClick={() => void handleRateCard(activeCard, 2)}
                className="rounded-2xl border border-emerald-200 bg-emerald-50 py-2.5 text-xs font-bold text-emerald-700"
              >
                已熟练掌握
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-3xl border border-dashed border-slate-200 bg-white py-10 text-center text-xs text-slate-400">
            当前筛选条件下暂无记忆卡（可取消「收藏」查看全部）
          </div>
        )
      ) : (
        /* MODE 2: FULL SEARCHABLE LOOKUP */
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`搜索${bookTitle}知识点或公式（如 自由度 / 欧拉 / 滚动轴承 / 飞轮）...`}
              className="w-full rounded-2xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-amber-500"
            />
          </div>

          <div className="px-1 text-[11px] text-slate-500">
            匹配 {filteredCards.length} 张记忆卡
          </div>

          {filteredCards.map((card) => {
            const p = progressMap.get(card.id);
            return (
              <article
                key={card.id}
                className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                      {card.chapter}
                    </span>
                    <div className="mt-1 text-slate-900">
                      <MarkdownMath content={`**${card.title}**`} className="text-xs" />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleStar(card)}
                    className={`shrink-0 p-1 ${
                      p?.starred ? 'text-amber-500' : 'text-slate-300'
                    }`}
                    aria-label={`收藏 ${card.title}`}
                  >
                    <Star className={`h-3.5 w-3.5 ${p?.starred ? 'fill-current' : ''}`} />
                  </button>
                </div>
                <div className="mt-2 rounded-xl bg-slate-50/90 p-2.5 text-slate-800">
                  <MarkdownMath content={card.content} className="text-xs" />
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
