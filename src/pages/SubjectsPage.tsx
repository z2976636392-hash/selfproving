import { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { db } from '../db/database';
import { MarkdownMath } from '../components/MarkdownMath';
import { Math2Studio, type Math2SectionMode } from '../components/Math2Studio';
import { MechStudio } from '../components/MechStudio';
import { VocabTrainer } from '../components/VocabTrainer';
import { JournalReader } from '../components/JournalReader';
import {
  MASTERY_LABELS,
  type AiDraftPayload,
  type AiPersonaId,
  type Chapter,
  type EnglishJournalProgress,
  type MasteryLevel,
  type MathExamRecord,
  type MathFormulaProgress,
  type MathMethodItem,
  type MechCardProgress,
  type Subject,
  type VocabProgress,
} from '../types/models';
import { computeSubjectMasteryPercent, createId } from '../utils/stats';
import { useBackHandler } from '../utils/backHandler';

interface SubjectsPageProps {
  subjects: Subject[];
  chapters: Chapter[];
  vocabProgress: VocabProgress[];
  mathFormulaProgress: MathFormulaProgress[];
  mathExamRecords: MathExamRecord[];
  mathMethods: MathMethodItem[];
  mechCardProgress: MechCardProgress[];
  englishJournalProgress: EnglishJournalProgress[];
  pendingRoute?: {
    subjectId?: string;
    englishTab?: 'vocab' | 'journals' | 'chapters';
  } | null;
  onConsumeRoute?: () => void;
  onAskAi: (draft: AiDraftPayload) => void;
}

const MASTERY_STYLES: Record<MasteryLevel, string> = {
  0: 'bg-zinc-100 text-zinc-500 border-black/[0.06]',
  1: 'bg-amber-50/90 text-amber-700 border-amber-200/80',
  2: 'bg-[#0F4C81]/8 text-[#0F4C81] border-[#0F4C81]/20',
  3: 'bg-emerald-50/90 text-emerald-700 border-emerald-200/80',
};

const MASTERY_DOT_COLORS: Record<MasteryLevel, string> = {
  0: 'bg-zinc-300',
  1: 'bg-amber-400',
  2: 'bg-[#0F4C81]',
  3: 'bg-emerald-500',
};

function subjectToPersona(subjectId: string): AiPersonaId {
  if (subjectId === 'math2') return 'math2';
  if (subjectId === 'english2') return 'english2';
  if (subjectId === 'mech-design') return 'mech';
  return 'planner';
}

export function SubjectsPage({
  subjects,
  chapters,
  vocabProgress,
  mathFormulaProgress,
  mathExamRecords,
  mathMethods,
  mechCardProgress,
  englishJournalProgress,
  pendingRoute,
  onConsumeRoute,
  onAskAi,
}: SubjectsPageProps) {
  const enabledSubjects = useMemo(
    () => subjects.filter((s) => s.enabled).sort((a, b) => a.order - b.order),
    [subjects],
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    enabledSubjects[0]?.id ?? 'math2',
  );
  const [mathSubTab, setMathSubTab] = useState<'chapters' | Math2SectionMode>('formulas');
  const [englishSubTab, setEnglishSubTab] = useState<'vocab' | 'journals' | 'chapters'>('vocab');
  const [mechSubTab, setMechSubTab] = useState<'principle' | 'design' | 'chapters'>('principle');
  const [expandedChapterId, setExpandedChapterId] = useState<string | null>(null);
  const [showAddChapter, setShowAddChapter] = useState(false);
  const [newGroup, setNewGroup] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newKeyPoint, setNewKeyPoint] = useState('');

  useBackHandler(expandedChapterId !== null, () => {
    setExpandedChapterId(null);
  });
  useBackHandler(showAddChapter, () => {
    setShowAddChapter(false);
  });

  useEffect(() => {
    if (!pendingRoute) return;
    if (pendingRoute.subjectId) {
      setSelectedSubjectId(pendingRoute.subjectId);
    }
    if (pendingRoute.englishTab) {
      setEnglishSubTab(pendingRoute.englishTab);
    }
    onConsumeRoute?.();
  }, [pendingRoute, onConsumeRoute]);

  useEffect(() => {
    if (
      enabledSubjects.length > 0 &&
      !enabledSubjects.some((s) => s.id === selectedSubjectId)
    ) {
      setSelectedSubjectId(enabledSubjects[0].id);
    }
  }, [enabledSubjects, selectedSubjectId]);

  const currentSubject = enabledSubjects.find((s) => s.id === selectedSubjectId);
  const currentChapters = useMemo(
    () =>
      chapters
        .filter((c) => c.subjectId === selectedSubjectId)
        .sort((a, b) => a.order - b.order),
    [chapters, selectedSubjectId],
  );

  const groupedChapters = useMemo(() => {
    const map = new Map<string, Chapter[]>();
    for (const ch of currentChapters) {
      const list = map.get(ch.groupName) ?? [];
      list.push(ch);
      map.set(ch.groupName, list);
    }
    return Array.from(map.entries());
  }, [currentChapters]);

  const handleCycleMastery = async (chapter: Chapter) => {
    const next = ((chapter.mastery + 1) % 4) as MasteryLevel;
    await db.chapters.update(chapter.id, {
      mastery: next,
      updatedAt: Date.now(),
    });
  };

  const handleUpdateNote = async (chapterId: string, note: string) => {
    await db.chapters.update(chapterId, {
      note,
      updatedAt: Date.now(),
    });
  };

  const handleAddChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !currentSubject) return;
    const maxOrder = currentChapters.reduce((m, c) => Math.max(m, c.order), 0);
    await db.chapters.add({
      id: createId('ch'),
      subjectId: currentSubject.id,
      groupName: newGroup.trim() || '自定义章节',
      title: newTitle.trim(),
      keyPoints: newKeyPoint.trim() ? [newKeyPoint.trim()] : [],
      mastery: 0,
      note: '',
      order: maxOrder + 1,
      updatedAt: Date.now(),
    });
    setNewTitle('');
    setNewKeyPoint('');
    setShowAddChapter(false);
  };

  const handleDeleteChapter = async (chapterId: string) => {
    await db.chapters.delete(chapterId);
    if (expandedChapterId === chapterId) setExpandedChapterId(null);
  };

  const currentMasteryPct = currentSubject
    ? computeSubjectMasteryPercent(chapters, currentSubject.id)
    : 0;

  const isChaptersView =
    (selectedSubjectId === 'math2' && mathSubTab === 'chapters') ||
    (selectedSubjectId === 'english2' && englishSubTab === 'chapters') ||
    (selectedSubjectId === 'mech-design' && mechSubTab === 'chapters') ||
    (selectedSubjectId !== 'math2' &&
      selectedSubjectId !== 'english2' &&
      selectedSubjectId !== 'mech-design');

  const masteredChaptersCount = useMemo(
    () => currentChapters.filter((c) => c.mastery === 3).length,
    [currentChapters],
  );

  return (
    <div className="space-y-3 pb-28">
      {/* Compact Minimalist Top Chrome */}
      <header className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2 min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-zinc-900">考纲</h1>
            {currentSubject && (
              <span className="truncate text-[11px] font-medium text-zinc-400 tabular-nums">
                {currentSubject.name} · 目标 {currentSubject.targetScore} 分
              </span>
            )}
          </div>
          {isChaptersView && (
            <button
              type="button"
              onClick={() => setShowAddChapter((v) => !v)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-700 shadow-2xs active:scale-95"
            >
              <Plus className="h-3 w-3" />
              加章节
            </button>
          )}
        </div>

        {/* Sleek Ring Progress Subject Overview */}
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
          {enabledSubjects.map((subj) => {
            const pct = computeSubjectMasteryPercent(chapters, subj.id);
            const active = subj.id === selectedSubjectId;
            const r = 11;
            const c = 2 * Math.PI * r;
            const dashOffset = c - (pct / 100) * c;
            return (
              <button
                key={subj.id}
                type="button"
                onClick={() => {
                  setSelectedSubjectId(subj.id);
                  setShowAddChapter(false);
                }}
                className={`inline-flex shrink-0 items-center gap-2 rounded-2xl px-3 py-1.5 text-left transition active:scale-95 ${
                  active
                    ? 'bg-zinc-900 text-white shadow-2xs'
                    : 'apple-card text-zinc-700'
                }`}
              >
                <svg className="h-7 w-7 -rotate-90 shrink-0" viewBox="0 0 28 28">
                  <circle
                    cx="14"
                    cy="14"
                    r={r}
                    fill="none"
                    stroke={active ? 'rgba(255,255,255,0.18)' : 'rgba(113,113,122,0.16)'}
                    strokeWidth="2.2"
                  />
                  <circle
                    cx="14"
                    cy="14"
                    r={r}
                    fill="none"
                    stroke={active ? '#FFFFFF' : subj.color || '#0F4C81'}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeDasharray={c}
                    strokeDashoffset={dashOffset}
                  />
                </svg>
                <div className="min-w-0">
                  <div className="text-xs font-semibold leading-tight">{subj.shortName}</div>
                  <div
                    className={`text-[10px] tabular-nums leading-tight ${
                      active ? 'text-zinc-300' : 'text-zinc-400'
                    }`}
                  >
                    {pct}%
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </header>

      {/* Sub-Mode Segmented Controls (Apple Style) */}
      {selectedSubjectId === 'math2' && (
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-black/[0.045] p-0.5">
          {(
            [
              { id: 'formulas', label: '公式结论' },
              { id: 'methods', label: '套路方法' },
              { id: 'exams', label: '模考真题' },
              { id: 'chapters', label: '考纲章节' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMathSubTab(tab.id)}
              className={`rounded-[10px] py-1.5 text-xs font-semibold transition ${
                mathSubTab === tab.id
                  ? 'bg-white text-zinc-900 shadow-2xs'
                  : 'text-zinc-500'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {selectedSubjectId === 'english2' && (
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/[0.045] p-0.5">
          <button
            type="button"
            onClick={() => setEnglishSubTab('vocab')}
            className={`rounded-[10px] py-1.5 text-xs font-semibold transition ${
              englishSubTab === 'vocab'
                ? 'bg-white text-zinc-900 shadow-2xs'
                : 'text-zinc-500'
            }`}
          >
            红宝书(6551)
          </button>
          <button
            type="button"
            onClick={() => setEnglishSubTab('journals')}
            className={`rounded-[10px] py-1.5 text-xs font-semibold transition ${
              englishSubTab === 'journals'
                ? 'bg-white text-zinc-900 shadow-2xs'
                : 'text-zinc-500'
            }`}
          >
            外刊精读(25)
          </button>
          <button
            type="button"
            onClick={() => setEnglishSubTab('chapters')}
            className={`rounded-[10px] py-1.5 text-xs font-semibold transition ${
              englishSubTab === 'chapters'
                ? 'bg-white text-zinc-900 shadow-2xs'
                : 'text-zinc-500'
            }`}
          >
            考纲章节
          </button>
        </div>
      )}

      {selectedSubjectId === 'mech-design' && (
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/[0.045] p-0.5">
          {(
            [
              { id: 'principle', label: '机械原理(26)' },
              { id: 'design', label: '机械设计(39)' },
              { id: 'chapters', label: '考纲章节' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMechSubTab(tab.id)}
              className={`rounded-[10px] py-1.5 text-xs font-semibold transition ${
                mechSubTab === tab.id
                  ? 'bg-white text-zinc-900 shadow-2xs'
                  : 'text-zinc-500'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Specialized Subject Studios vs Chapter Tree */}
      {selectedSubjectId === 'math2' && mathSubTab !== 'chapters' ? (
        <Math2Studio
          mode={mathSubTab}
          targetScore={currentSubject?.targetScore ?? 125}
          formulaProgress={mathFormulaProgress}
          examRecords={mathExamRecords}
          customMethods={mathMethods}
          onAskAi={onAskAi}
        />
      ) : selectedSubjectId === 'english2' && englishSubTab === 'vocab' ? (
        <VocabTrainer vocabProgress={vocabProgress} onAskAi={onAskAi} />
      ) : selectedSubjectId === 'english2' && englishSubTab === 'journals' ? (
        <JournalReader
          journalProgress={englishJournalProgress}
          onAskAi={onAskAi}
        />
      ) : selectedSubjectId === 'mech-design' && mechSubTab !== 'chapters' ? (
        <MechStudio
          book={mechSubTab}
          mechCardProgress={mechCardProgress}
          onAskAi={onAskAi}
        />
      ) : (
        <div className="space-y-3.5">
          {/* Minimalist Subject Chapter Overview Card */}
          {currentSubject && (
            <div className="apple-card rounded-2xl p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-medium text-zinc-400">
                    {currentSubject.name} · 考纲章节进度
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-2">
                    <span className="text-base font-bold text-zinc-900 tabular-nums">
                      掌握 {currentMasteryPct}%
                    </span>
                    <span className="text-[11px] text-zinc-400 tabular-nums">
                      已熟练 {masteredChaptersCount}/{currentChapters.length} 章
                    </span>
                  </div>
                </div>
                <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-[10px] font-medium text-zinc-500">
                  点击标签切阶段
                </span>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
                <div
                  className="h-full rounded-full bg-[#0F4C81] transition-all duration-500"
                  style={{ width: `${currentMasteryPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Add Chapter Drawer */}
          {showAddChapter && currentSubject && (
            <form
              onSubmit={handleAddChapter}
              className="apple-card space-y-2.5 rounded-2xl p-3.5"
            >
              <div className="text-xs font-bold text-zinc-900">
                向「{currentSubject.shortName}」新增章节
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newGroup}
                  onChange={(e) => setNewGroup(e.target.value)}
                  placeholder="分组名（如 高等数学）"
                  className="rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-800 outline-none focus:border-[#0F4C81] focus:bg-white"
                />
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="章节标题（必填）"
                  className="rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-800 outline-none focus:border-[#0F4C81] focus:bg-white"
                />
              </div>
              <input
                type="text"
                value={newKeyPoint}
                onChange={(e) => setNewKeyPoint(e.target.value)}
                placeholder="核心考点或 LaTeX 公式（可选，如 $F=3n-2P_L-P_H$）"
                className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-800 outline-none focus:border-[#0F4C81] focus:bg-white"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddChapter(false)}
                  className="rounded-xl px-3 py-1.5 text-xs font-medium text-zinc-500"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-zinc-900 px-4 py-1.5 text-xs font-semibold text-white active:scale-95"
                >
                  保存章节
                </button>
              </div>
            </form>
          )}

          {/* Grouped Inset Chapter Cards */}
          <div className="space-y-4">
            {groupedChapters.map(([groupName, list]) => {
              const groupPct = Math.round(
                (list.reduce((s, c) => s + c.mastery, 0) / (list.length * 3)) * 100,
              );
              return (
                <section key={groupName} className="space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="apple-section-label !pl-0">{groupName}</h2>
                    <div className="flex items-center gap-2">
                      <div className="h-1 w-14 overflow-hidden rounded-full bg-zinc-200/80">
                        <div
                          className="h-full rounded-full bg-[#0F4C81] transition-all"
                          style={{ width: `${groupPct}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-semibold text-zinc-400 tabular-nums">
                        {groupPct}%
                      </span>
                    </div>
                  </div>

                  <div className="apple-card overflow-hidden rounded-2xl divide-y divide-black/[0.05]">
                    {list.map((ch) => {
                      const isExpanded = expandedChapterId === ch.id;
                      const metaHints = [
                        ch.keyPoints.length > 0 ? `${ch.keyPoints.length} 考点` : '',
                        ch.note.trim() ? '有笔记' : '',
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      return (
                        <div key={ch.id}>
                          <div className="flex items-center gap-2.5 px-3.5 py-3">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedChapterId(isExpanded ? null : ch.id)
                              }
                              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                            >
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${MASTERY_DOT_COLORS[ch.mastery]}`}
                              />
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[13px] font-semibold text-zinc-900">
                                  {ch.title}
                                </div>
                                {metaHints && (
                                  <div className="mt-0.5 text-[10px] text-zinc-400">
                                    {metaHints}
                                  </div>
                                )}
                              </div>
                              {isExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCycleMastery(ch)}
                              className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition active:scale-95 ${MASTERY_STYLES[ch.mastery]}`}
                              title="点击切换掌握阶段"
                            >
                              {MASTERY_LABELS[ch.mastery]}
                            </button>
                          </div>

                          {isExpanded && (
                            <div className="space-y-3 border-t border-black/[0.04] bg-[#F9F9F7] px-3.5 py-3">
                              {ch.keyPoints.length > 0 && (
                                <div className="space-y-1.5">
                                  <div className="flex items-center gap-1 text-[11px] font-semibold text-[#0F4C81]">
                                    <Sparkles className="h-3 w-3" />
                                    核心考点与公式
                                  </div>
                                  <div className="space-y-1.5 rounded-xl border border-black/[0.05] bg-white p-2.5 text-zinc-700">
                                    {ch.keyPoints.map((kp, i) => (
                                      <div
                                        key={i}
                                        className="border-b border-black/[0.04] pb-1.5 last:border-b-0 last:pb-0"
                                      >
                                        <MarkdownMath content={kp} className="text-xs" />
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              <div>
                                <label className="mb-1 block text-[11px] font-semibold text-zinc-500">
                                  我的章节笔记 / 易错总结
                                </label>
                                <textarea
                                  rows={3}
                                  defaultValue={ch.note}
                                  onBlur={(e) => handleUpdateNote(ch.id, e.target.value)}
                                  placeholder="记录做题心得、真题高频考法或公式记忆口诀（失焦自动保存）..."
                                  className="w-full rounded-xl border border-black/[0.08] bg-white p-2.5 text-xs text-zinc-700 outline-none focus:border-[#0F4C81]"
                                />
                              </div>

                              <div className="flex items-center justify-between pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteChapter(ch.id)}
                                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-rose-500"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  删除章节
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onAskAi({
                                      personaId: subjectToPersona(ch.subjectId),
                                      prompt: `我正在复习「${currentSubject?.shortName ?? ''} · ${ch.groupName} - ${ch.title}」，请帮我梳理这一章的考研核心考点、高频公式与 2 道典型例题思路。`,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white active:scale-95"
                                >
                                  <Bot className="h-3.5 w-3.5" />
                                  让 AI 精讲本章
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}

            {groupedChapters.length === 0 && (
              <div className="apple-card rounded-2xl border-dashed py-10 text-center text-xs text-zinc-400">
                该科目还没有章节，点击右上角「加章节」自由定制你的考纲
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
