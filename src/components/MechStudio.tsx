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
  0: { label: '待背', cls: 'bg-zinc-100 text-zinc-500' },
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

  const mechPct = Math.round(
    (masteredCount / Math.max(1, bookCards.length)) * 100,
  );

  return (
    <div className="space-y-3">
      {/* Minimalist Mech Summary & Mode Switch */}
      <div className="apple-card rounded-2xl p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400">
              <Cog className="h-3 w-3" />
              <span className="truncate">{bookSubtitle}</span>
            </div>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="text-base font-bold text-zinc-900 tabular-nums">
                {bookTitle} · 已熟练 {masteredCount}/{bookCards.length}
              </span>
              <span className="text-[11px] text-zinc-400 tabular-nums">{mechPct}%</span>
            </div>
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-0.5 rounded-xl bg-black/[0.045] p-0.5">
            <button
              type="button"
              onClick={() => {
                setSubMode('quiz');
                setRevealed(false);
              }}
              className={`rounded-[9px] px-2.5 py-1 text-[11px] font-semibold transition ${
                subMode === 'quiz' ? 'bg-white text-zinc-900 shadow-2xs' : 'text-zinc-500'
              }`}
            >
              遮挡自测
            </button>
            <button
              type="button"
              onClick={() => setSubMode('lookup')}
              className={`rounded-[9px] px-2.5 py-1 text-[11px] font-semibold transition ${
                subMode === 'lookup' ? 'bg-white text-zinc-900 shadow-2xs' : 'text-zinc-500'
              }`}
            >
              全书速查
            </button>
          </div>
        </div>
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
          <div
            className="h-full rounded-full bg-[#0F4C81] transition-all duration-500"
            style={{ width: `${mechPct}%` }}
          />
        </div>
      </div>

      {/* Chapter & Star Filter Bar */}
      <div className="apple-card flex items-center gap-2 rounded-2xl p-2">
        <ListFilter className="ml-1 h-3.5 w-3.5 shrink-0 text-zinc-400" />
        <select
          aria-label="按章节筛选机械记忆卡"
          value={chapterFilter}
          onChange={(e) => {
            setChapterFilter(e.target.value);
            setCardIndex(0);
            setRevealed(false);
          }}
          className="min-w-0 flex-1 rounded-xl border border-black/[0.06] bg-[#F9F9F7] px-2.5 py-1.5 text-xs text-zinc-700 outline-none focus:border-[#0F4C81]"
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
          className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
            onlyStarred
              ? 'bg-amber-500 text-white'
              : 'bg-zinc-100 text-zinc-600'
          }`}
        >
          <Star className={`h-3.5 w-3.5 ${onlyStarred ? 'fill-current' : ''}`} />
          收藏
        </button>
      </div>

      {/* MODE 1: OCCLUSION SELF-TEST */}
      {subMode === 'quiz' ? (
        activeCard ? (
          <div className="space-y-2.5">
            <div className="apple-card rounded-2xl p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate rounded-full bg-[#0F4C81]/8 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F4C81]">
                    {activeCard.chapter}
                  </span>
                  <span className="shrink-0 text-[11px] text-zinc-400 tabular-nums">
                    {((cardIndex % filteredCards.length) + filteredCards.length) %
                      filteredCards.length +
                      1}
                    /{filteredCards.length}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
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
                    className={`rounded-xl p-1.5 transition ${
                      activeProgress?.starred
                        ? 'bg-amber-50 text-amber-500'
                        : 'bg-zinc-100 text-zinc-400'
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

              <div className="mt-3 text-zinc-900">
                <MarkdownMath content={`### ${activeCard.title}`} className="text-base" />
              </div>

              {!revealed ? (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-black/[0.12] bg-[#F9F9F7] py-6 text-xs font-semibold text-[#0F4C81] active:bg-zinc-100"
                >
                  <Eye className="h-4 w-4" />
                  先回想核心公式与要点，点击展开完整记忆卡
                </button>
              ) : (
                <div className="mt-3 space-y-3">
                  <div className="rounded-xl border border-black/[0.06] bg-[#F9F9F7] p-3 text-zinc-800">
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
                      className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81]/8 px-3 py-1.5 text-xs font-semibold text-[#0F4C81]"
                    >
                      <Bot className="h-3.5 w-3.5" />
                      让 AI 精讲并出题
                    </button>
                  </div>
                </div>
              )}

              {/* Prev / Next Navigation Row */}
              <div className="mt-4 flex items-center justify-between border-t border-black/[0.05] pt-2.5 text-xs text-zinc-500">
                <button
                  type="button"
                  onClick={() => {
                    setCardIndex((i) => i - 1);
                    setRevealed(false);
                  }}
                  className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 hover:bg-zinc-100"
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
                  className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 hover:bg-zinc-100"
                >
                  下一卡
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {reviewToast && (
              <div className="rounded-xl bg-zinc-900 px-3 py-1.5 text-center text-xs text-white">
                {reviewToast}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => void handleRateCard(activeCard, 0)}
                className="apple-card flex flex-col items-center rounded-2xl py-2.5 transition active:scale-95"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                  没记住
                </span>
                <span className="mt-0.5 text-[10px] text-zinc-400">加入抽背</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRateCard(activeCard, 1)}
                className="apple-card flex flex-col items-center rounded-2xl py-2.5 transition active:scale-95"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                  模糊
                </span>
                <span className="mt-0.5 text-[10px] text-zinc-400">加入抽背</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRateCard(activeCard, 2)}
                className="apple-card flex flex-col items-center rounded-2xl py-2.5 transition active:scale-95"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  已熟练
                </span>
                <span className="mt-0.5 text-[10px] text-zinc-400">标记掌握</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="apple-card rounded-2xl border-dashed py-10 text-center text-xs text-zinc-400">
            当前筛选条件下暂无记忆卡（可取消「收藏」查看全部）
          </div>
        )
      ) : (
        /* MODE 2: FULL SEARCHABLE LOOKUP */
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`搜索${bookTitle}知识点或公式（如 自由度 / 欧拉 / 滚动轴承 / 飞轮）...`}
              className="w-full rounded-2xl border border-black/[0.07] bg-white py-2 pl-9 pr-3 text-xs text-zinc-800 outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="px-1 text-[11px] text-zinc-400 tabular-nums">
            匹配 {filteredCards.length} 张记忆卡
          </div>

          {filteredCards.map((card) => {
            const p = progressMap.get(card.id);
            return (
              <article
                key={card.id}
                className="apple-card rounded-2xl p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="inline-block rounded-full bg-[#0F4C81]/8 px-2 py-0.5 text-[10px] font-semibold text-[#0F4C81]">
                      {card.chapter}
                    </span>
                    <div className="mt-1.5 text-zinc-900">
                      <MarkdownMath content={`**${card.title}**`} className="text-xs" />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleStar(card)}
                    className={`shrink-0 p-1 ${
                      p?.starred ? 'text-amber-500' : 'text-zinc-300'
                    }`}
                    aria-label={`收藏 ${card.title}`}
                  >
                    <Star className={`h-3.5 w-3.5 ${p?.starred ? 'fill-current' : ''}`} />
                  </button>
                </div>
                <div className="mt-2 rounded-xl bg-[#F6F6F3] p-2.5 text-zinc-800">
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
