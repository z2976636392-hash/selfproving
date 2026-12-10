import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { db } from '../../db/database';
import type { AppSettings, Subject } from '../../types/models';
import { createId } from '../../utils/stats';

interface GoalSubjectsPanelProps {
  settings: AppSettings;
  subjects: Subject[];
  onNotify: (msg: string) => void;
}

const COLOR_SWATCHES = ['#0F4C81', '#0D9488', '#D97706', '#DC2626', '#7C3AED', '#2563EB'];

export function GoalSubjectsPanel({
  settings,
  subjects,
  onNotify,
}: GoalSubjectsPanelProps) {
  const [targetSchool, setTargetSchool] = useState(settings.targetSchool);
  const [targetMajor, setTargetMajor] = useState(settings.targetMajor);
  const [examDate, setExamDate] = useState(settings.examDate);
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(settings.dailyGoalMinutes);
  const [motto, setMotto] = useState(settings.motto);

  const [showAddSubject, setShowAddSubject] = useState(false);
  const [subName, setSubName] = useState('');
  const [subShort, setSubShort] = useState('');
  const [subScore, setSubScore] = useState(100);
  const [subColor, setSubColor] = useState(COLOR_SWATCHES[4]);

  useEffect(() => {
    setTargetSchool(settings.targetSchool);
    setTargetMajor(settings.targetMajor);
    setExamDate(settings.examDate);
    setDailyGoalMinutes(settings.dailyGoalMinutes);
    setMotto(settings.motto);
  }, [settings]);

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    await db.settings.update('main', {
      targetSchool: targetSchool.trim() || '西安交通大学',
      targetMajor: targetMajor.trim() || '机械工程（专硕）',
      examDate: examDate || '2027-12-19',
      dailyGoalMinutes: Math.max(30, dailyGoalMinutes),
      motto: motto.trim(),
    });
    onNotify('考研目标与倒计时设置已保存');
  };

  const handleToggleSubject = async (sub: Subject) => {
    await db.subjects.update(sub.id, { enabled: !sub.enabled });
  };

  const handleUpdateTargetScore = async (sub: Subject, score: number) => {
    await db.subjects.update(sub.id, { targetScore: Math.max(10, Math.min(300, score)) });
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subName.trim()) return;
    const maxOrder = subjects.reduce((m, s) => Math.max(m, s.order), 0);
    await db.subjects.add({
      id: createId('subj'),
      name: subName.trim(),
      shortName: subShort.trim() || subName.trim().slice(0, 2),
      subtitle: '自定义备考科目',
      color: subColor,
      targetScore: subScore || 100,
      enabled: true,
      order: maxOrder + 1,
      isBuiltin: false,
    });
    setSubName('');
    setSubShort('');
    setShowAddSubject(false);
    onNotify('已新增自定义科目');
  };

  const handleDeleteSubject = async (sub: Subject) => {
    if (sub.isBuiltin) return;
    await db.transaction('rw', [db.subjects, db.chapters], async () => {
      await db.chapters.where('subjectId').equals(sub.id).delete();
      await db.subjects.delete(sub.id);
    });
    onNotify(`已删除科目「${sub.name}」`);
  };

  return (
    <div className="space-y-3">
      {/* Exam Goal Settings */}
      <section className="apple-card rounded-2xl p-4">
        <h2 className="text-sm font-bold text-zinc-900">考研目标与倒计时</h2>
        <form onSubmit={handleSaveGoal} className="mt-3 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                目标院校
              </label>
              <input
                type="text"
                value={targetSchool}
                onChange={(e) => setTargetSchool(e.target.value)}
                className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[#0F4C81] focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                目标专业
              </label>
              <input
                type="text"
                value={targetMajor}
                onChange={(e) => setTargetMajor(e.target.value)}
                className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[#0F4C81] focus:bg-white"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                初试日期
              </label>
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[#0F4C81] focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                每日专注目标（分）
              </label>
              <input
                type="number"
                min={30}
                max={960}
                step={30}
                value={dailyGoalMinutes}
                onChange={(e) => setDailyGoalMinutes(Number(e.target.value) || 360)}
                className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[#0F4C81] focus:bg-white"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-500">
              顶部激励语
            </label>
            <input
              type="text"
              value={motto}
              onChange={(e) => setMotto(e.target.value)}
              className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[#0F4C81] focus:bg-white"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-xl bg-zinc-900 py-2.5 text-xs font-semibold text-white active:scale-98"
          >
            保存考研目标
          </button>
        </form>
      </section>

      {/* Subject Management */}
      <section className="apple-card rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-zinc-900">备考科目管理</h2>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              前期可隐藏政治，专注数二、英二和机械设计基础
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddSubject((v) => !v)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-white active:scale-95"
          >
            <Plus className="h-3 w-3" />
            新增
          </button>
        </div>

        {showAddSubject && (
          <form
            onSubmit={handleAddSubject}
            className="mt-3 space-y-2 rounded-xl border border-black/[0.06] bg-[#F9F9F7] p-3"
          >
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                placeholder="科目全称（如 复试机械制造）"
                className="rounded-xl border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#0F4C81]"
              />
              <input
                type="text"
                value={subShort}
                onChange={(e) => setSubShort(e.target.value)}
                placeholder="简称（2-3字）"
                className="rounded-xl border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#0F4C81]"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {COLOR_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setSubColor(c)}
                    className={`h-5 w-5 rounded-full ${
                      subColor === c ? 'ring-2 ring-zinc-900 ring-offset-1' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <input
                type="number"
                value={subScore}
                onChange={(e) => setSubScore(Number(e.target.value) || 100)}
                className="w-16 rounded-xl border border-black/[0.08] bg-white px-2 py-1 text-center text-xs"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white"
              >
                添加
              </button>
            </div>
          </form>
        )}

        <div className="mt-3 divide-y divide-black/[0.05] overflow-hidden rounded-xl border border-black/[0.06]">
          {[...subjects]
            .sort((a, b) => a.order - b.order)
            .map((sub) => (
              <div
                key={sub.id}
                className="flex items-center justify-between gap-2 bg-white px-3 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: sub.color }}
                  />
                  <span className="truncate text-xs font-semibold text-zinc-900">
                    {sub.name}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <label className="flex items-center gap-1 text-[11px] text-zinc-400">
                    目标
                    <input
                      type="number"
                      defaultValue={sub.targetScore}
                      onBlur={(e) =>
                        handleUpdateTargetScore(sub, Number(e.target.value) || sub.targetScore)
                      }
                      className="w-12 rounded-lg border border-black/[0.08] bg-[#F9F9F7] px-1.5 py-0.5 text-center text-xs text-zinc-800 tabular-nums"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => handleToggleSubject(sub)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      sub.enabled
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-zinc-100 text-zinc-400'
                    }`}
                  >
                    {sub.enabled ? '启用' : '隐藏'}
                  </button>
                  {!sub.isBuiltin && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSubject(sub)}
                      className="p-1 text-zinc-300 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
        </div>
      </section>
    </div>
  );
}
