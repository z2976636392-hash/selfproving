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
import { formatMistakesAsMarkdown } from '../utils/noteExport';
import {
  calculateNextSrs,
  formatReviewDueText,
  isDueForReview,
  SRS_RATING_META,
  type SrsRating,
} from '../utils/srs';
import { createId } from '../utils/stats';

interface ReviewPageProps {
  subjects: Subject[];
  mistakes: MistakeItem[];
  flashcards: Flashcard[];
  onAskAi: (draft: AiDraftPayload) => void;
  onJumpToExplain: (draft: ExplainDraftPayload) => void;
}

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

  return (
    <div className="space-y-4 pb-24">
      {/* Mode Segmented Control */}
      <div className="grid grid-cols-2 rounded-2xl bg-slate-200/70 p-1">
        <button
          type="button"
          onClick={() => setMode('mistakes')}
          className={`rounded-xl py-2 text-xs font-bold transition ${
            mode === 'mistakes'
              ? 'bg-white text-[#0F4C81] shadow-xs'
              : 'text-slate-600'
          }`}
        >
          错题本（待复 {dueMistakesCount}）
        </button>
        <button
          type="button"
          onClick={() => setMode('flashcards')}
          className={`rounded-xl py-2 text-xs font-bold transition ${
            mode === 'flashcards'
              ? 'bg-white text-[#0F4C81] shadow-xs'
              : 'text-slate-600'
          }`}
        >
          抽背卡片（待背 {totalDueCardsCount}）
        </button>
      </div>

      {/* Shared Subject Filter Pills */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => {
            setSubjectFilter('all');
            setCardCategoryFilter('all');
            setIsFlipped(false);
          }}
          className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
            subjectFilter === 'all'
              ? 'bg-slate-800 text-white'
              : 'bg-white text-slate-600 ring-1 ring-slate-200'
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
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
              subjectFilter === s.id
                ? 'text-white'
                : 'bg-white text-slate-600 ring-1 ring-slate-200'
            }`}
            style={subjectFilter === s.id ? { backgroundColor: s.color } : undefined}
          >
            {s.shortName}
          </button>
        ))}
      </div>

      {/* MISTAKES MODE */}
      {mode === 'mistakes' && (
        <div className="space-y-3">
          {/* Error reason filter pills */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setReasonFilter('all')}
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                reasonFilter === 'all'
                  ? 'bg-[#0F4C81] text-white'
                  : 'bg-white text-slate-500 ring-1 ring-slate-200'
              }`}
            >
              全部错因
            </button>
            {ERROR_REASONS.map((reason) => (
              <button
                key={reason}
                type="button"
                onClick={() => setReasonFilter(reason)}
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  reasonFilter === reason
                    ? 'bg-amber-600 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200'
                }`}
              >
                {reason}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={onlyDueMistakes}
                onChange={(e) => setOnlyDueMistakes(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#0F4C81]"
              />
              只看到期复习
            </label>
            <div className="flex items-center gap-1.5">
              {filteredMistakes.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleExportMistakes()}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 active:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  导出 .md
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAddMistake((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs active:scale-95"
              >
                <Plus className="h-3.5 w-3.5" />
                录入错题
              </button>
            </div>
          </div>

          {exportToast && (
            <div className="rounded-xl bg-slate-800 px-3 py-1.5 text-center text-xs text-white">
              {exportToast}
            </div>
          )}

          {showAddMistake && (
            <form
              onSubmit={handleAddMistake}
              className="space-y-2.5 rounded-3xl border border-sky-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-800">新建错题记录</span>
                <button
                  type="button"
                  onClick={() => setShowAddMistake(false)}
                  className="text-slate-400"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={mSubjectId}
                  onChange={(e) => setMSubjectId(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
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
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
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
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
              />
              <textarea
                rows={3}
                value={mQuestion}
                onChange={(e) => setMQuestion(e.target.value)}
                placeholder="题干描述（可选，支持 Markdown 与 $LaTeX$ 公式）"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
              />
              <textarea
                rows={2}
                value={mAnswer}
                onChange={(e) => setMAnswer(e.target.value)}
                placeholder="正确思路与复盘心得（可选）"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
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
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700"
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
                    className="max-h-36 rounded-xl border border-slate-200 object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setMImage(undefined)}
                    className="absolute -right-2 -top-2 rounded-full bg-slate-800 p-1 text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </form>
          )}

          {filteredMistakes.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center">
              <div className="text-sm font-semibold text-slate-700">暂无符合条件的错题</div>
              <p className="mt-1 text-xs text-slate-400">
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
                    className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs"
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
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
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
                        <h3 className="mt-1.5 text-sm font-bold text-slate-800">
                          {item.title}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteMistake(item.id)}
                        className="rounded-lg p-1 text-slate-300 hover:text-rose-500"
                        aria-label="删除错题"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {item.questionText && (
                      <div className="mt-2 rounded-xl bg-slate-50 p-2.5 text-slate-700">
                        <MarkdownMath content={item.questionText} className="text-xs" />
                      </div>
                    )}

                    {item.imageDataUrl && (
                      <button
                        type="button"
                        onClick={() => setPreviewImage(item.imageDataUrl ?? null)}
                        className="mt-2 block overflow-hidden rounded-xl border border-slate-200"
                      >
                        <img
                          src={item.imageDataUrl}
                          alt={item.title}
                          className="max-h-44 w-full object-contain bg-slate-50"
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
                      <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3">
                        <div className="rounded-xl bg-emerald-50/60 p-2.5 text-slate-700">
                          <div className="mb-1 text-[11px] font-bold text-emerald-800">
                            复盘解析
                          </div>
                          {item.answerNote ? (
                            <MarkdownMath content={item.answerNote} className="text-xs" />
                          ) : (
                            <p className="text-xs text-slate-400">
                              暂无解析笔记，可点上方「AI 解析此题」生成解析
                            </p>
                          )}
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {(['again', 'hard', 'good', 'easy'] as SrsRating[]).map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => handleRateMistake(item, r)}
                              className={`rounded-xl border py-1.5 text-center text-xs font-semibold ${SRS_RATING_META[r].colorClass}`}
                            >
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
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  cardView === 'study'
                    ? 'bg-[#0F4C81] text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200'
                }`}
              >
                抽背模式 ({dueCards.length})
              </button>
              <button
                type="button"
                onClick={() => setCardView('manage')}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  cardView === 'manage'
                    ? 'bg-[#0F4C81] text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200'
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
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  cardCategoryFilter === 'all'
                    ? 'bg-[#0F4C81] text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200'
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
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    cardCategoryFilter === cat
                      ? 'bg-[#0F4C81] text-white'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200'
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
              className="space-y-2.5 rounded-3xl border border-sky-200 bg-white p-4 shadow-sm"
            >
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={cSubjectId}
                  onChange={(e) => setCSubjectId(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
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
                  className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                />
              </div>
              <textarea
                rows={2}
                value={cFront}
                onChange={(e) => setCFront(e.target.value)}
                placeholder="正面：单词 / 提问 / 公式名称（支持 $LaTeX$）"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <textarea
                rows={3}
                value={cBack}
                onChange={(e) => setCBack(e.target.value)}
                placeholder="背面：释义 / 公式推导 / 核心要点（支持 $LaTeX$）"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={cExample}
                onChange={(e) => setCExample(e.target.value)}
                placeholder="例句或补充提示（可选）"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddCard(false)}
                  className="px-3 py-1.5 text-xs text-slate-500"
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
              <div className="space-y-3">
                <div
                  onClick={() => setIsFlipped((f) => !f)}
                  className="min-h-[260px] cursor-pointer rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm transition active:scale-[0.99]"
                >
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
                    <span className="inline-flex items-center gap-1 text-slate-400">
                      <RotateCw className="h-3.5 w-3.5" />
                      点击翻面
                    </span>
                  </div>

                  <div className="mt-5">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      题目 / 词条
                    </div>
                    <div className="mt-1.5 text-base font-semibold text-slate-900">
                      <MarkdownMath content={activeCard.front} className="text-base" />
                    </div>
                  </div>

                  {isFlipped ? (
                    <div className="mt-5 border-t border-slate-100 pt-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-600">
                        答案与解析
                      </div>
                      <div className="mt-1.5 text-slate-800">
                        <MarkdownMath content={activeCard.back} />
                      </div>
                      {activeCard.example && (
                        <div className="mt-3 rounded-xl bg-slate-50 p-2.5 text-xs text-slate-600">
                          <MarkdownMath content={activeCard.example} className="text-xs" />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-12 text-center text-xs text-slate-400">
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
                        className={`flex flex-col items-center rounded-2xl border py-2.5 ${SRS_RATING_META[r].colorClass}`}
                      >
                        <span className="text-xs font-bold">
                          {SRS_RATING_META[r].label}
                        </span>
                        <span className="mt-0.5 text-[10px] opacity-80">
                          {SRS_RATING_META[r].hint}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-3xl border border-emerald-200/80 bg-emerald-50/70 px-6 py-10 text-center">
                <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
                <div className="mt-2 text-sm font-bold text-emerald-900">
                  {flashcards.length === 0
                    ? '抽背本目前为空，零积压很清爽！'
                    : '当前筛选范围内待抽背卡片已全部清零！'}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-emerald-800/80">
                  {flashcards.length === 0
                    ? '你在「考纲」里刷数二公式、机械记忆卡或红宝书单词时，标为「没记住 / 模糊 / 收藏」，或在 AI 讲解里点「存为卡片」，都会自动汇集到这里按遗忘曲线提醒抽背。'
                    : '可以切换其他科目，或点击右上角「+ 新卡片」继续积累自定义卡片。'}
                </p>
              </div>
            )
          ) : (
            <div className="space-y-2">
              {filteredCards.map((card) => (
                <div
                  key={card.id}
                  className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5"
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
                      <span className="text-slate-400">
                        {formatReviewDueText(card.nextReviewAt, now)}
                      </span>
                    </div>
                    <div className="mt-1.5 text-slate-800">
                      <MarkdownMath content={card.front} className="text-xs font-semibold" />
                    </div>
                    <div className="mt-1 text-slate-500">
                      <MarkdownMath content={card.back} className="text-xs" />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => db.flashcards.delete(card.id)}
                    className="shrink-0 p-1 text-slate-300 hover:text-rose-500"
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
