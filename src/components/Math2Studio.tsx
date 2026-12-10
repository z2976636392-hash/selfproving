import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Lightbulb,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { db } from '../db/database';
import { getTodayDateKey } from '../db/seedData';
import {
  BUILTIN_MATH2_METHODS,
  MATH2_FORMULAS,
  MATH2_PAPER_PRESETS,
  MATH2_WEAK_TAGS,
  MATH_FORMULA_CATEGORIES,
} from '../data/math2Data';
import { MarkdownMath } from './MarkdownMath';
import { buildSmoothAreaPath, buildSmoothBezierPath } from '../utils/chartPath';
import type {
  AiDraftPayload,
  MathExamRecord,
  MathFormulaCategory,
  MathFormulaEntry,
  MathFormulaProgress,
  MathMethodItem,
} from '../types/models';
import { createId } from '../utils/stats';
import { enqueueFlashcardForReview } from '../utils/reviewQueue';

export type Math2SectionMode = 'formulas' | 'methods' | 'exams';

interface Math2StudioProps {
  mode: Math2SectionMode;
  targetScore: number;
  formulaProgress: MathFormulaProgress[];
  examRecords: MathExamRecord[];
  customMethods: MathMethodItem[];
  onAskAi: (draft: AiDraftPayload) => void;
}

const EXAM_TIMER_PRESETS = [
  { label: '180分整卷', minutes: 180 },
  { label: '45分选填', minutes: 45 },
  { label: '60分大题', minutes: 60 },
];

const FORMULA_MASTERY_META: Record<0 | 1 | 2, { label: string; cls: string }> = {
  0: { label: '待记', cls: 'bg-zinc-100 text-zinc-500' },
  1: { label: '模糊', cls: 'bg-amber-50 text-amber-700' },
  2: { label: '熟练', cls: 'bg-emerald-50 text-emerald-700' },
};

