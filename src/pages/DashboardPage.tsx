import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AudioLines,
  BookOpen,
  CalendarPlus,
  CheckCircle2,
  Circle,
  Clock,
  Download,
  Flame,
  Image as ImageIcon,
  LayoutTemplate,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import { getTodayDateKey } from '../db/seedData';
import type {
  AppSettings,
  FocusSession,
  StudyTask,
  Subject,
} from '../types/models';
import { useBackHandler } from '../utils/backHandler';
import { hapticLight, hapticSelection, hapticSuccess } from '../utils/haptics';
import {
  computeElapsedSeconds,
  formatStopwatchClock,
  loadStopwatchState,
  saveStopwatchState,
  triggerPomodoroCompleteAlert,
} from '../utils/pomodoroStorage';
import { syncStatusBarTheme } from '../utils/statusBar';
import {
  getAmbientAudioState,
  setAmbientPreset,
  setAmbientVolume,
  stopAmbientAudio,
  type AmbientPreset,
} from '../utils/ambientAudio';
import {
  generateCheckinPosterDataUrl,
  type PosterTheme,
} from '../utils/posterGenerator';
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

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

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

  // Timestamp-based lock-screen-proof count-up stopwatch state (Tomato ToDo style)
  const initialStopwatch = useMemo(
    () => loadStopwatchState(enabledSubjects[0]?.id ?? 'math2'),
    [],
  );
  const [focusSubjectId, setFocusSubjectId] = useState<string>(
    initialStopwatch.focusSubjectId,
  );
  const [isRunning, setIsRunning] = useState<boolean>(initialStopwatch.isRunning);
  const [startedAt, setStartedAt] = useState<number | null>(initialStopwatch.startedAt);
  const [accumulatedSeconds, setAccumulatedSeconds] = useState<number>(
    initialStopwatch.accumulatedSeconds,
  );
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(() =>
    computeElapsedSeconds(initialStopwatch),
  );
  const [timerFeedback, setTimerFeedback] = useState<string | null>(null);
  const [zenMode, setZenMode] = useState(false);
  const [zenTheme, setZenTheme] = useState<'light' | 'dark'>('light');
  const [ambientPreset, setAmbientPresetState] = useState<AmbientPreset>('off');
  const [ambientVolume, setAmbientVolumeState] = useState<number>(() => getAmbientAudioState().volume);
  const [showAmbientBar, setShowAmbientBar] = useState(false);

  useBackHandler(zenMode, () => setZenMode(false));

  useEffect(() => {
    if (!zenMode) {
      stopAmbientAudio();
      setAmbientPresetState('off');
      setShowAmbientBar(false);
    }
    return () => {
      stopAmbientAudio();
    };
  }, [zenMode]);

  useEffect(() => {
    if (zenMode && zenTheme === 'dark') {
      void syncStatusBarTheme('dark');
    } else {
      void syncStatusBarTheme('light');
    }
    return () => {
      void syncStatusBarTheme('light');
    };
  }, [zenMode, zenTheme]);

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
  const [posterOpen, setPosterOpen] = useState(false);
  const [posterTheme, setPosterTheme] = useState<PosterTheme>(() =>
    settings.themeMode === 'dark' ? 'dark' : 'light',
  );
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null);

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
    saveStopwatchState({
      isRunning,
      focusSubjectId,
      startedAt,
      accumulatedSeconds,
    });
  }, [isRunning, focusSubjectId, startedAt, accumulatedSeconds]);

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
      setTimerFeedback(`${notePrefix}已记入 ${subjectName} 专注 ${safeMinutes} 分钟`);
      setTimeout(() => setTimerFeedback(null), 3500);
    },
    [focusSubjectId, subjectMap],
  );

  const syncRunningTimer = useCallback(() => {
    if (!isRunning || !startedAt) return;
    setElapsedSeconds(
      computeElapsedSeconds({
        isRunning: true,
        startedAt,
        accumulatedSeconds,
      }),
    );
  }, [isRunning, startedAt, accumulatedSeconds]);

  useEffect(() => {
    if (!isRunning || !startedAt) return;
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
  }, [isRunning, startedAt, syncRunningTimer]);

  const daysLeft = getDaysUntilExam(settings.examDate);
  const streakStats = useMemo(
    () => computeStudyStreak(focusSessions),
    [focusSessions],
  );
  const heatmapCols = useMemo(
    () => computeStudyHeatmap(focusSessions, 12),
    [focusSessions],
  );
  const weekTrend = useMemo(() => {
    const flat = heatmapCols.flat();
    const thisWeek = flat.slice(-7).reduce((sum, c) => sum + c.minutes, 0);
    const lastWeek = flat.slice(-14, -7).reduce((sum, c) => sum + c.minutes, 0);
    const diff = thisWeek - lastWeek;
    const pct = lastWeek > 0 ? Math.round((diff / lastWeek) * 100) : thisWeek > 0 ? 100 : 0;
    return { thisWeek, lastWeek, diff, pct };
  }, [heatmapCols]);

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

  const currentSubjectTodayMinutes = useMemo(
    () =>
      focusSessions
        .filter((s) => s.dateKey === todayKey && s.subjectId === focusSubjectId)
        .reduce((sum, s) => sum + s.durationMinutes, 0),
    [focusSessions, todayKey, focusSubjectId],
  );

  const formattedClock = formatStopwatchClock(elapsedSeconds);

  const handleToggleTimer = () => {
    void hapticLight();
    if (isRunning) {
      const currentElapsed = computeElapsedSeconds({
        isRunning: true,
        startedAt,
        accumulatedSeconds,
      });
      setIsRunning(false);
      setStartedAt(null);
      setAccumulatedSeconds(currentElapsed);
      setElapsedSeconds(currentElapsed);
    } else {
      setStartedAt(Date.now());
      setIsRunning(true);
    }
  };

  const handleResetTimer = () => {
    const totalSec = computeElapsedSeconds({
      isRunning,
      startedAt,
      accumulatedSeconds,
    });
    if (
      totalSec >= 60 &&
      !window.confirm(
        `确定放弃本次已累计的 ${Math.floor(totalSec / 60)} 分钟计时（不记入记录）吗？`,
      )
    ) {
      return;
    }
    setIsRunning(false);
    setStartedAt(null);
    setAccumulatedSeconds(0);
    setElapsedSeconds(0);
  };

  const handleStopAndRecord = async () => {
    const totalSec = computeElapsedSeconds({
      isRunning,
      startedAt,
      accumulatedSeconds,
    });
    if (totalSec <= 0) {
      setIsRunning(false);
      setStartedAt(null);
      setAccumulatedSeconds(0);
      setElapsedSeconds(0);
      return;
    }
    if (
      totalSec < 60 &&
      !window.confirm('当前专注不足 1 分钟，是否按 1 分钟记入学习记录？')
    ) {
      return;
    }
    const mins = Math.max(1, Math.round(totalSec / 60));
    setIsRunning(false);
    setStartedAt(null);
    setAccumulatedSeconds(0);
    setElapsedSeconds(0);
    void hapticSuccess();
    triggerPomodoroCompleteAlert();
    await recordFocusMinutes(mins, '专注结束！');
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
    if (!task.completed) {
      void hapticSuccess();
    } else {
      void hapticSelection();
    }
    await db.tasks.update(task.id, {
      completed: !task.completed,
      completedAt: !task.completed ? Date.now() : undefined,
    });
  };

  const handleDeleteTask = async (taskId: string) => {
    await db.tasks.delete(taskId);
  };

  useBackHandler(posterOpen, () => {
    setPosterOpen(false);
  });

  const nowDate = new Date();
  const editorialDateLabel = `${MONTHS[nowDate.getMonth()]} ${String(nowDate.getDate()).padStart(2, '0')} · ${WEEKDAYS[nowDate.getDay()]}`;
  const isZenDark = zenTheme === 'dark';
  const isAllTasksClear =
    todayTasks.length > 0 && completedTasksCount === todayTasks.length;

  const renderPoster = useCallback(
    (theme: PosterTheme) => {
      try {
        const url = generateCheckinPosterDataUrl({
          theme,
          dateLabel: editorialDateLabel,
          schoolLine: `${settings.targetSchool} · ${settings.targetMajor}`,
          examDate: settings.examDate,
          daysLeft,
          todayFocusMinutes,
          dailyGoalMinutes: settings.dailyGoalMinutes,
          completedTasks: completedTasksCount,
          totalTasks: todayTasks.length,
          currentStreak: streakStats.currentStreak,
          motto: settings.motto,
          heatmapCols,
        });
        setPosterDataUrl(url);
      } catch {
        setPosterDataUrl(null);
      }
    },
    [
      completedTasksCount,
      daysLeft,
      editorialDateLabel,
      heatmapCols,
      settings.dailyGoalMinutes,
      settings.examDate,
      settings.motto,
      settings.targetMajor,
      settings.targetSchool,
      streakStats.currentStreak,
      todayFocusMinutes,
      todayTasks.length,
    ],
  );

  useEffect(() => {
    if (posterOpen) {
      renderPoster(posterTheme);
    }
  }, [posterOpen, posterTheme, renderPoster]);

  return (
    <div className="space-y-4 pb-28">
      {/* Editorial Minimalist Masthead */}
      <section className="pt-2.5 pb-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[10.5px] font-semibold tracking-[0.14em] text-zinc-400">
              <span>{editorialDateLabel}</span>
              <span className="text-zinc-300">/</span>
              <span className="truncate font-medium tracking-normal">
                {settings.targetSchool} · {settings.targetMajor}
              </span>
              {isAllTasksClear && (
                <span className="inline-flex shrink-0 items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[9.5px] font-bold tracking-[0.14em] text-emerald-700">
                  ALL CLEAR
                </span>
              )}
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <h1 className="font-editorial-serif text-[46px] font-bold tracking-tight text-zinc-900 tabular-nums leading-none">
                {daysLeft}
              </h1>
              <div className="flex flex-col">
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#0F4C81]">
                  Days Left
                </span>
                <span className="text-xs font-medium text-zinc-500">
                  初试 {settings.examDate}
                </span>
              </div>
            </div>
            {settings.motto && (
              <p className="mt-2 truncate text-[11px] text-zinc-400">{settings.motto}</p>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <button
              type="button"
              onClick={onJumpToAiPlanner}
              className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-800 shadow-2xs active:scale-95"
            >
              <Sparkles className="h-3 w-3 text-[#0F4C81]" />
              AI 规划
            </button>
            <button
              type="button"
              onClick={() => {
                void hapticSelection();
                setPosterTheme(settings.themeMode === 'dark' ? 'dark' : 'light');
                setPosterOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-full border border-black/[0.06] bg-white/80 px-2.5 py-1 text-[10.5px] font-medium text-zinc-600 shadow-2xs active:scale-95"
            >
              <ImageIcon className="h-3 w-3 text-[#0F4C81]" />
              打卡海报
            </button>
          </div>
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
              className={`h-full rounded-full bg-[#0F4C81] transition-all duration-500 ${
                goalProgress >= 100 ? 'animate-milestone-glow' : ''
              }`}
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

      {/* Minimalist Count-up Focus Stopwatch (Tomato ToDo Style) */}
      <section className="apple-card rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-zinc-400" />
            <h2 className="text-xs font-semibold tracking-wide text-zinc-500">专注计时</h2>
            {isRunning && (
              <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="rounded-full bg-[#F6F6F3] px-2.5 py-0.5 text-[10px] font-medium text-zinc-500 tabular-nums">
              {currentSubjectTodayMinutes > 0
                ? `${subjectMap.get(focusSubjectId)?.shortName ?? ''}今日 ${formatMinutes(currentSubjectTodayMinutes)}`
                : '正向不限时'}
            </span>
            <button
              type="button"
              onClick={() => {
                void hapticLight();
                setZenMode(true);
              }}
              className="inline-flex items-center gap-1 rounded-full border border-black/[0.07] bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-zinc-600 shadow-2xs active:scale-95"
              aria-label="进入全屏禅模式"
            >
              <Maximize2 className="h-3 w-3 text-[#0F4C81]" />
              禅模式
            </button>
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
        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-zinc-100 pt-3">
          <div className="min-w-0">
            <div className="text-[34px] font-bold tracking-tight text-zinc-900 tabular-nums leading-none">
              {formattedClock}
            </div>
            <div className="mt-1.5 truncate text-[11px] text-zinc-400">
              {subjectMap.get(focusSubjectId)?.shortName ?? '学习'}
              {isRunning
                ? ' · 正向计时中（锁屏不中断）'
                : elapsedSeconds > 0
                  ? ' · 已暂停（可继续或停止记入）'
                  : ' · 准备就绪'}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleTimer}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-900 text-white shadow-sm active:scale-95"
              aria-label={isRunning ? '暂停专注' : elapsedSeconds > 0 ? '继续专注' : '开始专注'}
            >
              {isRunning ? <Pause className="h-4.5 w-4.5" /> : <Play className="h-4.5 w-4.5 pl-0.5" />}
            </button>
            {(isRunning || elapsedSeconds > 0) && (
              <>
                <button
                  type="button"
                  onClick={() => void handleStopAndRecord()}
                  className="inline-flex h-9 items-center gap-1 rounded-full bg-[#0F4C81] px-3 text-[11px] font-semibold text-white active:scale-95"
                  title="停止计时并记入学习记录"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                  停止记入
                </button>
                <button
                  type="button"
                  onClick={handleResetTimer}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-black/[0.07] bg-white text-zinc-400 hover:text-zinc-700 active:scale-95"
                  aria-label="放弃并清零"
                  title="放弃本次计时"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {timerFeedback && (
          <div className="mt-2.5 rounded-xl bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white">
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
                  className={`flex items-start gap-2.5 py-2.5 transition-opacity duration-300 ${
                    task.completed ? 'opacity-55' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleTask(task)}
                    className="mt-0.5 shrink-0 text-zinc-400 transition-transform active:scale-90"
                    aria-label={task.completed ? '取消完成' : '标记完成'}
                  >
                    {task.completed ? (
                      <CheckCircle2 className="animate-check-pop h-[18px] w-[18px] text-[#0F4C81]" />
                    ) : (
                      <Circle className="h-[18px] w-[18px] text-zinc-300 transition-colors hover:text-zinc-500" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-[13px] leading-snug transition-all duration-300 ${
                        task.completed
                          ? 'text-zinc-400 line-through decoration-zinc-400/70'
                          : 'text-zinc-800'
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
      <section className="apple-card relative rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Flame className="h-3.5 w-3.5 text-[#0F4C81]" />
            <h2 className="text-xs font-semibold tracking-wide text-zinc-500">专注热力图</h2>
          </div>
          <div className="flex items-center gap-2.5 text-[11px] text-zinc-500 tabular-nums">
            <span>
              连续 <strong className="text-zinc-900">{streakStats.currentStreak}</strong> 天
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                weekTrend.diff >= 0
                  ? 'bg-emerald-500/10 text-emerald-700'
                  : 'bg-zinc-100 text-zinc-500'
              }`}
            >
              本周 {formatMinutes(weekTrend.thisWeek)}
              {weekTrend.lastWeek > 0 &&
                ` (${weekTrend.diff >= 0 ? '+' : ''}${weekTrend.pct}%)`}
            </span>
          </div>
        </div>

        {selectedHeatmapCell && (
          <div className="mt-2.5 flex items-center justify-between rounded-xl bg-zinc-900 px-3 py-1.5 text-[11px] text-white shadow-sm">
            <span className="font-medium tabular-nums">
              {selectedHeatmapCell.dateKey} · 专注{' '}
              <strong>{formatMinutes(selectedHeatmapCell.minutes)}</strong>
            </span>
            <button
              type="button"
              onClick={() => setSelectedHeatmapCell(null)}
              className="text-[10px] text-zinc-400 hover:text-white"
            >
              收起
            </button>
          </div>
        )}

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

      {/* Full-Screen Zen Focus Mode */}
      {zenMode && (
        <div
          className={`fixed inset-0 z-50 mx-auto flex w-full max-w-md flex-col justify-between px-6 py-6 transition-colors duration-300 safe-top safe-bottom ${
            isZenDark
              ? 'bg-[#141413] text-[#F5F5F0]'
              : 'bg-[#F6F6F3] text-zinc-900'
          }`}
        >
          {/* Zen Top Bar */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  isRunning
                    ? 'animate-pulse bg-emerald-500'
                    : isZenDark
                      ? 'bg-zinc-600'
                      : 'bg-zinc-400'
                }`}
              />
              <span
                className={`text-xs font-medium tracking-wider ${
                  isZenDark ? 'text-zinc-400' : 'text-zinc-500'
                }`}
              >
                {isRunning ? '专注计时中' : elapsedSeconds > 0 ? '已暂停' : 'ZEN MODE'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void hapticSelection();
                  setZenTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium transition active:scale-95 ${
                  isZenDark
                    ? 'border border-white/10 bg-white/[0.06] text-zinc-300'
                    : 'border border-black/[0.07] bg-white text-zinc-700 shadow-2xs'
                }`}
                aria-label="切换禅模式底色"
              >
                {isZenDark ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-amber-300" />
                    暖石浅色
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 text-[#0F4C81]" />
                    暖炭深色
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  void hapticLight();
                  setZenMode(false);
                }}
                className={`flex h-8 w-8 items-center justify-center rounded-full transition active:scale-95 ${
                  isZenDark
                    ? 'border border-white/10 bg-white/[0.06] text-zinc-300'
                    : 'border border-black/[0.07] bg-white text-zinc-600 shadow-2xs'
                }`}
                aria-label="退出全屏禅模式"
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Zen Center Clock & Breathing Ring */}
          <div className="relative flex flex-col items-center justify-center py-8">
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute h-64 w-64 rounded-full border transition-all duration-1000 ${
                isRunning ? 'animate-pulse scale-105' : 'scale-100'
              } ${
                isZenDark
                  ? 'border-white/[0.08] shadow-[0_0_60px_rgba(255,255,255,0.04)]'
                  : 'border-[#0F4C81]/[0.12] shadow-[0_0_60px_rgba(15,76,129,0.06)]'
              }`}
            />
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute h-52 w-52 rounded-full border ${
                isZenDark ? 'border-white/[0.05]' : 'border-black/[0.04]'
              }`}
            />

            <span
              className={`mb-3 text-[11px] font-semibold tracking-[0.18em] uppercase ${
                isZenDark ? 'text-zinc-400' : 'text-zinc-500'
              }`}
            >
              {subjectMap.get(focusSubjectId)?.name ?? '专注学习'}
            </span>
            <div className="relative text-[56px] font-light tracking-tight tabular-nums leading-none">
              {formattedClock}
            </div>
            <span
              className={`mt-4 text-[11px] ${
                isZenDark ? 'text-zinc-500' : 'text-zinc-400'
              }`}
            >
              {isRunning
                ? '锁屏与切后台不中断计时'
                : elapsedSeconds > 0
                  ? '点击继续或完成并记录'
                  : '点击下方按钮开始专注'}
            </span>
          </div>

          {/* Zen Bottom Controls */}
          <div className="space-y-3 pb-4">
            {showAmbientBar && (
              <div
                className={`animate-sheet-up mx-auto flex max-w-xs flex-col gap-2.5 rounded-2xl px-3.5 py-2.5 backdrop-blur-md ${
                  isZenDark
                    ? 'border border-white/10 bg-white/[0.06] text-zinc-200'
                    : 'border border-black/[0.06] bg-white/85 text-zinc-700 shadow-sm'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  {(
                    [
                      { id: 'off', label: '静音' },
                      { id: 'rain', label: '细雨' },
                      { id: 'library', label: '图书馆' },
                      { id: 'warmth', label: '暖炉' },
                    ] as const
                  ).map((item) => {
                    const active = ambientPreset === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          void hapticSelection();
                          const next = setAmbientPreset(item.id);
                          setAmbientPresetState(next.preset);
                        }}
                        className={`flex-1 rounded-xl py-1.5 text-[11px] font-medium transition active:scale-95 ${
                          active
                            ? isZenDark
                              ? 'bg-[#F5F5F0] text-[#141413]'
                              : 'bg-zinc-900 text-white'
                            : isZenDark
                              ? 'text-zinc-400 hover:bg-white/[0.06]'
                              : 'text-zinc-600 hover:bg-zinc-100'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2.5 px-1">
                  <span
                    className={`text-[10px] font-medium ${
                      isZenDark ? 'text-zinc-400' : 'text-zinc-500'
                    }`}
                  >
                    音量
                  </span>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={ambientVolume}
                    aria-label="白噪音音量"
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setAmbientVolumeState(v);
                      setAmbientVolume(v);
                    }}
                    className="effort-slider h-1 flex-1 bg-zinc-300/60"
                  />
                  <span
                    className={`w-8 text-right text-[10px] tabular-nums ${
                      isZenDark ? 'text-zinc-400' : 'text-zinc-500'
                    }`}
                  >
                    {Math.round(ambientVolume * 100)}%
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  void hapticSelection();
                  setShowAmbientBar((prev) => !prev);
                }}
                aria-label="白噪音氛围声景"
                className={`inline-flex h-12 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition active:scale-95 ${
                  ambientPreset !== 'off'
                    ? 'bg-[#0F4C81]/15 text-[#0F4C81] border border-[#0F4C81]/25'
                    : isZenDark
                      ? 'border border-white/10 bg-white/[0.06] text-zinc-300'
                      : 'border border-black/[0.08] bg-white text-zinc-600'
                }`}
              >
                <AudioLines className={`h-4 w-4 ${ambientPreset !== 'off' ? 'animate-pulse' : ''}`} />
                <span>
                  {ambientPreset === 'rain'
                    ? '细雨'
                    : ambientPreset === 'library'
                      ? '图书馆'
                      : ambientPreset === 'warmth'
                        ? '暖炉'
                        : '声景'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleToggleTimer}
                className={`inline-flex h-12 items-center gap-2 rounded-full px-6 text-sm font-semibold transition active:scale-95 ${
                  isZenDark
                    ? 'bg-[#F5F5F0] text-[#141413]'
                    : 'bg-zinc-900 text-white shadow-sm'
                }`}
              >
                {isRunning ? (
                  <>
                    <Pause className="h-4 w-4" />
                    暂停
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    {elapsedSeconds > 0 ? '继续' : '开始专注'}
                  </>
                )}
              </button>

              {(isRunning || elapsedSeconds > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    void handleStopAndRecord().then(() => setZenMode(false));
                  }}
                  className="inline-flex h-12 items-center gap-1.5 rounded-full bg-[#0F4C81] px-5 text-sm font-semibold text-white shadow-sm transition active:scale-95"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  完成并记录
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  void hapticLight();
                  setZenMode(false);
                }}
                className={`inline-flex h-12 items-center justify-center rounded-full px-4 text-xs font-medium transition active:scale-95 ${
                  isZenDark
                    ? 'border border-white/10 bg-white/[0.06] text-zinc-300'
                    : 'border border-black/[0.08] bg-white text-zinc-600'
                }`}
              >
                退出
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Editorial Check-in Poster Modal */}
      {posterOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 py-6 backdrop-blur-sm animate-fade-in"
          onClick={() => setPosterOpen(false)}
        >
          <div
            className="apple-card w-full max-w-sm space-y-3 rounded-3xl p-4 shadow-2xl animate-sheet-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-zinc-900">备考打卡海报</div>
                <div className="text-[10.5px] text-zinc-400">
                  2x 高清杂志风 · 纯前端离线绘制
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPosterOpen(false)}
                className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-100"
                aria-label="关闭海报预览"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-center gap-1.5 rounded-xl bg-[#F6F6F3] p-1">
              {(
                [
                  { id: 'light', label: '暖石纸感' },
                  { id: 'dark', label: '暖炭黑' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    void hapticSelection();
                    setPosterTheme(opt.id);
                  }}
                  className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                    posterTheme === opt.id
                      ? 'bg-white text-zinc-900 shadow-2xs'
                      : 'text-zinc-500'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {posterDataUrl && (
              <div className="overflow-hidden rounded-2xl border border-black/[0.06]">
                <img
                  src={posterDataUrl}
                  alt="备考打卡海报预览"
                  className="mx-auto max-h-[54vh] w-auto object-contain"
                />
              </div>
            )}

            <div className="flex items-center gap-2">
              <a
                href={posterDataUrl ?? '#'}
                download={`selfproving-${todayKey}-${posterTheme}.png`}
                onClick={(e) => {
                  if (!posterDataUrl) e.preventDefault();
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#0F4C81] py-2.5 text-xs font-semibold text-white shadow-2xs active:scale-95"
              >
                <Download className="h-3.5 w-3.5" />
                保存高清 PNG 海报
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
