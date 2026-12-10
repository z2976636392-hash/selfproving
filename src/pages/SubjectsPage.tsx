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
  0: 'bg-slate-100 text-slate-500 border-slate-200',
  1: 'bg-amber-50 text-amber-700 border-amber-200',
  2: 'bg-sky-50 text-[#0F4C81] border-sky-200',
  3: 'bg-emerald-50 text-emerald-700 border-emerald-200',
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

  return (
    <div className="space-y-4 pb-24">
      <header className="flex items-center justify-between gap-2 pt-1">
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-slate-900">科目与考纲知识树</h1>
          <p className="text-xs text-slate-500">
            点按状态胶囊打卡掌握度，支持离线公式与红宝书刷词
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddChapter((v) => !v)}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white shadow-xs active:scale-95"
        >
          <Plus className="h-3.5 w-3.5" />
          加章节
        </button>
      </header>

      {/* Subject Selector Cards */}
      <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
        {enabledSubjects.map((subj) => {
          const pct = computeSubjectMasteryPercent(chapters, subj.id);
          const active = subj.id === selectedSubjectId;
          return (
            <button
              key={subj.id}
              type="button"
              onClick={() => setSelectedSubjectId(subj.id)}
              className={`min-w-[144px] shrink-0 rounded-2xl border p-3 text-left transition ${
                active
                  ? 'border-transparent text-white shadow-md'
                  : 'border-slate-200/80 bg-white text-slate-800'
              }`}
              style={active ? { backgroundColor: subj.color } : undefined}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">{subj.shortName}</span>
                <span
                  className={`text-[11px] font-semibold ${
                    active ? 'text-white/90' : 'text-slate-400'
                  }`}
                >
                  目标 {subj.targetScore}
                </span>
              </div>
              <div
                className={`mt-1 truncate text-[11px] ${
                  active ? 'text-white/85' : 'text-slate-500'
                }`}
              >
                {subj.name}
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <div
                  className={`h-1.5 flex-1 overflow-hidden rounded-full ${
                    active ? 'bg-white/25' : 'bg-slate-100'
                  }`}
                >
                  <div
                    className={`h-full rounded-full transition-all ${
                      active ? 'bg-white' : ''
                    }`}
                    style={{
                      width: `${pct}%`,
                      backgroundColor: active ? undefined : subj.color,
                    }}
                  />
                </div>
                <span className="text-[11px] font-bold tabular-nums">{pct}%</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Current Subject Summary */}
      {currentSubject && (
        <div className="flex items-center justify-between rounded-2xl border border-slate-200/70 bg-white px-4 py-3">
          <div>
            <div className="text-sm font-bold text-slate-800">{currentSubject.name}</div>
            <div className="text-xs text-slate-500">{currentSubject.subtitle}</div>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-400">共 {currentChapters.length} 章</div>
            <div className="text-xs font-semibold text-emerald-600">
              已掌握 {currentChapters.filter((c) => c.mastery === 3).length} 章
            </div>
          </div>
        </div>
      )}

      {/* Math II Sub-Mode Switcher: Formulas / Methods / Mock Exams / Chapters */}
      {selectedSubjectId === 'math2' && (
        <div className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-200/70 p-1">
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
              className={`rounded-xl py-2 text-xs font-bold transition ${
                mathSubTab === tab.id
                  ? 'bg-white text-[#0F4C81] shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* English II Sub-Mode Switcher: Hongbaoshu / 25 Journals / Chapters */}
      {selectedSubjectId === 'english2' && (
        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setEnglishSubTab('vocab')}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              englishSubTab === 'vocab'
                ? 'bg-white text-teal-700 shadow-xs'
                : 'text-slate-600'
            }`}
          >
            红宝书(6551)
          </button>
          <button
            type="button"
            onClick={() => setEnglishSubTab('journals')}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              englishSubTab === 'journals'
                ? 'bg-white text-teal-700 shadow-xs'
                : 'text-slate-600'
            }`}
          >
            外刊精读(25)
          </button>
          <button
            type="button"
            onClick={() => setEnglishSubTab('chapters')}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              englishSubTab === 'chapters'
                ? 'bg-white text-teal-700 shadow-xs'
                : 'text-slate-600'
            }`}
          >
            考纲章节
          </button>
        </div>
      )}

      {/* Mechanical Design Sub-Mode Switcher: Principle (26) / Design (39) / Chapters */}
      {selectedSubjectId === 'mech-design' && (
        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/70 p-1">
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
              className={`rounded-xl py-2 text-xs font-bold transition ${
                mechSubTab === tab.id
                  ? 'bg-white text-amber-700 shadow-xs'
                  : 'text-slate-600'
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
        <>

      {/* Add Chapter Drawer */}
      {showAddChapter && currentSubject && (
        <form
          onSubmit={handleAddChapter}
          className="space-y-2.5 rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5"
        >
          <div className="text-xs font-bold text-[#0F4C81]">
            向「{currentSubject.shortName}」新增章节
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={newGroup}
              onChange={(e) => setNewGroup(e.target.value)}
              placeholder="分组名（如 高等数学）"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
            />
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="章节标题（必填）"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
            />
          </div>
          <input
            type="text"
            value={newKeyPoint}
            onChange={(e) => setNewKeyPoint(e.target.value)}
            placeholder="核心考点或 LaTeX 公式（可选，如 $F=3n-2P_L-P_H$）"
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddChapter(false)}
              className="rounded-xl px-3 py-1.5 text-xs text-slate-500"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#0F4C81] px-4 py-1.5 text-xs font-semibold text-white"
            >
              保存章节
            </button>
          </div>
        </form>
      )}

      {/* Grouped Chapter Tree */}
      <div className="space-y-4">
        {groupedChapters.map(([groupName, list]) => {
          const groupPct = Math.round(
            (list.reduce((s, c) => s + c.mastery, 0) / (list.length * 3)) * 100,
          );
          return (
            <section key={groupName} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-bold tracking-wide text-slate-500 uppercase">
                  {groupName}
                </h2>
                <span className="text-xs font-semibold text-slate-400">
                  掌握度 {groupPct}%
                </span>
              </div>

              <div className="space-y-2">
                {list.map((ch) => {
                  const isExpanded = expandedChapterId === ch.id;
                  return (
                    <div
                      key={ch.id}
                      className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs"
                    >
                      <div className="flex items-center gap-2 px-3.5 py-3">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedChapterId(isExpanded ? null : ch.id)
                          }
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
                          ) : (
                            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                          )}
                          <span className="truncate text-sm font-semibold text-slate-800">
                            {ch.title}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCycleMastery(ch)}
                          className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 ${MASTERY_STYLES[ch.mastery]}`}
                          title="点击切换掌握阶段"
                        >
                          {MASTERY_LABELS[ch.mastery]}
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="space-y-3 border-t border-slate-100 bg-slate-50/70 px-3.5 py-3">
                          {ch.keyPoints.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1 text-[11px] font-bold text-[#0F4C81]">
                                <Sparkles className="h-3.5 w-3.5" />
                                核心考点与公式
                              </div>
                              <div className="space-y-1.5 rounded-xl bg-white p-2.5 text-slate-700 ring-1 ring-slate-200/70">
                                {ch.keyPoints.map((kp, i) => (
                                  <div key={i} className="border-b border-slate-100 pb-1.5 last:border-b-0 last:pb-0">
                                    <MarkdownMath content={kp} className="text-xs" />
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                              我的章节笔记 / 易错总结
                            </label>
                            <textarea
                              rows={3}
                              defaultValue={ch.note}
                              onBlur={(e) => handleUpdateNote(ch.id, e.target.value)}
                              placeholder="记录做题心得、真题高频考法或公式记忆口诀（失焦自动保存）..."
                              className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-700 outline-none focus:border-[#0F4C81]"
                            />
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteChapter(ch.id)}
                              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-500"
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
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white active:scale-95"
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
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-10 text-center text-xs text-slate-400">
            该科目还没有章节，点击右上角「加章节」自由定制你的考纲
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
}