export function Math2Studio({
  mode,
  targetScore,
  formulaProgress,
  examRecords,
  customMethods,
  onAskAi,
}: Math2StudioProps) {
  // ===== 1. FORMULAS STATE =====
  const [formulaCat, setFormulaCat] = useState<'all' | MathFormulaCategory>('all');
  const [formulaSubMode, setFormulaSubMode] = useState<'quiz' | 'lookup'>('quiz');
  const [onlyStarredFormulas, setOnlyStarredFormulas] = useState(false);
  const [formulaSearch, setFormulaSearch] = useState('');
  const [formulaIndex, setFormulaIndex] = useState(0);
  const [formulaRevealed, setFormulaRevealed] = useState(false);
  const [reviewToast, setReviewToast] = useState<string | null>(null);

  const showReviewToast = (msg: string) => {
    setReviewToast(msg);
    setTimeout(() => setReviewToast(null), 2200);
  };

  // ===== 2. METHODS STATE =====
  const [methodGroup, setMethodGroup] = useState<'all' | '高等数学' | '线性代数'>('all');
  const [methodSearch, setMethodSearch] = useState('');
  const [expandedMethodId, setExpandedMethodId] = useState<string | null>(
    BUILTIN_MATH2_METHODS[0]?.id ?? null,
  );
  const [showAddMethod, setShowAddMethod] = useState(false);
  const [newMethodGroup, setNewMethodGroup] = useState<'高等数学' | '线性代数'>('高等数学');
  const [newMethodTrigger, setNewMethodTrigger] = useState('');
  const [newMethodSteps, setNewMethodSteps] = useState('');
  const [newMethodPitfall, setNewMethodPitfall] = useState('');

  // ===== 3. EXAMS & TIMER STATE =====
  const [examPresetMinutes, setExamPresetMinutes] = useState(180);
  const [examSecondsLeft, setExamSecondsLeft] = useState(180 * 60);
  const [examTimerRunning, setExamTimerRunning] = useState(false);

  const [showAddExam, setShowAddExam] = useState(false);
  const [paperTitle, setPaperTitle] = useState(MATH2_PAPER_PRESETS[0]);
  const [paperCategory, setPaperCategory] = useState<'真题' | '模拟卷'>('真题');
  const [choiceScore, setChoiceScore] = useState(40);
  const [fillScore, setFillScore] = useState(20);
  const [essayScore, setEssayScore] = useState(50);
  const [durationMinutes, setDurationMinutes] = useState(170);
  const [selectedWeakTags, setSelectedWeakTags] = useState<string[]>([]);
  const [examNote, setExamNote] = useState('');

  useEffect(() => {
    if (!examTimerRunning) return;
    const id = window.setInterval(() => {
      setExamSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setExamTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [examTimerRunning]);

  // Formula progress map & filtered list
  const formulaProgressMap = useMemo(
    () => new Map(formulaProgress.map((p) => [p.formulaId, p])),
    [formulaProgress],
  );

  const masteredFormulaCount = useMemo(
    () => formulaProgress.filter((p) => p.mastery === 2).length,
    [formulaProgress],
  );

  const filteredFormulas = useMemo(() => {
    const q = formulaSearch.trim().toLowerCase();
    return MATH2_FORMULAS.filter((f) => {
      if (formulaCat !== 'all' && f.category !== formulaCat) return false;
      const p = formulaProgressMap.get(f.id);
      if (onlyStarredFormulas && !p?.starred) return false;
      if (
        q &&
        !f.title.toLowerCase().includes(q) &&
        !f.prompt.toLowerCase().includes(q) &&
        !f.formula.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [formulaCat, onlyStarredFormulas, formulaSearch, formulaProgressMap]);

  const activeFormula: MathFormulaEntry | null =
    filteredFormulas.length > 0
      ? filteredFormulas[formulaIndex % filteredFormulas.length]
      : null;

  const handleToggleFormulaStar = async (formula: MathFormulaEntry) => {
    const existing = formulaProgressMap.get(formula.id);
    const nextStarred = !(existing?.starred ?? false);
    await db.mathFormulaProgress.put({
      formulaId: formula.id,
      mastery: existing?.mastery ?? 0,
      starred: nextStarred,
      reviewCount: existing?.reviewCount ?? 0,
      updatedAt: Date.now(),
    });
    if (nextStarred) {
      await enqueueFlashcardForReview({
        id: `review-${formula.id}`,
        subjectId: 'math2',
        category: formula.category,
        front: `**${formula.title}**\n\n${formula.prompt}`,
        back: formula.formula,
      });
      showReviewToast('已收藏并加入「复习」抽背本');
    }
  };

  const handleRateFormula = async (formula: MathFormulaEntry, mastery: 0 | 1 | 2) => {
    const existing = formulaProgressMap.get(formula.id);
    await db.mathFormulaProgress.put({
      formulaId: formula.id,
      mastery,
      starred: existing?.starred ?? false,
      reviewCount: (existing?.reviewCount ?? 0) + 1,
      updatedAt: Date.now(),
    });
    if (mastery === 0 || mastery === 1) {
      await enqueueFlashcardForReview(
        {
          id: `review-${formula.id}`,
          subjectId: 'math2',
          category: formula.category,
          front: `**${formula.title}**\n\n${formula.prompt}`,
          back: formula.formula,
        },
        { resetDueNow: true },
      );
      showReviewToast('已加入「复习」抽背本，稍后按遗忘曲线提醒');
    }
    setFormulaRevealed(false);
    setFormulaIndex((i) => i + 1);
  };

  // Methods combined list
  const allMethods = useMemo(
    () => [...customMethods, ...BUILTIN_MATH2_METHODS],
    [customMethods],
  );

  const filteredMethods = useMemo(() => {
    const q = methodSearch.trim().toLowerCase();
    return allMethods.filter((m) => {
      if (methodGroup !== 'all' && m.groupName !== methodGroup) return false;
      if (
        q &&
        !m.trigger.toLowerCase().includes(q) &&
        !m.steps.toLowerCase().includes(q) &&
        !(m.pitfall ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allMethods, methodGroup, methodSearch]);

  const handleAddMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMethodTrigger.trim() || !newMethodSteps.trim()) return;
    const item: MathMethodItem = {
      id: createId('mm-user'),
      groupName: newMethodGroup,
      trigger: newMethodTrigger.trim(),
      steps: newMethodSteps.trim(),
      pitfall: newMethodPitfall.trim() || undefined,
      isBuiltin: false,
      createdAt: Date.now(),
    };
    await db.mathMethods.add(item);
    setExpandedMethodId(item.id);
    setNewMethodTrigger('');
    setNewMethodSteps('');
    setNewMethodPitfall('');
    setShowAddMethod(false);
  };

  // Exams sorted & aggregated stats
  const sortedExams = useMemo(
    () => [...examRecords].sort((a, b) => b.createdAt - a.createdAt),
    [examRecords],
  );
  const chronologicalExams = useMemo(
    () => [...examRecords].sort((a, b) => a.createdAt - b.createdAt).slice(-10),
    [examRecords],
  );

  const examStats = useMemo(() => {
    if (examRecords.length === 0) {
      return { count: 0, max: 0, avg: 0, topWeakTags: [] as Array<[string, number]> };
    }
    const totals = examRecords.map((r) => r.totalScore);
    const max = Math.max(...totals);
    const avg = Math.round(totals.reduce((s, n) => s + n, 0) / totals.length);
    const tagMap = new Map<string, number>();
    for (const r of examRecords) {
      for (const tag of r.weakTags) {
        tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1);
      }
    }
    const topWeakTags = Array.from(tagMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    return { count: examRecords.length, max, avg, topWeakTags };
  }, [examRecords]);

  const handleFinishTimerToForm = () => {
    const usedMinutes = Math.max(
      1,
      Math.round((examPresetMinutes * 60 - examSecondsLeft) / 60),
    );
    setExamTimerRunning(false);
    setDurationMinutes(usedMinutes);
    setShowAddExam(true);
  };

  const toggleWeakTag = (tag: string) => {
    setSelectedWeakTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const handleAddExamRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    const safeChoice = Math.max(0, Math.min(50, choiceScore));
    const safeFill = Math.max(0, Math.min(30, fillScore));
    const safeEssay = Math.max(0, Math.min(70, essayScore));
    const total = safeChoice + safeFill + safeEssay;

    await db.mathExamRecords.add({
      id: createId('exam'),
      paperTitle: paperTitle.trim() || '数二模拟卷',
      category: paperCategory,
      dateKey: getTodayDateKey(),
      choiceScore: safeChoice,
      fillScore: safeFill,
      essayScore: safeEssay,
      totalScore: total,
      durationMinutes: Math.max(5, durationMinutes),
      weakTags: selectedWeakTags,
      note: examNote.trim(),
      createdAt: Date.now(),
    });
    setSelectedWeakTags([]);
    setExamNote('');
    setShowAddExam(false);
  };

  const examHours = String(Math.floor(examSecondsLeft / 3600)).padStart(2, '0');
  const examMins = String(Math.floor((examSecondsLeft % 3600) / 60)).padStart(2, '0');
  const examSecs = String(examSecondsLeft % 60).padStart(2, '0');

  // ==================== VIEW 1: FORMULAS & SECONDARY CONCLUSIONS ====================
  if (mode === 'formulas') {
    const activeProgress = activeFormula
      ? formulaProgressMap.get(activeFormula.id)
      : undefined;
    const formulaPct = Math.round(
      (masteredFormulaCount / Math.max(1, MATH2_FORMULAS.length)) * 100,
    );

    return (
      <div className="space-y-3">
        {/* Minimalist Formula Summary & Mode Switch */}
        <div className="apple-card rounded-2xl p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-zinc-400">
                核心公式 & 二级结论 · 离线 KaTeX
              </div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="text-base font-bold text-zinc-900 tabular-nums">
                  已熟练 {masteredFormulaCount}/{MATH2_FORMULAS.length}
                </span>
                <span className="text-[11px] font-medium text-zinc-400 tabular-nums">
                  {formulaPct}%
                </span>
              </div>
            </div>
            <div className="grid shrink-0 grid-cols-2 gap-0.5 rounded-xl bg-black/[0.045] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setFormulaSubMode('quiz');
                  setFormulaRevealed(false);
                }}
                className={`rounded-[9px] px-2.5 py-1 text-[11px] font-semibold transition ${
                  formulaSubMode === 'quiz'
                    ? 'bg-white text-zinc-900 shadow-2xs'
                    : 'text-zinc-500'
                }`}
              >
                默写自测
              </button>
              <button
                type="button"
                onClick={() => setFormulaSubMode('lookup')}
                className={`rounded-[9px] px-2.5 py-1 text-[11px] font-semibold transition ${
                  formulaSubMode === 'lookup'
                    ? 'bg-white text-zinc-900 shadow-2xs'
                    : 'text-zinc-500'
                }`}
              >
                全表速查
              </button>
            </div>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
            <div
              className="h-full rounded-full bg-[#0F4C81] transition-all duration-500"
              style={{ width: `${formulaPct}%` }}
            />
          </div>
        </div>

        {/* Category Filter Strip */}
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => {
              setFormulaCat('all');
              setFormulaIndex(0);
              setFormulaRevealed(false);
            }}
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              formulaCat === 'all'
                ? 'bg-zinc-900 text-white'
                : 'bg-white text-zinc-600 ring-1 ring-black/[0.06]'
            }`}
          >
            全部
          </button>
          {MATH_FORMULA_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setFormulaCat(cat);
                setFormulaIndex(0);
                setFormulaRevealed(false);
              }}
              className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                formulaCat === cat
                  ? 'bg-zinc-900 text-white'
                  : 'bg-white text-zinc-600 ring-1 ring-black/[0.06]'
              }`}
            >
              {cat}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setOnlyStarredFormulas((v) => !v);
              setFormulaIndex(0);
              setFormulaRevealed(false);
            }}
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              onlyStarredFormulas
                ? 'bg-amber-500 text-white'
                : 'bg-white text-zinc-600 ring-1 ring-black/[0.06]'
            }`}
          >
            <Star className="h-3 w-3" />
            收藏
          </button>
        </div>

        {formulaSubMode === 'quiz' ? (
          activeFormula ? (
            <div className="space-y-2.5">
              <div className="apple-card rounded-2xl p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-[#0F4C81]/8 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F4C81]">
                      {activeFormula.category}
                    </span>
                    <span className="text-[11px] text-zinc-400 tabular-nums">
                      {(formulaIndex % filteredFormulas.length) + 1} / {filteredFormulas.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        FORMULA_MASTERY_META[activeProgress?.mastery ?? 0].cls
                      }`}
                    >
                      {FORMULA_MASTERY_META[activeProgress?.mastery ?? 0].label}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleToggleFormulaStar(activeFormula)}
                      className={`rounded-xl p-1.5 transition ${
                        activeProgress?.starred
                          ? 'bg-amber-50 text-amber-500'
                          : 'bg-zinc-100 text-zinc-400'
                      }`}
                      aria-label="收藏公式"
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
                  <MarkdownMath content={`### ${activeFormula.title}`} className="text-base" />
                </div>
                <div className="mt-2 rounded-xl bg-[#F6F6F3] p-3 text-zinc-700">
                  <MarkdownMath content={activeFormula.prompt} className="text-xs" />
                </div>

                {!formulaRevealed ? (
                  <button
                    type="button"
                    onClick={() => setFormulaRevealed(true)}
                    className="mt-3.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-black/[0.12] bg-[#F9F9F7] py-4 text-xs font-semibold text-[#0F4C81] active:bg-zinc-100"
                  >
                    <Eye className="h-4 w-4" />
                    在草稿纸默写后，点击揭晓完整公式与结论
                  </button>
                ) : (
                  <div className="mt-3.5 space-y-2.5">
                    <div className="rounded-xl border border-[#0F4C81]/15 bg-[#0F4C81]/[0.03] p-3 text-zinc-900">
                      <MarkdownMath content={activeFormula.formula} className="text-xs" />
                    </div>
                    {activeFormula.tip && (
                      <div className="flex items-start gap-1.5 rounded-xl bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-700 ring-1 ring-black/[0.04]">
                        <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                        <MarkdownMath content={activeFormula.tip} className="text-xs" />
                      </div>
                    )}
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          onAskAi({
                            personaId: 'math2',
                            prompt: `围绕数二公式「${activeFormula.title}」，请帮我出 1 道考研数学二中等难度练手题（先给题目和思路提示，我做完再跟你对答案）。`,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81]/8 px-3 py-1.5 text-xs font-semibold text-[#0F4C81]"
                      >
                        <Bot className="h-3.5 w-3.5" />
                        让 AI 出 1 道检验题
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {reviewToast && (
                <div className="rounded-xl bg-zinc-900 px-3 py-1.5 text-center text-xs text-white">
                  {reviewToast}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => void handleRateFormula(activeFormula, 0)}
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
                  onClick={() => void handleRateFormula(activeFormula, 1)}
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
                  onClick={() => void handleRateFormula(activeFormula, 2)}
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
              当前筛选条件下暂无公式（可取消「收藏」筛选查看全部）
            </div>
          )
        ) : (
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
              <input
                type="text"
                value={formulaSearch}
                onChange={(e) => setFormulaSearch(e.target.value)}
                placeholder="搜公式名或关键词（如 泰勒 / 曲率 / 伴随 / 正定）..."
                className="w-full rounded-2xl border border-black/[0.07] bg-white py-2 pl-9 pr-3 text-xs text-zinc-800 outline-none focus:border-[#0F4C81]"
              />
            </div>

            {filteredFormulas.map((f) => {
              const p = formulaProgressMap.get(f.id);
              return (
                <article
                  key={f.id}
                  className="apple-card rounded-2xl p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="shrink-0 rounded-full bg-[#0F4C81]/8 px-2 py-0.5 text-[10px] font-semibold text-[#0F4C81]">
                        {f.category}
                      </span>
                      <div className="min-w-0 flex-1 text-zinc-900">
                        <MarkdownMath content={`**${f.title}**`} className="text-xs" />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleFormulaStar(f)}
                      className={`p-1 ${p?.starred ? 'text-amber-500' : 'text-zinc-300'}`}
                      aria-label={`收藏 ${f.title}`}
                    >
                      <Star className={`h-3.5 w-3.5 ${p?.starred ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                  <div className="mt-2 rounded-xl bg-[#F6F6F3] p-2.5 text-zinc-800">
                    <MarkdownMath content={f.formula} className="text-xs" />
                  </div>
                  {f.tip && (
                    <div className="mt-1.5 text-[11px] text-zinc-500">
                      <MarkdownMath content={`**提醒**：${f.tip}`} className="text-[11px]" />
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ==================== VIEW 2: PROBLEM-SOLVING TRIGGER METHODS ====================
  if (mode === 'methods') {
    return (
      <div className="space-y-3">
        <div className="apple-card flex items-center justify-between gap-2 rounded-2xl p-2.5">
          <div className="flex gap-1.5">
            {(['all', '高等数学', '线性代数'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setMethodGroup(g)}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                  methodGroup === g
                    ? 'bg-zinc-900 text-white'
                    : 'bg-zinc-100 text-zinc-600'
                }`}
              >
                {g === 'all' ? '全部套路' : g}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowAddMethod((v) => !v)}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#0F4C81]/8 px-3 py-1 text-[11px] font-semibold text-[#0F4C81]"
          >
            <Plus className="h-3.5 w-3.5" />
            记套路
          </button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            value={methodSearch}
            onChange={(e) => setMethodSearch(e.target.value)}
            placeholder="按题干特征检索（如：双中值 / 交换次序 / 秩为1 / 公共解）..."
            className="w-full rounded-2xl border border-black/[0.07] bg-white py-2 pl-9 pr-3 text-xs text-zinc-800 outline-none focus:border-[#0F4C81]"
          />
        </div>

        {showAddMethod && (
          <form
            onSubmit={handleAddMethod}
            className="apple-card space-y-2.5 rounded-2xl p-4"
          >
            <div className="text-xs font-bold text-zinc-900">
              记录一条我的听课/刷题套路（支持 $LaTeX$）
            </div>
            <div className="flex gap-2">
              {(['高等数学', '线性代数'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setNewMethodGroup(g)}
                  className={`flex-1 rounded-xl border py-1.5 text-xs font-semibold transition ${
                    newMethodGroup === g
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-black/[0.07] bg-[#F9F9F7] text-zinc-500'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={newMethodTrigger}
              onChange={(e) => setNewMethodTrigger(e.target.value)}
              placeholder="触发特征：见到什么题干？（如：见到抽象函数单调性证明）"
              className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
            />
            <textarea
              rows={3}
              value={newMethodSteps}
              onChange={(e) => setNewMethodSteps(e.target.value)}
              placeholder="解题套路与优先顺序步骤..."
              className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
            />
            <input
              type="text"
              value={newMethodPitfall}
              onChange={(e) => setNewMethodPitfall(e.target.value)}
              placeholder="易错避坑提醒（可选）"
              className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddMethod(false)}
                className="px-3 py-1.5 text-xs text-zinc-500"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded-xl bg-zinc-900 px-4 py-1.5 text-xs font-semibold text-white"
              >
                保存套路
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2">
          {filteredMethods.map((m) => {
            const expanded = expandedMethodId === m.id;
            return (
              <div
                key={m.id}
                className="apple-card overflow-hidden rounded-2xl"
              >
                <button
                  type="button"
                  onClick={() => setExpandedMethodId(expanded ? null : m.id)}
                  className="flex w-full items-start justify-between gap-2 px-3.5 py-3 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          m.groupName === '高等数学'
                            ? 'bg-[#0F4C81]/8 text-[#0F4C81]'
                            : 'bg-zinc-100 text-zinc-700'
                        }`}
                      >
                        {m.groupName}
                      </span>
                      {!m.isBuiltin && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          我的笔记
                        </span>
                      )}
                    </div>
                    <div className="text-zinc-900">
                      <MarkdownMath content={m.trigger} className="text-xs font-bold" />
                    </div>
                  </div>
                  {expanded ? (
                    <ChevronUp className="mt-1 h-4 w-4 shrink-0 text-zinc-400" />
                  ) : (
                    <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-zinc-400" />
                  )}
                </button>

                {expanded && (
                  <div className="space-y-2.5 border-t border-black/[0.05] bg-[#F9F9F7] px-3.5 py-3">
                    <div className="rounded-xl border border-black/[0.05] bg-white p-3 text-zinc-800">
                      <MarkdownMath content={m.steps} className="text-xs" />
                    </div>
                    {m.pitfall && (
                      <div className="flex items-start gap-1.5 rounded-xl bg-rose-50/70 px-3 py-2 text-rose-800">
                        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
                        <MarkdownMath content={`**避坑**：${m.pitfall}`} className="text-xs" />
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      {!m.isBuiltin ? (
                        <button
                          type="button"
                          onClick={() => void db.mathMethods.delete(m.id)}
                          className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          删除笔记
                        </button>
                      ) : (
                        <span className="text-[11px] text-zinc-400">数二高频触发模板</span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onAskAi({
                            personaId: 'math2',
                            prompt: `请围绕数二解题套路「${m.trigger}」出 1 道典型真题风格变式题，并引导我按这套思路分步解答。`,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        <Bot className="h-3.5 w-3.5" />
                        AI 出同套路变式题
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ==================== VIEW 3: MOCK EXAMS & PAST PAPER TRACKER ====================
  const chartW = 320;
  const chartH = 124;
  const padX = 24;
  const padY = 14;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padY * 2;
  const yForScore = (score: number) =>
    padY + plotH - (Math.max(0, Math.min(150, score)) / 150) * plotH;
  const targetLineY = yForScore(targetScore);

  const chartPoints = chronologicalExams.map((r, idx) => {
    const x =
      chronologicalExams.length === 1
        ? chartW / 2
        : padX + (idx / (chronologicalExams.length - 1)) * plotW;
    return { x, y: yForScore(r.totalScore), record: r };
  });
  const smoothLinePath = buildSmoothBezierPath(chartPoints);
  const smoothAreaPath = buildSmoothAreaPath(chartPoints, padY + plotH);

  return (
    <div className="space-y-3">
      {/* 180-min Exam Countdown Timer */}
      <section className="apple-card rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-zinc-400" />
            <h3 className="text-xs font-semibold tracking-wide text-zinc-500">数二模考计时</h3>
          </div>
          <div className="flex gap-1 rounded-lg bg-zinc-100 p-0.5">
            {EXAM_TIMER_PRESETS.map((p) => (
              <button
                key={p.minutes}
                type="button"
                onClick={() => {
                  setExamTimerRunning(false);
                  setExamPresetMinutes(p.minutes);
                  setExamSecondsLeft(p.minutes * 60);
                }}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                  examPresetMinutes === p.minutes
                    ? 'bg-white text-zinc-900 shadow-2xs'
                    : 'text-zinc-500'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between rounded-xl bg-[#F6F6F3] px-3.5 py-3">
          <div>
            <div className="text-2xl font-extrabold tracking-tight text-zinc-900 tabular-nums">
              {examHours}:{examMins}:{examSecs}
            </div>
            <div className="text-[11px] text-zinc-400">
              节奏建议：选填 ≤ 50m · 大题 ≤ 115m · 复查 15m
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setExamTimerRunning((r) => !r)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-900 text-white shadow-2xs active:scale-95"
              aria-label={examTimerRunning ? '暂停模考计时' : '开始模考计时'}
            >
              {examTimerRunning ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4 pl-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setExamTimerRunning(false);
                setExamSecondsLeft(examPresetMinutes * 60);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-black/[0.08] bg-white text-zinc-600 active:scale-95"
              aria-label="重置模考计时"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex gap-2">
          <button
            type="button"
            onClick={handleFinishTimerToForm}
            className="flex-1 rounded-xl border border-black/[0.07] bg-white py-2 text-xs font-semibold text-zinc-700 active:scale-98"
          >
            结束并按当前耗时登分
          </button>
          <button
            type="button"
            onClick={() => setShowAddExam((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white active:scale-95"
          >
            <Plus className="h-3.5 w-3.5" />
            记一张卷
          </button>
        </div>
      </section>

      {/* Add Exam Score Form */}
      {showAddExam && (
        <form
          onSubmit={handleAddExamRecord}
          className="apple-card space-y-3 rounded-2xl p-4"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-zinc-900">登记数二真题 / 模拟卷成绩</span>
            <span className="rounded-full bg-[#0F4C81]/8 px-2.5 py-0.5 text-xs font-bold text-[#0F4C81] tabular-nums">
              总分：{choiceScore + fillScore + essayScore} / 150
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <select
              value={paperCategory}
              onChange={(e) => setPaperCategory(e.target.value as '真题' | '模拟卷')}
              className="rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-2 py-2 text-xs text-zinc-700 outline-none"
            >
              <option value="真题">历年真题</option>
              <option value="模拟卷">模拟套卷</option>
            </select>
            <select
              onChange={(e) => {
                if (e.target.value) setPaperTitle(e.target.value);
              }}
              defaultValue=""
              className="col-span-2 rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-2 py-2 text-xs text-zinc-700 outline-none"
            >
              <option value="">快速填入常见真题/模拟卷名...</option>
              {MATH2_PAPER_PRESETS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <input
            type="text"
            value={paperTitle}
            onChange={(e) => setPaperTitle(e.target.value)}
            placeholder="试卷名称（如：2024 考研数学二真题 / 李林六套卷一）"
            className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
          />

          <div className="grid grid-cols-4 gap-2">
            <div>
              <label className="mb-1 block text-[10px] text-zinc-500">选择(50)</label>
              <input
                type="number"
                min={0}
                max={50}
                value={choiceScore}
                onChange={(e) => setChoiceScore(Number(e.target.value) || 0)}
                className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-2 py-1.5 text-center text-xs font-bold text-zinc-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-zinc-500">填空(30)</label>
              <input
                type="number"
                min={0}
                max={30}
                value={fillScore}
                onChange={(e) => setFillScore(Number(e.target.value) || 0)}
                className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-2 py-1.5 text-center text-xs font-bold text-zinc-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-zinc-500">解答(70)</label>
              <input
                type="number"
                min={0}
                max={70}
                value={essayScore}
                onChange={(e) => setEssayScore(Number(e.target.value) || 0)}
                className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-2 py-1.5 text-center text-xs font-bold text-zinc-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-zinc-500">耗时(分)</label>
              <input
                type="number"
                min={5}
                max={300}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value) || 180)}
                className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-2 py-1.5 text-center text-xs font-bold text-zinc-900"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[11px] font-semibold text-zinc-600">
              本卷主要失分模块（多选，用于定位短板）
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MATH2_WEAK_TAGS.map((tag) => {
                const picked = selectedWeakTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleWeakTag(tag)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                      picked
                        ? 'bg-zinc-900 text-white'
                        : 'bg-zinc-100 text-zinc-600'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          <textarea
            rows={2}
            value={examNote}
            onChange={(e) => setExamNote(e.target.value)}
            placeholder="复盘总结（如：第19题中值定理卡壳超时，导致线代大题没写完）"
            className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddExam(false)}
              className="px-3 py-1.5 text-xs text-zinc-500"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-xl bg-zinc-900 px-4 py-1.5 text-xs font-semibold text-white"
            >
              保存成绩记录
            </button>
          </div>
        </form>
      )}

      {/* Score Trend Chart & Weak Module Distribution */}
      <section className="apple-card rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <TrendingUp className="h-3.5 w-3.5 text-zinc-400" />
            <h3 className="text-xs font-semibold tracking-wide text-zinc-500">模考分数走势</h3>
          </div>
          <span className="text-[11px] font-semibold text-zinc-400 tabular-nums">
            目标线 {targetScore} 分
          </span>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-[#F6F6F3] py-2">
            <div className="text-base font-extrabold text-zinc-900 tabular-nums">
              {examStats.count}
            </div>
            <div className="text-[10px] text-zinc-400">累计套卷</div>
          </div>
          <div className="rounded-xl bg-[#F6F6F3] py-2">
            <div className="text-base font-extrabold text-[#0F4C81] tabular-nums">
              {examStats.avg}
            </div>
            <div className="text-[10px] text-zinc-400">平均分</div>
          </div>
          <div className="rounded-xl bg-[#F6F6F3] py-2">
            <div className="text-base font-extrabold text-emerald-600 tabular-nums">
              {examStats.max}
            </div>
            <div className="text-[10px] text-zinc-400">最高分</div>
          </div>
        </div>

        {chartPoints.length > 0 ? (
          <div className="mt-3 overflow-hidden rounded-xl bg-[#F9F9F7] p-2">
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="h-32 w-full">
              <defs>
                <linearGradient id="math2ScoreGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0F4C81" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#0F4C81" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Target Score Dashed Line */}
              <line
                x1={padX}
                y1={targetLineY}
                x2={chartW - padX}
                y2={targetLineY}
                stroke="#D97706"
                strokeWidth="1.2"
                strokeDasharray="4 3"
              />
              <text
                x={chartW - padX}
                y={targetLineY - 4}
                textAnchor="end"
                fontSize="9"
                fill="#D97706"
              >
                目标 {targetScore}
              </text>

              {chartPoints.length > 1 && (
                <>
                  <path d={smoothAreaPath} fill="url(#math2ScoreGrad)" />
                  <path
                    d={smoothLinePath}
                    fill="none"
                    stroke="#0F4C81"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              )}

              {chartPoints.map((pt) => (
                <g key={pt.record.id}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r="4.2"
                    fill="#FFFFFF"
                    stroke="#0F4C81"
                    strokeWidth="2.2"
                  />
                  <circle cx={pt.x} cy={pt.y} r="1.4" fill="#0F4C81" />
                  <text
                    x={pt.x}
                    y={Math.max(11, pt.y - 7)}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#0F4C81"
                  >
                    {pt.record.totalScore}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-dashed border-black/[0.08] py-6 text-center text-xs text-zinc-400">
            还没有套卷成绩记录，点击上方「记一张卷」开始追踪提分曲线
          </div>
        )}

        {examStats.topWeakTags.length > 0 && (
          <div className="mt-3 border-t border-black/[0.05] pt-3">
            <div className="mb-1.5 text-[11px] font-semibold text-zinc-500">
              高频失分模块排行
            </div>
            <div className="space-y-1.5">
              {examStats.topWeakTags.map(([tag, cnt]) => {
                const pct = Math.round((cnt / examStats.count) * 100);
                return (
                  <div key={tag} className="flex items-center gap-2 text-xs">
                    <span className="w-28 shrink-0 truncate text-zinc-700">{tag}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-100">
                      <div
                        className="h-full rounded-full bg-rose-400"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-10 shrink-0 text-right text-[11px] font-semibold text-rose-500 tabular-nums">
                      {cnt} 次
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Exam Record List */}
      {sortedExams.length > 0 && (
        <div className="space-y-2">
          {sortedExams.map((r) => {
            const reached = r.totalScore >= targetScore;
            return (
              <article
                key={r.id}
                className="apple-card rounded-2xl p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-[#0F4C81]/8 px-2 py-0.5 text-[10px] font-semibold text-[#0F4C81]">
                        {r.category}
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        {r.dateKey} · 耗时 {r.durationMinutes} 分钟
                      </span>
                    </div>
                    <h4 className="mt-1 text-sm font-bold text-zinc-900">
                      {r.paperTitle}
                    </h4>
                  </div>
                  <div className="flex items-center gap-2">
                    <div
                      className={`inline-flex items-center gap-0.5 rounded-xl px-2.5 py-1 text-sm font-extrabold tabular-nums ${
                        reached
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-[#0F4C81]/8 text-[#0F4C81]'
                      }`}
                    >
                      {reached && <Award className="h-3.5 w-3.5" />}
                      {r.totalScore}
                    </div>
                    <button
                      type="button"
                      onClick={() => void db.mathExamRecords.delete(r.id)}
                      className="p-1 text-zinc-300 hover:text-rose-500"
                      aria-label="删除模考记录"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-2 flex items-center gap-3 text-[11px] text-zinc-500 tabular-nums">
                  <span>选择 {r.choiceScore}/50</span>
                  <span>填空 {r.fillScore}/30</span>
                  <span>解答 {r.essayScore}/70</span>
                </div>

                {r.weakTags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {r.weakTags.map((t) => (
                      <span
                        key={t}
                        className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-600"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}

                {r.note && (
                  <p className="mt-2 rounded-xl bg-[#F6F6F3] px-2.5 py-1.5 text-xs text-zinc-600">
                    {r.note}
                  </p>
                )}

                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      onAskAi({
                        personaId: 'math2',
                        prompt: `我刚做完「${r.paperTitle}」，得分 ${r.totalScore}/150（选择 ${r.choiceScore}/50，填空 ${r.fillScore}/30，解答 ${r.essayScore}/70），耗时 ${r.durationMinutes} 分钟。主要失分模块：${r.weakTags.join('、') || '未标注'}。复盘备注：${r.note || '无'}。请结合我的数二目标 ${targetScore} 分，给出针对性的复盘改进和下一周刷题建议。`,
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F4C81]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    让 AI 分析这张卷子
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
