import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarPlus,
  CheckCircle2,
  Circle,
  Clock,
  Flame,
  LayoutTemplate,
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
import {
  computeRemainingSeconds,
  loadPomodoroState,
  savePomodoroState,
  triggerPomodoroCompleteAlert,
} from '../utils/pomodoroStorage';
import {
  computeStudyHeatmap,
  computeStudyStreak,
  createId,
  formatMinutes,
  getDaysUntilExam,
  getShiftedDateKey,
} from '../utils/stats';

interface DashboardPageProps {
  settings: AppSettings;
  subjects: Subject[];
  tasks: StudyTask[];
  focusSessions: FocusSession[];
  dueReviewCount: number;
  onJumpToReview: () => void;
  onJumpToAiPlanner: () => void;
  onJumpToEnglishJournals: () => void;
  onJumpToEnglishVocab: () => void;
}

const TIMER_PRESETS = [25, 45, 60];

const HEATMAP_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-zinc-100',
  1: 'bg-[#0F4C81]/20',
  2: 'bg-[#0F4C81]/45',
  3: 'bg-[#0F4C81]/75',
  4: 'bg-[#0F4C81]',
};

const TASK_TEMPLATES: Array<{
  id: string;
  label: string;
  items: Array<{ subjectId: string; title: string; minutes: number }>;
}> = [
  {
    id: 'weekday',
    label: '工作日三科均衡',
    items: [
      { subjectId: 'math2', title: '数学二：高数/线代核心例题与刷题', minutes: 120 },
      { subjectId: 'english2', title: '英语二：红宝书刷词 60 词 + 精读 1 篇', minutes: 60 },
      { subjectId: 'mech-design', title: '机械设计基础：知识点巩固与计算练习', minutes: 90 },
    ],
  },
  {
    id: 'mock',
    label: '周末模考复盘',
    items: [
      { subjectId: 'math2', title: '数学二：3 小时全真模考计时 & 改错', minutes: 180 },
      { subjectId: 'mech-design', title: '机械原理+设计：专题记忆卡与大题归纳', minutes: 90 },
      { subjectId: 'english2', title: '英语二：长难句拆解 / 作文框架练笔', minutes: 60 },
    ],
  },
];

