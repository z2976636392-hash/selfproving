import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Clock,
  Flame,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { db } from '../db/database';
import { getTodayDateKey } from '../db/seedData';
import type {
  AppSettings,
  FocusSession,
  StudyTask,
  Subject,
} from '../types/models';
import { createId, formatMinutes, getDaysUntilExam } from '../utils/stats';

interface DashboardPageProps {
  settings: AppSettings;
  subjects: Subject[];
  tasks: StudyTask[];
  focusSessions: FocusSession[];
  dueReviewCount: number;
  onJumpToReview: () => void;
  onJumpToAiPlanner: () => void;
}

const TIMER_PRESETS = [25, 45, 60];

export function DashboardPage({
  settings,
  subjects,
  tasks,
  focusSessions,
  dueReviewCount,
  onJumpToReview,
  onJumpToAiPlanner,
}: DashboardPageProps) {
  const todayKey = getTodayDateKey();
  const enabledSubjects = useMemo(
    () => subjects.filter((s) => s.enabled).sort((a, b) => a.order - b.order),
    [subjects],
  );
  const subjectMap = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects],
  );

  // Pomodoro state
  const [focusSubjectId, setFocusSubjectId] = useState<string>(
    enabledSubjects[0]?.id ?? 'math2',
  );
  const [presetMinutes, setPresetMinutes] = useState<number>(
    settings.pomodoroMinutes || 45,
  );
  const [secondsLeft, setSecondsLeft] = useState<number>(
    (settings.pomodoroMinutes || 45) * 60,
  );
  const [isRunning, setIsRunning] = useState(false);
  const [timerFeedback, setTimerFeedback] = useState<string | null>(null);

  // Task creation & filtering state
  const [taskFilter, setTaskFilter] = useState<string>('all');
  const [showAddTask, setShowAddTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskSubjectId, setNewTaskSubjectId] = useState<string>(
    enabledSubjects[0]?.id ?? 'math2',
  );
  const [newTaskMinutes, setNewTaskMinutes] = useState<number>(60);

  useEffect(() => {
    if (
      enabledSubjects.length > 0 &&
      !enabledSubjects.some((s) => s.id === focusSubjectId)
    ) {
      setFocusSubjectId(enabledSubjects[0].id);
    }
    if (
      enabledSubjects.length > 0 &&
      !enabledSubjects.some((s) => s.id === newTaskSubjectId)
    ) {
      setNewTaskSubjectId(enabledSubjects[0].id);
    }
  }, [enabledSubjects, focusSubjectId, newTaskSubjectId]);

  const recordFocusMinutes = async (minutes: number, notePrefix: string) => {
    const safeMinutes = Math.max(1, Math.round(minutes));
    await db.focusSessions.add({
      id: createId('focus'),
      subjectId: focusSubjectId,
      durationMinutes: safeMinutes,
      dateKey: getTodayDateKey(),
      completedAt: Date.now(),
    });
    const subjectName = subjectMap.get(focusSubjectId)?.shortName ?? '学习';
    setTimerFeedback(`${notePrefix}已记录 ${subjectName} 专注 ${safeMinutes} 分钟`);
    setTimeout(() => setTimerFeedback(null), 3500);
  };

  useEffect(() => {
    if (!isRunning) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          setIsRunning(false);
          void recordFocusMinutes(presetMinutes, '专注完成！');
          return presetMinutes * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isRunning, presetMinutes, focusSubjectId]);

  const daysLeft = getDaysUntilExam(settings.examDate);
  const todayTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.dateKey === todayKey)
        .sort((a, b) => Number(a.completed) - Number(b.completed) || a.createdAt - b.createdAt),
    [tasks, todayKey],
  );
  const filteredTasks = useMemo(
    () =>
      taskFilter === 'all'
        ? todayTasks
        : todayTasks.filter((t) => t.subjectId === taskFilter),
    [todayTasks, taskFilter],
  );

  const todayFocusMinutes = useMemo(
    () =>
      focusSessions
        .filter((s) => s.dateKey === todayKey)
        .reduce((sum, s) => sum + s.durationMinutes, 0),
    [focusSessions, todayKey],
  );

  const completedTasksCount = todayTasks.filter((t) => t.completed).length;
  const goalProgress = Math.min(
    100,
    Math.round((todayFocusMinutes / Math.max(1, settings.dailyGoalMinutes)) * 100),
  );

  const elapsedSeconds = presetMinutes * 60 - secondsLeft;
  const displayMinutes = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const displaySeconds = String(secondsLeft % 60).padStart(2, '0');

  const handleSelectPreset = (minutes: number) => {
    setIsRunning(false);
    setPresetMinutes(minutes);
    setSecondsLeft(minutes * 60);
  };

  const handleResetTimer = () => {
    setIsRunning(false);
    setSecondsLeft(presetMinutes * 60);
  };

  const handleSavePartialFocus = async () => {
    const mins = Math.max(1, Math.round(elapsedSeconds / 60));
    setIsRunning(false);
    setSecondsLeft(presetMinutes * 60);
    await recordFocusMinutes(mins, '已手动结算：');
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTaskTitle.trim();
    if (!title) return;
    await db.tasks.add({
      id: createId('task'),
      subjectId: newTaskSubjectId,
      title,
      dateKey: todayKey,
      estimatedMinutes: Math.max(10, newTaskMinutes),
      completed: false,
      createdAt: Date.now(),
    });
    setNewTaskTitle('');
    setShowAddTask(false);
  };

  const handleToggleTask = async (task: StudyTask) => {
    await db.tasks.update(task.id, {
      completed: !task.completed,
      completedAt: !task.completed ? Date.now() : undefined,
    });
  };

  const handleDeleteTask = async (taskId: string) => {
    await db.tasks.delete(taskId);
  };

  return (
    <div className="space-y-4 pb-24">
      {/* XJTU Hero Countdown Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0F4C81] via-[#135B96] to-[#1D74A8] p-5 text-white shadow-lg shadow-[#0F4C81]/20">
        <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-white/10 blur-2xl" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium backdrop-blur-sm">
              {settings.targetSchool} · {settings.targetMajor}
            </span>
            <h1 className="mt-2 text-lg font-bold tracking-tight">selfproving</h1>
            <p className="mt-0.5 text-xs text-sky-100/90">{settings.motto}</p>
          </div>
          <div className="rounded-2xl bg-white/15 px-3.5 py-2 text-right backdrop-blur-sm">
            <div className="text-[11px] text-sky-100">距 {settings.examDate}</div>
            <div className="flex items-baseline justify-end gap-1">
              <span className="text-3xl font-extrabold tabular-nums">{daysLeft}</span>
              <span className="text-xs font-medium">天</span>
            </div>
          </div>
        </div>

        {/* Daily Progress Row */}
        <div className="mt-4 rounded-2xl bg-black/15 p-3 backdrop-blur-sm">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-sky-100">
              <Flame className="h-3.5 w-3.5 text-amber-300" />
              今日专注：{formatMinutes(todayFocusMinutes)} / {formatMinutes(settings.dailyGoalMinutes)}
            </span>
            <span className="font-semibold text-white">{goalProgress}%</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-amber-300 transition-all duration-500"
              style={{ width: `${goalProgress}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-sky-100/90">
            <span>
              今日任务：{completedTasksCount} / {todayTasks.length} 已完成
            </span>
            <button
              type="button"
              onClick={onJumpToAiPlanner}
              className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 font-medium text-white active:bg-white/30"
            >
              <Sparkles className="h-3 w-3" />
              AI 规划今日
            </button>
          </div>
        </div>
      </section>

      {/* Due Review Quick Banner */}
      {dueReviewCount > 0 && (
        <button
          type="button"
          onClick={onJumpToReview}
          className="flex w-full items-center justify-between rounded-2xl border border-amber-200/80 bg-amber-50/90 px-4 py-3 text-left transition active:scale-[0.99]"
        >
          <div>
            <div className="text-sm font-semibold text-amber-900">
              今日有 {dueReviewCount} 项到期复习（错题 / 单词与公式卡）
            </div>
            <div className="text-xs text-amber-700/90">
              趁艾宾浩斯遗忘临界点巩固一遍，点击立即抽背
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-amber-500 px-3 py-1 text-xs font-semibold text-white">
            去复习
          </span>
        </button>
      )}

      {/* Embedded Pomodoro Timer */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#0F4C81]" />
            <h2 className="text-sm font-bold text-slate-800">考研专注计时</h2>
          </div>
          <div className="flex items-center gap-1 rounded-full bg-slate-100 p-0.5">
            {TIMER_PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => handleSelectPreset(m)}
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition ${
                  presetMinutes === m
                    ? 'bg-[#0F4C81] text-white shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                {m}m
              </button>
            ))}
          </div>
        </div>

        {/* Subject Pills */}
        <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {enabledSubjects.map((subj) => {
            const active = subj.id === focusSubjectId;
            return (
              <button
                key={subj.id}
                type="button"
                onClick={() => setFocusSubjectId(subj.id)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition ${
                  active
                    ? 'border-transparent text-white shadow-xs'
                    : 'border-slate-200 bg-slate-50 text-slate-600'
                }`}
                style={active ? { backgroundColor: subj.color } : undefined}
              >
                {subj.shortName}
              </button>
            );
          })}
        </div>

        {/* Clock Display & Controls */}
        <div className="mt-3 flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-3">
          <div>
            <div className="text-3xl font-extrabold tracking-wider text-slate-900 tabular-nums">
              {displayMinutes}:{displaySeconds}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              当前科目：{subjectMap.get(focusSubjectId)?.name ?? '未选择'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsRunning((r) => !r)}
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0F4C81] text-white shadow-md shadow-[#0F4C81]/25 active:scale-95"
              aria-label={isRunning ? '暂停专注' : '开始专注'}
            >
              {isRunning ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 pl-0.5" />}
            </button>
            <button
              type="button"
              onClick={handleResetTimer}
              className="flex h-10 w-10 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-600 active:scale-95"
              aria-label="重置计时器"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            {elapsedSeconds >= 60 && (
              <button
                type="button"
                onClick={handleSavePartialFocus}
                className="flex h-10 items-center gap-1 rounded-2xl bg-emerald-600 px-3 text-xs font-semibold text-white active:scale-95"
                title="提前结束并记入已专注时长"
              >
                <Save className="h-3.5 w-3.5" />
                结算
              </button>
            )}
          </div>
        </div>

        {timerFeedback && (
          <div className="mt-2 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700">
            {timerFeedback}
          </div>
        )}
      </section>

      {/* Daily Tasks Section */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-800">今日学习清单</h2>
          <button
            type="button"
            onClick={() => setShowAddTask((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81]/10 px-3 py-1 text-xs font-semibold text-[#0F4C81] active:bg-[#0F4C81]/20"
          >
            <Plus className="h-3.5 w-3.5" />
            新建任务
          </button>
        </div>

        {/* Subject filter */}
        <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setTaskFilter('all')}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
              taskFilter === 'all'
                ? 'bg-slate-800 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            全部 ({todayTasks.length})
          </button>
          {enabledSubjects.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setTaskFilter(s.id)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
                taskFilter === s.id
                  ? 'text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
              style={taskFilter === s.id ? { backgroundColor: s.color } : undefined}
            >
              {s.shortName}
            </button>
          ))}
        </div>

        {/* Inline Add Task Form */}
        {showAddTask && (
          <form
            onSubmit={handleAddTask}
            className="mt-3 space-y-2.5 rounded-2xl border border-sky-100 bg-sky-50/60 p-3"
          >
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="例如：高数刷 10 道微分方程 / 背 30 个英语二真题词"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#0F4C81]"
            />
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={newTaskSubjectId}
                onChange={(e) => setNewTaskSubjectId(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              >
                {enabledSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1 text-xs text-slate-600">
                <span>预计</span>
                <input
                  type="number"
                  min={10}
                  max={360}
                  step={5}
                  value={newTaskMinutes}
                  onChange={(e) => setNewTaskMinutes(Number(e.target.value) || 30)}
                  className="w-16 rounded-xl border border-slate-200 bg-white px-2 py-1 text-center text-xs"
                />
                <span>分钟</span>
              </div>
              <button
                type="submit"
                className="ml-auto rounded-xl bg-[#0F4C81] px-4 py-1.5 text-xs font-semibold text-white"
              >
                添加
              </button>
            </div>
          </form>
        )}

        {/* Task List */}
        <div className="mt-3 space-y-2">
          {filteredTasks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
              今日暂无任务，点击右上角「新建任务」规划今天的学习吧
            </div>
          ) : (
            filteredTasks.map((task) => {
              const subj = subjectMap.get(task.subjectId);
              return (
                <div
                  key={task.id}
                  className={`flex items-start gap-3 rounded-2xl border px-3 py-2.5 transition ${
                    task.completed
                      ? 'border-slate-100 bg-slate-50/70 opacity-70'
                      : 'border-slate-200/80 bg-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleTask(task)}
                    className="mt-0.5 shrink-0 text-[#0F4C81]"
                    aria-label={task.completed ? '取消完成' : '标记完成'}
                  >
                    {task.completed ? (
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    ) : (
                      <Circle className="h-5 w-5 text-slate-300" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-sm leading-snug ${
                        task.completed ? 'text-slate-400 line-through' : 'text-slate-800'
                      }`}
                    >
                      {task.title}
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                      {subj && (
                        <span
                          className="rounded-md px-1.5 py-0.5 font-medium text-white"
                          style={{ backgroundColor: subj.color }}
                        >
                          {subj.shortName}
                        </span>
                      )}
                      <span>预计 {task.estimatedMinutes} 分钟</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteTask(task.id)}
                    className="shrink-0 rounded-lg p-1 text-slate-300 hover:text-rose-500"
                    aria-label="删除任务"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
