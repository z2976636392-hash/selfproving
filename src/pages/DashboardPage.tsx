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
  0: 'bg-slate-100',
  1: 'bg-sky-200',
  2: 'bg-sky-400',
  3: 'bg-[#1D74A8]',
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

      {/* Quick English Study Shortcuts */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onJumpToEnglishJournals}
          className="flex items-center justify-between rounded-2xl border border-teal-200/80 bg-white px-3.5 py-2.5 text-left shadow-2xs transition active:scale-[0.98]"
        >
          <div>
            <div className="text-xs font-bold text-teal-800">外刊精读 (25)</div>
            <div className="text-[10px] text-slate-500">100 长难句 · 点词查词</div>
          </div>
          <BookOpen className="h-4 w-4 shrink-0 text-teal-600" />
        </button>
        <button
          type="button"
          onClick={onJumpToEnglishVocab}
          className="flex items-center justify-between rounded-2xl border border-sky-200/80 bg-white px-3.5 py-2.5 text-left shadow-2xs transition active:scale-[0.98]"
        >
          <div>
            <div className="text-xs font-bold text-[#0F4C81]">红宝书 (6551)</div>
            <div className="text-[10px] text-slate-500">59 单元 · 闪卡速刷</div>
          </div>
          <Sparkles className="h-4 w-4 shrink-0 text-[#0F4C81]" />
        </button>
      </div>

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
              {isRunning ? ' · 锁屏/切页后台不丢时' : ''}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleTimer}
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

      {/* 12-Week Study Streak & Consistency Heatmap */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Flame className="h-4 w-4 text-amber-500" />
            <h2 className="text-sm font-bold text-slate-800">连续坚持与专注热力图</h2>
          </div>
          <span className="text-[11px] font-semibold text-[#0F4C81]">
            近 12 周
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-amber-50/80 px-2 py-2">
            <div className="text-base font-extrabold text-amber-700 tabular-nums">
              {streakStats.currentStreak} 天
            </div>
            <div className="text-[10px] text-amber-700/80">当前连续打卡</div>
          </div>
          <div className="rounded-2xl bg-sky-50/80 px-2 py-2">
            <div className="text-base font-extrabold text-[#0F4C81] tabular-nums">
              {streakStats.longestStreak} 天
            </div>
            <div className="text-[10px] text-slate-500">最长连续记录</div>
          </div>
          <div className="rounded-2xl bg-emerald-50/80 px-2 py-2">
            <div className="text-base font-extrabold text-emerald-700 tabular-nums">
              {formatMinutes(streakStats.totalMinutes)}
            </div>
            <div className="text-[10px] text-slate-500">
              累计（{streakStats.activeDays} 天）
            </div>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto pb-0.5">
          <div className="grid grid-cols-12 gap-1.5">
            {heatmapCols.map((col, wIdx) => (
              <div key={wIdx} className="grid grid-rows-7 gap-1.5">
                {col.map((cell) => (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => setSelectedHeatmapCell(cell)}
                    title={`${cell.dateKey}: ${cell.minutes} 分钟`}
                    className={`aspect-square w-full rounded-[4px] transition ${
                      HEATMAP_COLORS[cell.level]
                    } ${
                      selectedHeatmapCell?.dateKey === cell.dateKey
                        ? 'ring-2 ring-[#0F4C81] ring-offset-1'
                        : ''
                    }`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
          <span>
            {selectedHeatmapCell
              ? `${selectedHeatmapCell.dateKey}：已专注 ${formatMinutes(selectedHeatmapCell.minutes)}`
              : '点击任意小方格查看当天专注时长'}
          </span>
          <div className="flex items-center gap-1">
            <span>少</span>
            {([0, 1, 2, 3, 4] as const).map((lv) => (
              <span
                key={lv}
                className={`inline-block h-2.5 w-2.5 rounded-[2px] ${HEATMAP_COLORS[lv]}`}
              />
            ))}
            <span>多</span>
          </div>
        </div>
      </section>

      {/* Daily Tasks Section */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-800">今日学习清单</h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowTemplates((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600"
            >
              <LayoutTemplate className="h-3.5 w-3.5" />
              模板
            </button>
            <button
              type="button"
              onClick={() => setShowAddTask((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81]/10 px-3 py-1 text-xs font-semibold text-[#0F4C81] active:bg-[#0F4C81]/20"
            >
              <Plus className="h-3.5 w-3.5" />
              新建任务
            </button>
          </div>
        </div>

        {yesterdayCarryoverTasks.length > 0 && (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-2xl border border-sky-200 bg-sky-50/75 px-3 py-2 text-xs">
            <span className="text-slate-700">
              昨日还有 <strong className="text-[#0F4C81]">{yesterdayCarryoverTasks.length}</strong> 项未完成任务
            </span>
            <button
              type="button"
              onClick={() => void handleCarryoverFromYesterday()}
              className="shrink-0 rounded-full bg-[#0F4C81] px-2.5 py-1 text-[11px] font-semibold text-white"
            >
              顺延到今天
            </button>
          </div>
        )}

        {showTemplates && (
          <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5">
            {TASK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => void handleApplyTemplate(tpl.id)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-left transition active:bg-sky-50"
              >
                <div className="text-xs font-bold text-[#0F4C81]">{tpl.label}</div>
                <div className="mt-0.5 text-[10px] text-slate-500">
                  一键追加 {tpl.items.length} 项今日任务
                </div>
              </button>
            ))}
          </div>
        )}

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
                  {!task.completed && (
                    <button
                      type="button"
                      onClick={() => void handlePostponeToTomorrow(task.id)}
                      className="shrink-0 rounded-lg p-1 text-slate-300 hover:text-[#0F4C81]"
                      title="顺延到明天"
                      aria-label="顺延到明天"
                    >
                      <CalendarPlus className="h-4 w-4" />
                    </button>
                  )}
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
