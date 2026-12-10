import { useMemo, useRef, useState } from 'react';
import {
  Bot,
  Camera,
  CheckCircle2,
  Download,
  Eye,
  Plus,
  RotateCw,
  ScanText,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import { getTodayDateKey } from '../db/seedData';
import { MarkdownMath } from '../components/MarkdownMath';
import {
  ERROR_REASONS,
  type AiDraftPayload,
  type AiPersonaId,
  type ErrorReason,
  type ExplainDraftPayload,
  type Flashcard,
  type MistakeItem,
  type Subject,
} from '../types/models';
import {
  captureNativePhoto,
  compressImageToDataUrl,
  exportTextFile,
  isNativePlatform,
} from '../utils/nativeBridge';
import { hapticSelection } from '../utils/haptics';
import { useSwipeCard } from '../utils/useSwipeCard';
import { formatMistakesAsMarkdown } from '../utils/noteExport';
import {
  calculateNextSrs,
  formatReviewDueText,
  isDueForReview,
  SRS_RATING_META,
  type SrsRating,
} from '../utils/srs';
import { useBackHandler } from '../utils/backHandler';
import { createId } from '../utils/stats';

interface ReviewPageProps {
  subjects: Subject[];
  mistakes: MistakeItem[];
  flashcards: Flashcard[];
  onAskAi: (draft: AiDraftPayload) => void;
  onJumpToExplain: (draft: ExplainDraftPayload) => void;
}

const SRS_DOT_COLOR: Record<SrsRating, string> = {
  again: 'bg-rose-500',
  hard: 'bg-amber-400',
  good: 'bg-[#0F4C81]',
  easy: 'bg-emerald-500',
};

function subjectToPersona(subjectId: string): AiPersonaId {
  if (subjectId === 'math2') return 'math2';
  if (subjectId === 'english2') return 'english2';
  if (subjectId === 'mech-design') return 'mech';
  return 'planner';
}

export function ReviewPage({
  subjects,
  mistakes,
  flashcards,
  onAskAi,
  onJumpToExplain,
}: ReviewPageProps) {
  const [mode, setMode] = useState<'mistakes' | 'flashcards'>('mistakes');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [reasonFilter, setReasonFilter] = useState<'all' | ErrorReason>('all');
  const [onlyDueMistakes, setOnlyDueMistakes] = useState(false);
  const [exportToast, setExportToast] = useState<string | null>(null);

  // Mistake creation modal state
  const [showAddMistake, setShowAddMistake] = useState(false);
  const [mSubjectId, setMSubjectId] = useState<string>('math2');
  const [mTitle, setMTitle] = useState('');
  const [mReason, setMReason] = useState<ErrorReason>('思路卡壳');
  const [mQuestion, setMQuestion] = useState('');
  const [mAnswer, setMAnswer] = useState('');
  const [mImage, setMImage] = useState<string | undefined>(undefined);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [expandedMistakeId, setExpandedMistakeId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Flashcards state
  const [cardView, setCardView] = useState<'study' | 'manage'>('study');
  const [cardCategoryFilter, setCardCategoryFilter] = useState<string>('all');
  const [isFlipped, setIsFlipped] = useState(false);
  const [showAddCard, setShowAddCard] = useState(false);

  useBackHandler(showAddMistake || showAddCard, () => {
    setShowAddMistake(false);
    setShowAddCard(false);
  });
  useBackHandler(Boolean(previewImage), () => {
    setPreviewImage(null);
  });
  const [cSubjectId, setCSubjectId] = useState<string>('english2');
  const [cCategory, setCCategory] = useState('英语二高频词');
  const [cFront, setCFront] = useState('');
  const [cBack, setCBack] = useState('');
  const [cExample, setCExample] = useState('');

  const enabledSubjects = useMemo(
    () => subjects.filter((s) => s.enabled).sort((a, b) => a.order - b.order),
    [subjects],
  );
  const subjectMap = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects],
  );

  const now = Date.now();

  const filteredMistakes = useMemo(() => {
    return mistakes
      .filter((m) => (subjectFilter === 'all' ? true : m.subjectId === subjectFilter))
      .filter((m) => (reasonFilter === 'all' ? true : m.errorReason === reasonFilter))
      .filter((m) => (onlyDueMistakes ? isDueForReview(m.nextReviewAt, now) : true))
      .sort((a, b) => a.nextReviewAt - b.nextReviewAt);
  }, [mistakes, subjectFilter, reasonFilter, onlyDueMistakes, now]);

  const handleExportMistakes = async () => {
    if (filteredMistakes.length === 0) return;
    const labelParts = [
      subjectFilter === 'all' ? '全部科目' : subjectMap.get(subjectFilter)?.shortName,
      reasonFilter === 'all' ? '' : reasonFilter,
      onlyDueMistakes ? '到期复习' : '',
    ].filter(Boolean);
    const md = formatMistakesAsMarkdown({
      mistakes: filteredMistakes,
      subjects,
      filterLabel: labelParts.join(' · '),
    });
    const res = await exportTextFile(
      `selfproving-错题本-${getTodayDateKey()}.md`,
      md,
      'text/markdown;charset=utf-8',
      '导出错题复盘清单',
    );
    setExportToast(
      res.method === 'share'
        ? `已导出 ${filteredMistakes.length} 道错题笔记`
        : `已下载错题清单（${filteredMistakes.length} 道）`,
    );
    setTimeout(() => setExportToast(null), 2600);
  };

  const subjectScopedCards = useMemo(() => {
    return flashcards
      .filter((c) => (subjectFilter === 'all' ? true : c.subjectId === subjectFilter))
      .sort((a, b) => a.nextReviewAt - b.nextReviewAt);
  }, [flashcards, subjectFilter]);

  const cardCategories = useMemo(() => {
    const set = new Set<string>();
    for (const c of subjectScopedCards) {
      if (c.category) set.add(c.category);
    }
    return Array.from(set);
  }, [subjectScopedCards]);

  const filteredCards = useMemo(() => {
    if (cardCategoryFilter === 'all') return subjectScopedCards;
    return subjectScopedCards.filter((c) => c.category === cardCategoryFilter);
  }, [subjectScopedCards, cardCategoryFilter]);

  const dueCards = useMemo(
    () => filteredCards.filter((c) => isDueForReview(c.nextReviewAt, now)),
    [filteredCards, now],
  );

  const activeCard = dueCards[0] ?? null;

  const handlePickPhoto = async () => {
    if (isNativePlatform()) {
      const captured = await captureNativePhoto();
      if (captured) setMImage(captured);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setMImage(compressed);
    } catch {
      // Ignore failed decode
    } finally {
      e.target.value = '';
    }
  };

  const handleAddMistake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mTitle.trim() && !mQuestion.trim() && !mImage) return;
    const ts = Date.now();
    await db.mistakes.add({
      id: createId('mistake'),
      subjectId: mSubjectId,
      title: mTitle.trim() || '未命名错题',
      questionText: mQuestion.trim(),
      answerNote: mAnswer.trim(),
      imageDataUrl: mImage,
      errorReason: mReason,
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
      nextReviewAt: ts,
      createdAt: ts,
    });
    setMTitle('');
    setMQuestion('');
    setMAnswer('');
    setMImage(undefined);
    setShowAddMistake(false);
  };

  const handleRateMistake = async (item: MistakeItem, rating: SrsRating) => {
    const nextSrs = calculateNextSrs(item, rating);
    await db.mistakes.update(item.id, nextSrs);
  };

  const handleDeleteMistake = async (id: string) => {
    await db.mistakes.delete(id);
  };

  const handleRateCard = async (card: Flashcard, rating: SrsRating) => {
    const nextSrs = calculateNextSrs(card, rating);
    await db.flashcards.update(card.id, nextSrs);
    setIsFlipped(false);
  };

  const handleAddFlashcard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cFront.trim() || !cBack.trim()) return;
    const ts = Date.now();
    await db.flashcards.add({
      id: createId('fc'),
      subjectId: cSubjectId,
      category: cCategory.trim() || '自定义卡片',
      front: cFront.trim(),
      back: cBack.trim(),
      example: cExample.trim() || undefined,
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
      nextReviewAt: ts,
      createdAt: ts,
    });
    setCFront('');
    setCBack('');
    setCExample('');
    setShowAddCard(false);
  };

  const dueMistakesCount = mistakes.filter((m) => isDueForReview(m.nextReviewAt, now)).length;
  const totalDueCardsCount = flashcards.filter((c) => isDueForReview(c.nextReviewAt, now)).length;

  const cardSwipe = useSwipeCard({
    enabled: cardView === 'study' && Boolean(activeCard),
    onSwipeRight: () => {
      if (activeCard) void handleRateCard(activeCard, 'good');
    },
    onSwipeLeft: () => {
      if (activeCard) void handleRateCard(activeCard, 'again');
    },
  });

  return (
    <div className="space-y-3 pb-28 pt-1">
      {/* Apple-Style Segmented Control */}
      <div className="grid grid-cols-2 rounded-xl bg-black/[0.05] p-0.5">
        <button
          type="button"
          onClick={() => setMode('mistakes')}
          className={`rounded-[10px] py-1.5 text-xs font-semibold transition ${
            mode === 'mistakes'
              ? 'bg-white text-zinc-900 shadow-2xs'
              : 'text-zinc-500'
          }`}
        >
          错题本（待复 {dueMistakesCount}）
        </button>
        <button
          type="button"
          onClick={() => setMode('flashcards')}
          className={`rounded-[10px] py-1.5 text-xs font-semibold transition ${
            mode === 'flashcards'
              ? 'bg-white text-zinc-900 shadow-2xs'
              : 'text-zinc-500'
          }`}
        >
          抽背卡片（待背 {totalDueCardsCount}）
        </button>
      </div>

      {/* Compact Subject Filter Pills */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={() => {
            setSubjectFilter('all');
            setCardCategoryFilter('all');
            setIsFlipped(false);
          }}
          className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
            subjectFilter === 'all'
              ? 'bg-zinc-900 text-white'
              : 'bg-white text-zinc-600 ring-1 ring-black/[0.06]'
          }`}
        >
          全部科目
        </button>
        {enabledSubjects.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => {
              setSubjectFilter(s.id);
              setCardCategoryFilter('all');
              setIsFlipped(false);
            }}
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              subjectFilter === s.id
                ? 'bg-zinc-900 text-white'
                : 'bg-white text-zinc-600 ring-1 ring-black/[0.06]'
            }`}
          >
            {s.shortName}
          </button>
        ))}
      </div>

      {/* MISTAKES MODE */}
      {mode === 'mistakes' && (
        <div className="space-y-3">
          {/* Compact Single Action + Reason Filter Row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <select
                value={reasonFilter}
                onChange={(e) => setReasonFilter(e.target.value as 'all' | ErrorReason)}
                className="rounded-xl border border-black/[0.07] bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 outline-none"
              >
                <option value="all">全部错因</option>
                {ERROR_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <label className="inline-flex shrink-0 items-center gap-1 text-[11px] text-zinc-500">
                <input
                  type="checkbox"
                  checked={onlyDueMistakes}
                  onChange={(e) => setOnlyDueMistakes(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-zinc-900"
                />
                仅到期
              </label>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {filteredMistakes.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleExportMistakes()}
                  className="inline-flex items-center gap-1 rounded-full border border-black/[0.07] bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-600"
                >
                  <Download className="h-3 w-3" />
                  导出
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAddMistake((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-white active:scale-95"
              >
                <Plus className="h-3.5 w-3.5" />
                录入
              </button>
            </div>
          </div>

          {exportToast && (
            <div className="rounded-xl bg-zinc-900 px-3 py-1.5 text-center text-xs text-white">
              {exportToast}
            </div>
          )}

          {showAddMistake && (
            <form
              onSubmit={handleAddMistake}
              className="animate-sheet-up apple-card space-y-2.5 rounded-2xl p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-zinc-900">新建错题记录</span>
                <button
                  type="button"
                  onClick={() => setShowAddMistake(false)}
                  className="text-zinc-400 hover:text-zinc-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={mSubjectId}
                  onChange={(e) => setMSubjectId(e.target.value)}
                  className="rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-xs text-zinc-800 outline-none focus:border-[#0F4C81] focus:bg-white"
                >
                  {enabledSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  value={mReason}
                  onChange={(e) => setMReason(e.target.value as ErrorReason)}
                  className="rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-xs text-zinc-800 outline-none focus:border-[#0F4C81] focus:bg-white"
                >
                  {ERROR_REASONS.map((r) => (
                    <option key={r} value={r}>
                      错因：{r}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                value={mTitle}
                onChange={(e) => setMTitle(e.target.value)}
                placeholder="错题标题（如：2023数二二重积分交换次序 / 斜齿轮轴向力判错）"
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
              />
              <textarea
                rows={3}
                value={mQuestion}
                onChange={(e) => setMQuestion(e.target.value)}
                placeholder="题干描述（可选，支持 Markdown 与 $LaTeX$ 公式）"
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
              />
              <textarea
                rows={2}
                value={mAnswer}
                onChange={(e) => setMAnswer(e.target.value)}
                placeholder="正确思路与复盘心得（可选）"
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
              />

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handlePickPhoto}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-700"
                >
                  <Camera className="h-4 w-4 text-[#0F4C81]" />
                  {mImage ? '更换题目图片' : '拍照 / 选题目图片'}
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white"
                >
                  保存到错题本
                </button>
              </div>

              {mImage && (
                <div className="relative inline-block">
                  <img
                    src={mImage}
                    alt="题目预览"
                    className="max-h-36 rounded-xl border border-zinc-200 object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setMImage(undefined)}
                    className="absolute -right-2 -top-2 rounded-full bg-zinc-900 p-1 text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </form>
          )}

          {filteredMistakes.length === 0 ? (
            <div className="apple-card rounded-2xl px-6 py-11 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#0F4C81]/15 bg-[#0F4C81]/6 text-[#0F4C81]">
                <ScanText className="h-5 w-5 stroke-[1.4]" />
              </div>
              <div className="font-editorial-serif mt-3.5 text-[15px] font-bold tracking-tight text-zinc-900">
                Clean Slate · 暂无错题积压
              </div>
              <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-zinc-500">
                做高数、机械设计基础或英语二真题遇到卡壳时，拍照或记下公式，系统会按艾宾浩斯周期提醒你复盘
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredMistakes.map((item) => {
                const subj = subjectMap.get(item.subjectId);
                const due = isDueForReview(item.nextReviewAt, now);
                const expanded = expandedMistakeId === item.id;
                return (
                  <article
                    key={item.id}
                    className="apple-card rounded-2xl p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {subj && (
                            <span
                              className="rounded-md px-1.5 py-0.5 text-[10px] font-bold text-white"
                              style={{ backgroundColor: subj.color }}
                            >
                              {subj.shortName}
                            </span>
                          )}
                          <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
                            {item.errorReason}
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                              due
                                ? 'bg-rose-50 text-rose-600'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {formatReviewDueText(item.nextReviewAt, now)}
                          </span>
                        </div>
                        <h3 className="mt-1.5 text-sm font-bold text-zinc-900">
                          {item.title}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteMistake(item.id)}
                        className="rounded-lg p-1 text-zinc-300 hover:text-rose-500"
                        aria-label="删除错题"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {item.questionText && (
                      <div className="mt-2 rounded-xl bg-zinc-50 p-2.5 text-zinc-700">
                        <MarkdownMath content={item.questionText} className="text-xs" />
                      </div>
                    )}

                    {item.imageDataUrl && (
                      <button
                        type="button"
                        onClick={() => setPreviewImage(item.imageDataUrl ?? null)}
                        className="mt-2 block overflow-hidden rounded-xl border border-zinc-200/80"
                      >
                        <img
                          src={item.imageDataUrl}
                          alt={item.title}
                          className="max-h-44 w-full bg-zinc-50 object-contain"
                        />
                      </button>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedMistakeId(expanded ? null : item.id)
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {expanded ? '收起解析与打分' : '查看解析 / 复盘打分'}
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onJumpToExplain({
                              subjectId: item.subjectId,
                              mode: 'practice',
                              mistakeId: item.id,
                              prompt: `请按「举一反三」模式帮我复盘这道错题（历史错因：${item.errorReason}），先讲透原题关键卡点，再出一道同考点变式题考我：\n题目：${item.title}\n${item.questionText ? `题干：${item.questionText}\n` : ''}${item.answerNote ? `我的旧笔记：${item.answerNote}` : ''}`,
                              imageDataUrl: item.imageDataUrl,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-xl bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200/80"
                        >
                          <ScanText className="h-3.5 w-3.5" />
                          讲解变式
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onAskAi({
                              personaId: subjectToPersona(item.subjectId),
                              prompt: `请帮我深度解析这道${subj?.shortName ?? ''}错题（错因：${item.errorReason}）：\n题目：${item.title}\n${item.questionText ? `题干：${item.questionText}\n` : ''}${item.answerNote ? `我之前的笔记：${item.answerNote}` : '请给出分步解析、易错提醒及同类题解题方法。'}`,
                              imageDataUrl: item.imageDataUrl,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-xl bg-[#0F4C81]/10 px-2.5 py-1 text-xs font-semibold text-[#0F4C81]"
                        >
                          <Bot className="h-3.5 w-3.5" />
                          AI 助教
                        </button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="mt-3 space-y-2.5 border-t border-zinc-100 pt-3">
                        <div className="rounded-xl bg-zinc-50 p-2.5 text-zinc-700">
                          <div className="mb-1 text-[11px] font-bold text-[#0F4C81]">
                            复盘解析
                          </div>
                          {item.answerNote ? (
                            <MarkdownMath content={item.answerNote} className="text-xs" />
                          ) : (
                            <p className="text-xs text-zinc-400">
                              暂无解析笔记，可点上方「AI 助教」生成解析
                            </p>
                          )}
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {(['again', 'hard', 'good', 'easy'] as SrsRating[]).map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => handleRateMistake(item, r)}
                              className="apple-card flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-zinc-900 transition active:scale-95"
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${SRS_DOT_COLOR[r]}`} />
                              {SRS_RATING_META[r].label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* FLASHCARDS MODE */}
      {mode === 'flashcards' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setCardView('study')}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  cardView === 'study'
                    ? 'bg-[#0F4C81] text-white'
                    : 'bg-white text-zinc-600 ring-1 ring-black/[0.06]'
                }`}
              >
                抽背模式 ({dueCards.length})
              </button>
              <button
                type="button"
                onClick={() => setCardView('manage')}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  cardView === 'manage'
                    ? 'bg-[#0F4C81] text-white'
                    : 'bg-white text-zinc-600 ring-1 ring-black/[0.06]'
                }`}
              >
                全部卡片 ({filteredCards.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowAddCard((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81]/10 px-3 py-1 text-xs font-semibold text-[#0F4C81]"
            >
              <Plus className="h-3.5 w-3.5" />
              新卡片
            </button>
          </div>

          {cardCategories.length > 1 && (
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => {
                  setCardCategoryFilter('all');
                  setIsFlipped(false);
                }}
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                  cardCategoryFilter === 'all'
                    ? 'bg-[#0F4C81] text-white'
                    : 'bg-white text-zinc-600 ring-1 ring-black/[0.06]'
                }`}
              >
                全部分类 ({subjectScopedCards.length})
              </button>
              {cardCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setCardCategoryFilter(cat);
                    setIsFlipped(false);
                  }}
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                    cardCategoryFilter === cat
                      ? 'bg-[#0F4C81] text-white'
                      : 'bg-white text-zinc-600 ring-1 ring-black/[0.06]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {showAddCard && (
            <form
              onSubmit={handleAddFlashcard}
              className="animate-sheet-up apple-card space-y-2.5 rounded-2xl p-4"
            >
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={cSubjectId}
                  onChange={(e) => setCSubjectId(e.target.value)}
                  className="rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-xs text-zinc-800 outline-none focus:border-[#0F4C81] focus:bg-white"
                >
                  {enabledSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={cCategory}
                  onChange={(e) => setCCategory(e.target.value)}
                  placeholder="分类（如 英语二高频词 / 机械公式）"
                  className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-2.5 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
                />
              </div>
              <textarea
                rows={2}
                value={cFront}
                onChange={(e) => setCFront(e.target.value)}
                placeholder="正面：单词 / 提问 / 公式名称（支持 $LaTeX$）"
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
              />
              <textarea
                rows={3}
                value={cBack}
                onChange={(e) => setCBack(e.target.value)}
                placeholder="背面：释义 / 公式推导 / 核心要点（支持 $LaTeX$）"
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
              />
              <input
                type="text"
                value={cExample}
                onChange={(e) => setCExample(e.target.value)}
                placeholder="例句或补充提示（可选）"
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddCard(false)}
                  className="px-3 py-1.5 text-xs text-zinc-500"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#0F4C81] px-4 py-1.5 text-xs font-semibold text-white"
                >
                  保存卡片
                </button>
              </div>
            </form>
          )}

          {cardView === 'study' ? (
            activeCard ? (
              <div className="space-y-3 overflow-x-clip">
                <div
                  key={`${activeCard.id}-${isFlipped ? 'back' : 'front'}`}
                  {...cardSwipe.handlers}
                  style={cardSwipe.cardStyle}
                  onClick={() => {
                    if (cardSwipe.shouldSuppressClick()) return;
                    void hapticSelection();
                    setIsFlipped((f) => !f);
                  }}
                  className="animate-card-flip apple-card relative min-h-[260px] cursor-pointer overflow-hidden rounded-2xl p-5 select-none active:scale-[0.99]"
                >
                  {cardSwipe.swipeDirection && (
                    <div
                      className={`pointer-events-none absolute inset-0 flex items-start justify-center pt-3 ${
                        cardSwipe.swipeDirection === 'right'
                          ? 'bg-emerald-500/10'
                          : 'bg-rose-500/10'
                      }`}
                      style={{ opacity: Math.min(1, cardSwipe.swipeProgress * 1.15) }}
                    >
                      <span
                        className={`rounded-full px-3 py-0.5 text-[11px] font-bold tracking-wide ${
                          cardSwipe.swipeDirection === 'right'
                            ? 'bg-emerald-500/15 text-emerald-700'
                            : 'bg-rose-500/15 text-rose-600'
                        }`}
                      >
                        {cardSwipe.swipeDirection === 'right' ? '记住 · 推进 →' : '← 模糊 · 再看'}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-xs">
                    <span
                      className="rounded-full px-2.5 py-0.5 font-semibold text-white"
                      style={{
                        backgroundColor:
                          subjectMap.get(activeCard.subjectId)?.color ?? '#0F4C81',
                      }}
                    >
                      {activeCard.category}
                    </span>
                    <span className="inline-flex items-center gap-1 text-zinc-400">
                      <RotateCw className="h-3.5 w-3.5" />
                      {isFlipped ? '点击收起' : '点击翻面'}
                    </span>
                  </div>

                  <div className="mt-5">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                      题目 / 词条
                    </div>
                    <div className="mt-1.5 text-base font-semibold text-zinc-900">
                      <MarkdownMath content={activeCard.front} className="text-base" />
                    </div>
                  </div>

                  {isFlipped ? (
                    <div className="mt-5 border-t border-zinc-100 pt-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#0F4C81]">
                        答案与解析
                      </div>
                      <div className="mt-1.5 text-zinc-800">
                        <MarkdownMath content={activeCard.back} />
                      </div>
                      {activeCard.example && (
                        <div className="mt-3 rounded-xl bg-zinc-50 p-2.5 text-xs text-zinc-600">
                          <MarkdownMath content={activeCard.example} className="text-xs" />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-12 text-center text-xs text-zinc-400">
                      先在脑中回想答案，再点击卡片查看解析
                    </div>
                  )}
                </div>

                {isFlipped && (
                  <div className="grid grid-cols-4 gap-2">
                    {(['again', 'hard', 'good', 'easy'] as SrsRating[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => handleRateCard(activeCard, r)}
                        className="apple-card flex flex-col items-center rounded-2xl py-2.5 transition active:scale-95"
                      >
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                          <span className={`h-1.5 w-1.5 rounded-full ${SRS_DOT_COLOR[r]}`} />
                          {SRS_RATING_META[r].label}
                        </span>
                        <span className="mt-0.5 text-[10px] text-zinc-400">
                          {SRS_RATING_META[r].hint}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="apple-card rounded-2xl px-6 py-11 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#0F4C81]/15 bg-[#0F4C81]/6 text-[#0F4C81]">
                  <CheckCircle2 className="h-5 w-5 stroke-[1.4]" />
                </div>
                <div className="font-editorial-serif mt-3.5 text-[15px] font-bold tracking-tight text-zinc-900">
                  {flashcards.length === 0
                    ? 'Quiet Desk · 抽背本零积压'
                    : 'All Clear · 今日待抽背已清零'}
                </div>
                <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-zinc-500">
                  {flashcards.length === 0
                    ? '在「考纲」刷数二公式、机械卡或红宝书时标为「没记住 / 模糊 / 收藏」，或在 AI 讲解点「存为卡片」，都会自动汇集到这里按遗忘曲线提醒抽背。'
                    : '可以切换其他科目，或点击右上角「+ 新卡片」继续积累自定义卡片。'}
                </p>
              </div>
            )
          ) : (
            <div className="space-y-2">
              {filteredCards.map((card) => (
                <div
                  key={card.id}
                  className="apple-card flex items-start justify-between gap-3 rounded-2xl p-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[10px]">
                      <span
                        className="rounded px-1.5 py-0.5 font-semibold text-white"
                        style={{
                          backgroundColor:
                            subjectMap.get(card.subjectId)?.color ?? '#0F4C81',
                        }}
                      >
                        {card.category}
                      </span>
                      <span className="text-zinc-400">
                        {formatReviewDueText(card.nextReviewAt, now)}
                      </span>
                    </div>
                    <div className="mt-1.5 text-zinc-900">
                      <MarkdownMath content={card.front} className="text-xs font-semibold" />
                    </div>
                    <div className="mt-1 text-zinc-500">
                      <MarkdownMath content={card.back} className="text-xs" />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => db.flashcards.delete(card.id)}
                    className="shrink-0 p-1 text-zinc-300 hover:text-rose-500"
                    aria-label="删除卡片"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
        >
          <img
            src={previewImage}
            alt="放大查看"
            className="max-h-[85vh] max-w-full rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