export function DashboardPage({
  settings,
  subjects,
  tasks,
  focusSessions,
  dueReviewCount,
  onJumpToReview,
  onJumpToAiPlanner,
  onJumpToEnglishJournals,
  onJumpToEnglishVocab,
}: DashboardPageProps) {
  const todayKey = getTodayDateKey();
  const yesterdayKey = getShiftedDateKey(-1);
  const tomorrowKey = getShiftedDateKey(1);

  const enabledSubjects = useMemo(
    () => subjects.filter((s) => s.enabled).sort((a, b) => a.order - b.order),
    [subjects],
  );
  const subjectMap = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects],
  );

  // Timestamp-based lock-screen-proof Pomodoro state
  const initialPomodoro = useMemo(
    () =>
      loadPomodoroState(
        settings.pomodoroMinutes || 45,
        enabledSubjects[0]?.id ?? 'math2',
      ),
    [],
  );
  const [focusSubjectId, setFocusSubjectId] = useState<string>(
    initialPomodoro.focusSubjectId,
  );
  const [presetMinutes, setPresetMinutes] = useState<number>(
    initialPomodoro.presetMinutes,
  );
  const [isRunning, setIsRunning] = useState<boolean>(initialPomodoro.isRunning);
  const [endAt, setEndAt] = useState<number | null>(initialPomodoro.endAt);
  const [pausedRemainingSeconds, setPausedRemainingSeconds] = useState<number>(
    initialPomodoro.pausedRemainingSeconds,
  );
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    computeRemainingSeconds(initialPomodoro),
  );
  const [timerFeedback, setTimerFeedback] = useState<string | null>(null);
  const completingRef = useRef(false);

  // Task creation, carryover, templates & filtering state
  const [taskFilter, setTaskFilter] = useState<string>('all');
  const [showAddTask, setShowAddTask] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskSubjectId, setNewTaskSubjectId] = useState<string>(
    enabledSubjects[0]?.id ?? 'math2',
  );
  const [newTaskMinutes, setNewTaskMinutes] = useState<number>(60);
  const [selectedHeatmapCell, setSelectedHeatmapCell] = useState<{
    dateKey: string;
    minutes: number;
  } | null>(null);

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

  useEffect(() => {
    savePomodoroState({
      isRunning,
      presetMinutes,
      focusSubjectId,
      endAt,
      pausedRemainingSeconds,
    });
  }, [isRunning, presetMinutes, focusSubjectId, endAt, pausedRemainingSeconds]);

  const recordFocusMinutes = useCallback(
    async (minutes: number, notePrefix: string) => {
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
    },
    [focusSubjectId, subjectMap],
  );

  const syncRunningTimer = useCallback(() => {
    if (!isRunning || !endAt) return;
    const rem = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    if (rem <= 0) {
      if (completingRef.current) return;
      completingRef.current = true;
      const resetSecs = presetMinutes * 60;
      setIsRunning(false);
      setEndAt(null);
      setPausedRemainingSeconds(resetSecs);
      setSecondsLeft(resetSecs);
      triggerPomodoroCompleteAlert();
      void recordFocusMinutes(presetMinutes, '专注完成！').finally(() => {
        completingRef.current = false;
      });
      return;
    }
    setSecondsLeft(rem);
  }, [isRunning, endAt, presetMinutes, recordFocusMinutes]);

  useEffect(() => {
    if (!isRunning || !endAt) return;
    syncRunningTimer();
    const interval = window.setInterval(syncRunningTimer, 1000);
    const onWake = () => {
      if (document.visibilityState !== 'hidden') {
        syncRunningTimer();
      }
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [isRunning, endAt, syncRunningTimer]);

  const daysLeft = getDaysUntilExam(settings.examDate);
  const streakStats = useMemo(
    () => computeStudyStreak(focusSessions),
    [focusSessions],
  );
  const heatmapCols = useMemo(
    () => computeStudyHeatmap(focusSessions, 12),
    [focusSessions],
  );

  const todayTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.dateKey === todayKey)
        .sort((a, b) => Number(a.completed) - Number(b.completed) || a.createdAt - b.createdAt),
    [tasks, todayKey],
  );
  const yesterdayCarryoverTasks = useMemo(
    () => tasks.filter((t) => t.dateKey === yesterdayKey && !t.completed),
    [tasks, yesterdayKey],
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

  const elapsedSeconds = Math.max(0, presetMinutes * 60 - secondsLeft);
  const displayMinutes = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const displaySeconds = String(secondsLeft % 60).padStart(2, '0');

  const handleToggleTimer = () => {
    if (isRunning) {
      const rem = computeRemainingSeconds({
        isRunning: true,
        endAt,
        pausedRemainingSeconds,
      });
      setIsRunning(false);
      setEndAt(null);
      setPausedRemainingSeconds(rem);
      setSecondsLeft(rem);
    } else {
      const baseSeconds = secondsLeft > 0 ? secondsLeft : presetMinutes * 60;
      const targetEndAt = Date.now() + baseSeconds * 1000;
      setEndAt(targetEndAt);
      setPausedRemainingSeconds(baseSeconds);
      setSecondsLeft(baseSeconds);
      setIsRunning(true);
    }
  };

  const handleSelectPreset = (minutes: number) => {
    const secs = minutes * 60;
    setIsRunning(false);
    setEndAt(null);
    setPresetMinutes(minutes);
    setPausedRemainingSeconds(secs);
    setSecondsLeft(secs);
  };

  const handleResetTimer = () => {
    const secs = presetMinutes * 60;
    setIsRunning(false);
    setEndAt(null);
    setPausedRemainingSeconds(secs);
    setSecondsLeft(secs);
  };

  const handleSavePartialFocus = async () => {
    const mins = Math.max(1, Math.round(elapsedSeconds / 60));
    const secs = presetMinutes * 60;
    setIsRunning(false);
    setEndAt(null);
    setPausedRemainingSeconds(secs);
    setSecondsLeft(secs);
    await recordFocusMinutes(mins, '已手动结算：');
  };

  const handleCarryoverFromYesterday = async () => {
    if (yesterdayCarryoverTasks.length === 0) return;
    await Promise.all(
      yesterdayCarryoverTasks.map((t) => db.tasks.update(t.id, { dateKey: todayKey })),
    );
  };

  const handlePostponeToTomorrow = async (taskId: string) => {
    await db.tasks.update(taskId, { dateKey: tomorrowKey });
  };

  const handleApplyTemplate = async (templateId: string) => {
    const tpl = TASK_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const now = Date.now();
    const existingTitles = new Set(todayTasks.map((t) => t.title));
    const toCreate = tpl.items.filter(
      (item) =>
        !existingTitles.has(item.title) &&
        enabledSubjects.some((s) => s.id === item.subjectId),
    );
    if (toCreate.length > 0) {
      await db.tasks.bulkAdd(
        toCreate.map((item, idx) => ({
          id: createId('task'),
          subjectId: item.subjectId,
          title: item.title,
          dateKey: todayKey,
          estimatedMinutes: item.minutes,
          completed: false,
          createdAt: now + idx,
        })),
      );
    }
    setShowTemplates(false);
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
      {/* Editorial Minimalist Masthead */}
      <section className="pt-1 pb-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-medium tracking-wide text-zinc-400">
              {settings.targetSchool} · {settings.targetMajor}
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <h1 className="text-[28px] font-extrabold tracking-tight text-zinc-900 tabular-nums leading-none">
                {daysLeft}
              </h1>
              <span className="text-sm font-semibold text-zinc-500">
                天后初试（{settings.examDate}）
              </span>
            </div>
            {settings.motto && (
              <p className="mt-1.5 truncate text-[11px] text-zinc-400">{settings.motto}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onJumpToAiPlanner}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-800 shadow-2xs active:scale-95"
          >
            <Sparkles className="h-3 w-3 text-[#0F4C81]" />
            AI 规划
          </button>
        </div>

        {/* Hairline Focus Progress */}
        <div className="mt-3 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-500">
            <span>
              今日专注 <strong className="font-semibold text-zinc-800">{formatMinutes(todayFocusMinutes)}</strong> / {formatMinutes(settings.dailyGoalMinutes)}
            </span>
            <span className="tabular-nums">
              任务 {completedTasksCount}/{todayTasks.length} · {goalProgress}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/80">
            <div
              className="h-full rounded-full bg-[#0F4C81] transition-all duration-500"
              style={{ width: `${goalProgress}%` }}
            />
          </div>
        </div>
      </section>

      {/* Subtle Quick Access Pill Row */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={onJumpToEnglishJournals}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-black/[0.06] bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-700 shadow-2xs active:scale-95"
        >
          <BookOpen className="h-3.5 w-3.5 text-[#0F4C81]" />
          外刊精读 <span className="text-[11px] text-zinc-400">25</span>
        </button>
        <button
          type="button"
          onClick={onJumpToEnglishVocab}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-black/[0.06] bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-700 shadow-2xs active:scale-95"
        >
          <Sparkles className="h-3.5 w-3.5 text-[#0F4C81]" />
          红宝书 <span className="text-[11px] text-zinc-400">6551</span>
        </button>
        {dueReviewCount > 0 && (
          <button
            type="button"
            onClick={onJumpToReview}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-zinc-900 px-3.5 py-1.5 text-xs font-semibold text-white active:scale-95"
          >
            到期复习 {dueReviewCount}
          </button>
        )}
      </div>

      {/* Minimalist Pomodoro Timer */}
      <section className="apple-card rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-zinc-400" />
            <h2 className="text-xs font-semibold tracking-wide text-zinc-500">专注计时</h2>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-0.5">
            {TIMER_PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => handleSelectPreset(m)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                  presetMinutes === m
                    ? 'bg-white text-zinc-900 shadow-2xs'
                    : 'text-zinc-500'
                }`}
              >
                {m}m
              </button>
            ))}
          </div>
        </div>

        {/* Subject Pills */}
        <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto">
          {enabledSubjects.map((subj) => {
            const active = subj.id === focusSubjectId;
            return (
              <button
                key={subj.id}
                type="button"
                onClick={() => setFocusSubjectId(subj.id)}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium transition ${
                  active
                    ? 'bg-zinc-900 text-white'
                    : 'bg-zinc-100/80 text-zinc-600'
                }`}
              >
                {subj.shortName}
              </button>
            );
          })}
        </div>

        {/* Clock Display & Controls */}
        <div className="mt-3.5 flex items-center justify-between border-t border-zinc-100 pt-3">
          <div>
            <div className="text-[34px] font-bold tracking-tight text-zinc-900 tabular-nums leading-none">
              {displayMinutes}:{displaySeconds}
            </div>
            <div className="mt-1 text-[11px] text-zinc-400">
              {subjectMap.get(focusSubjectId)?.shortName ?? '学习'}
              {isRunning ? ' · 后台真实计时中' : ' · 准备就绪'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleTimer}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-900 text-white shadow-sm active:scale-95"
              aria-label={isRunning ? '暂停专注' : '开始专注'}
            >
              {isRunning ? <Pause className="h-4.5 w-4.5" /> : <Play className="h-4.5 w-4.5 pl-0.5" />}
            </button>
            <button
              type="button"
              onClick={handleResetTimer}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-black/[0.07] bg-white text-zinc-500 active:scale-95"
              aria-label="重置计时器"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            {elapsedSeconds >= 60 && (
              <button
                type="button"
                onClick={handleSavePartialFocus}
                className="flex h-9 items-center gap-1 rounded-full bg-[#0F4C81] px-3 text-[11px] font-semibold text-white active:scale-95"
                title="提前结束并记入已专注时长"
              >
                <Save className="h-3 w-3" />
                结算
              </button>
            )}
          </div>
        </div>

        {timerFeedback && (
          <div className="mt-2.5 rounded-xl bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-700">
            {timerFeedback}
          </div>
        )}
      </section>

      {/* Today's Tasks Section (placed right below timer for immediate action!) */}
      <section className="apple-card rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold tracking-wide text-zinc-500">今日任务</h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowTemplates((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-zinc-500 hover:bg-zinc-100"
            >
              <LayoutTemplate className="h-3 w-3" />
              模板
            </button>
            <button
              type="button"
              onClick={() => setShowAddTask((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full bg-zinc-900 px-3 py-1 text-[11px] font-semibold text-white"
            >
              <Plus className="h-3 w-3" />
              新建
            </button>
          </div>
        </div>

        {yesterdayCarryoverTasks.length > 0 && (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl bg-zinc-50 px-3 py-2 text-xs">
            <span className="text-zinc-600">
              昨日还有 <strong className="text-zinc-900">{yesterdayCarryoverTasks.length}</strong> 项未完成
            </span>
            <button
              type="button"
              onClick={() => void handleCarryoverFromYesterday()}
              className="shrink-0 rounded-full bg-zinc-900 px-2.5 py-0.5 text-[11px] font-semibold text-white"
            >
              顺延今天
            </button>
          </div>
        )}

        {showTemplates && (
          <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-xl bg-zinc-50 p-2">
            {TASK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => void handleApplyTemplate(tpl.id)}
                className="rounded-lg border border-black/[0.05] bg-white px-2.5 py-2 text-left transition active:bg-zinc-100"
              >
                <div className="text-xs font-semibold text-zinc-900">{tpl.label}</div>
                <div className="mt-0.5 text-[10px] text-zinc-400">
                  导入 {tpl.items.length} 项任务
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Subject filter */}
        <div className="no-scrollbar mt-2.5 flex gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setTaskFilter('all')}
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              taskFilter === 'all'
                ? 'bg-zinc-900 text-white'
                : 'text-zinc-500 hover:bg-zinc-100'
            }`}
          >
            全部 {todayTasks.length}
          </button>
          {enabledSubjects.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setTaskFilter(s.id)}
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                taskFilter === s.id
                  ? 'bg-[#0F4C81] text-white'
                  : 'text-zinc-500 hover:bg-zinc-100'
              }`}
            >
              {s.shortName}
            </button>
          ))}
        </div>

        {/* Inline Add Task Form */}
        {showAddTask && (
          <form
            onSubmit={handleAddTask}
            className="mt-3 space-y-2 rounded-xl border border-black/[0.06] bg-zinc-50 p-3"
          >
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="输入任务，如：高数刷 10 道微分方程..."
              className="w-full rounded-lg border border-black/[0.08] bg-white px-3 py-2 text-xs outline-none focus:border-zinc-900"
            />
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={newTaskSubjectId}
                onChange={(e) => setNewTaskSubjectId(e.target.value)}
                className="rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs text-zinc-700"
              >
                {enabledSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.shortName}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1 text-xs text-zinc-500">
                <input
                  type="number"
                  min={10}
                  max={360}
                  step={5}
                  value={newTaskMinutes}
                  onChange={(e) => setNewTaskMinutes(Number(e.target.value) || 30)}
                  className="w-14 rounded-lg border border-black/[0.08] bg-white px-2 py-1 text-center text-xs text-zinc-800"
                />
                <span>分钟</span>
              </div>
              <button
                type="submit"
                className="ml-auto rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                添加
              </button>
            </div>
          </form>
        )}

        {/* Hairline Task List */}
        <div className="mt-2 divide-y divide-zinc-100">
          {filteredTasks.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-400">
              今日暂无任务，点右上角「新建」或「模板」快速安排
            </div>
          ) : (
            filteredTasks.map((task) => {
              const subj = subjectMap.get(task.subjectId);
              return (
                <div
                  key={task.id}
                  className={`flex items-start gap-2.5 py-2.5 transition ${
                    task.completed ? 'opacity-50' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleTask(task)}
                    className="mt-0.5 shrink-0 text-zinc-400"
                    aria-label={task.completed ? '取消完成' : '标记完成'}
                  >
                    {task.completed ? (
                      <CheckCircle2 className="h-[18px] w-[18px] text-[#0F4C81]" />
                    ) : (
                      <Circle className="h-[18px] w-[18px] text-zinc-300" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-[13px] leading-snug ${
                        task.completed ? 'text-zinc-400 line-through' : 'text-zinc-800'
                      }`}
                    >
                      {task.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-zinc-400">
                      {subj && <span>{subj.shortName}</span>}
                      <span>· {task.estimatedMinutes} 分钟</span>
                    </div>
                  </div>
                  {!task.completed && (
                    <button
                      type="button"
                      onClick={() => void handlePostponeToTomorrow(task.id)}
                      className="shrink-0 rounded-lg p-1 text-zinc-300 hover:text-zinc-700"
                      title="顺延到明天"
                      aria-label="顺延到明天"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteTask(task.id)}
                    className="shrink-0 rounded-lg p-1 text-zinc-300 hover:text-rose-500"
                    aria-label="删除任务"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Minimalist 12-Week Study Streak & Heatmap */}
      <section className="apple-card rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Flame className="h-3.5 w-3.5 text-[#0F4C81]" />
            <h2 className="text-xs font-semibold tracking-wide text-zinc-500">专注热力图</h2>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-zinc-500 tabular-nums">
            <span>
              连续 <strong className="text-zinc-900">{streakStats.currentStreak}</strong> 天
            </span>
            <span>
              累计 <strong className="text-zinc-900">{formatMinutes(streakStats.totalMinutes)}</strong>
            </span>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto">
          <div className="grid grid-cols-12 gap-1.5">
            {heatmapCols.map((col, wIdx) => (
              <div key={wIdx} className="grid grid-rows-7 gap-1.5">
                {col.map((cell) => (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => setSelectedHeatmapCell(cell)}
                    title={`${cell.dateKey}: ${cell.minutes} 分钟`}
                    className={`aspect-square w-full rounded-[3px] transition ${
                      HEATMAP_COLORS[cell.level]
                    } ${
                      selectedHeatmapCell?.dateKey === cell.dateKey
                        ? 'ring-1.5 ring-zinc-900 ring-offset-1'
                        : ''
                    }`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className="mt-2.5 flex items-center justify-between text-[10px] text-zinc-400">
          <span>
            {selectedHeatmapCell
              ? `${selectedHeatmapCell.dateKey}：专注 ${formatMinutes(selectedHeatmapCell.minutes)}`
              : `最长连续 ${streakStats.longestStreak} 天 · 活跃 ${streakStats.activeDays} 天`}
          </span>
          <div className="flex items-center gap-1">
            <span>少</span>
            {([0, 1, 2, 3, 4] as const).map((lv) => (
              <span
                key={lv}
                className={`inline-block h-2 w-2 rounded-[2px] ${HEATMAP_COLORS[lv]}`}
              />
            ))}
            <span>多</span>
          </div>
        </div>
      </section>
    </div>
  );
}
