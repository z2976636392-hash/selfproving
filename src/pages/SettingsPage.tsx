import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bot,
  CheckCircle2,
  ChevronRight,
  CloudDownload,
  Database,
  Moon,
  Sun,
  Target,
} from 'lucide-react';
import { db } from '../db/database';
import { AiConfigPanel } from '../components/settings/AiConfigPanel';
import { BackupStoragePanel } from '../components/settings/BackupStoragePanel';
import { GoalSubjectsPanel } from '../components/settings/GoalSubjectsPanel';
import { OtaUpdatePanel } from '../components/settings/OtaUpdatePanel';
import type {
  AppSettings,
  Chapter,
  ChatMessage,
  Flashcard,
  FocusSession,
  MistakeItem,
  Subject,
} from '../types/models';
import { getAiEndpointState } from '../utils/aiEndpoints';
import { useBackHandler } from '../utils/backHandler';
import { hapticSelection } from '../utils/haptics';
import { getRunningVersion } from '../utils/otaUpdater';
import { THEME_MODE_OPTIONS } from '../utils/theme';
import {
  computeDailyStudySeries,
  formatBytes,
  formatMinutes,
  getDaysUntilExam,
} from '../utils/stats';
import { computeStorageFootprint } from '../utils/storageCleaner';

interface SettingsPageProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  focusSessions: FocusSession[];
  mistakes: MistakeItem[];
  flashcards: Flashcard[];
  chatMessages: ChatMessage[];
  focusAiSection?: boolean;
  onClearFocusAiSection?: () => void;
}

type SettingsSectionId = 'ai' | 'goal' | 'ota' | 'data';

const SECTION_META: Record<SettingsSectionId, { title: string; subtitle: string }> = {
  ai: {
    title: 'AI 助教接口',
    subtitle: '多端口 OpenAI 兼容 API 与模型管理',
  },
  goal: {
    title: '考研目标与科目',
    subtitle: '院校专业、初试倒计时与科目显隐',
  },
  ota: {
    title: '云端热更新',
    subtitle: '免重装 APK 升级网页端与镜像源',
  },
  data: {
    title: '数据备份与空间瘦身',
    subtitle: 'JSON 导入导出、图片压缩与重置',
  },
};

export function SettingsPage({
  settings,
  subjects,
  chapters,
  focusSessions,
  mistakes,
  flashcards,
  chatMessages,
  focusAiSection,
  onClearFocusAiSection,
}: SettingsPageProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [runningVersion, setRunningVersion] = useState('1.0.0');
  const [isOtaBundle, setIsOtaBundle] = useState(false);

  useEffect(() => {
    void getRunningVersion().then((info) => {
      setRunningVersion(info.version);
      setIsOtaBundle(info.isOtaBundle);
    });
  }, []);

  useEffect(() => {
    if (focusAiSection) {
      setActiveSection('ai');
      onClearFocusAiSection?.();
    }
  }, [focusAiSection, onClearFocusAiSection]);

  useBackHandler(activeSection !== null, () => {
    setActiveSection(null);
  });

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3200);
  };

  const endpointState = useMemo(
    () => getAiEndpointState(settings.aiConfig),
    [settings.aiConfig],
  );

  const storageFootprint = useMemo(
    () =>
      computeStorageFootprint({
        mistakes,
        chatMessages,
      }),
    [mistakes, chatMessages],
  );

  const dailySeries = useMemo(
    () => computeDailyStudySeries(focusSessions, 7),
    [focusSessions],
  );
  const maxDayMinutes = Math.max(60, ...dailySeries.map((d) => d.minutes));
  const totalFocusMinutes = focusSessions.reduce((s, x) => s + x.durationMinutes, 0);

  const subjectFocusTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of focusSessions) {
      map.set(s.subjectId, (map.get(s.subjectId) ?? 0) + s.durationMinutes);
    }
    return subjects
      .filter((sub) => sub.enabled)
      .sort((a, b) => a.order - b.order)
      .map((sub) => ({
        subject: sub,
        minutes: map.get(sub.id) ?? 0,
      }));
  }, [focusSessions, subjects]);

  const enabledSubjectsCount = subjects.filter((s) => s.enabled).length;
  const daysLeft = getDaysUntilExam(settings.examDate);
  const currentThemeMode = settings.themeMode ?? 'light';

  const handleThemeModeChange = async (mode: 'light' | 'dark' | 'system') => {
    if (mode === currentThemeMode) return;
    void hapticSelection();
    await db.settings.put({
      ...settings,
      themeMode: mode,
    });
  };

  // ===== SUB-PAGE DETAIL VIEW =====
  if (activeSection) {
    const meta = SECTION_META[activeSection];
    return (
      <div key={activeSection} className="animate-page-push space-y-3.5 pb-28">
        <header className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => setActiveSection(null)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 shadow-2xs active:scale-95"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold tracking-tight text-zinc-900">
              {meta.title}
            </h1>
            <p className="truncate text-[11px] text-zinc-400">{meta.subtitle}</p>
          </div>
        </header>

        {feedback && (
          <div className="flex items-center gap-2 rounded-2xl bg-zinc-900 px-3.5 py-2.5 text-xs font-medium text-white shadow-2xs">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{feedback}</span>
          </div>
        )}

        {activeSection === 'ai' && <AiConfigPanel settings={settings} />}
        {activeSection === 'goal' && (
          <GoalSubjectsPanel
            settings={settings}
            subjects={subjects}
            onNotify={notify}
          />
        )}
        {activeSection === 'ota' && (
          <OtaUpdatePanel
            settings={settings}
            runningVersion={runningVersion}
            isOtaBundle={isOtaBundle}
          />
        )}
        {activeSection === 'data' && (
          <BackupStoragePanel
            chapters={chapters}
            mistakes={mistakes}
            flashcards={flashcards}
            storageFootprint={storageFootprint}
            onNotify={notify}
          />
        )}
      </div>
    );
  }

  // ===== MAIN MINIMALIST SETTINGS HOME =====
  const activeEndpoint = endpointState.activeEndpoint;
  const aiSummaryLabel = activeEndpoint?.baseUrl
    ? activeEndpoint.name || '已配置接口'
    : '未配置，点击填写';
  const aiTrailingLabel = activeEndpoint?.model || '待设置';

  return (
    <div className="space-y-4 pb-28">
      {/* Minimalist Profile Masthead */}
      <header className="flex items-start justify-between gap-2 pt-1">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-zinc-900">我的</h1>
          <p className="mt-0.5 truncate text-[11px] text-zinc-400 tabular-nums">
            {settings.targetSchool} · {settings.targetMajor} · 距初试 {daysLeft} 天
          </p>
        </div>
        <button
          type="button"
          onClick={() => setActiveSection('ota')}
          className="shrink-0 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-600 shadow-2xs tabular-nums active:scale-95"
        >
          v{runningVersion}
          {isOtaBundle ? ' · OTA' : ''}
        </button>
      </header>

      {feedback && (
        <div className="flex items-center gap-2 rounded-2xl bg-zinc-900 px-3.5 py-2.5 text-xs font-medium text-white shadow-2xs">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Minimalist Theme Mode Segmented Control */}
      <section className="apple-card flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#0F4C81]/10 text-[#0F4C81]">
            {currentThemeMode === 'dark' ? (
              <Moon className="h-3.5 w-3.5" />
            ) : (
              <Sun className="h-3.5 w-3.5" />
            )}
          </div>
          <div>
            <div className="text-xs font-semibold text-zinc-900">外观主题</div>
            <div className="text-[10px] text-zinc-400">暖石浅色 / 暖炭深色</div>
          </div>
        </div>
        <div className="inline-flex rounded-xl bg-[#F6F6F3] p-0.5">
          {THEME_MODE_OPTIONS.map((opt) => {
            const active = currentThemeMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => void handleThemeModeChange(opt.value)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 ${
                  active
                    ? 'bg-white text-zinc-900 shadow-2xs'
                    : 'text-zinc-500 hover:text-zinc-700'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Compact 7-Day Focus Card */}
      <section className="apple-card rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <BarChart3 className="h-3.5 w-3.5 text-zinc-400" />
            <h2 className="text-xs font-semibold tracking-wide text-zinc-500">
              近 7 天专注投入
            </h2>
          </div>
          <span className="text-xs font-bold text-[#0F4C81] tabular-nums">
            累计 {formatMinutes(totalFocusMinutes)}
          </span>
        </div>

        <div className="mt-3 grid h-24 grid-cols-7 items-end gap-2 px-1">
          {dailySeries.map((day) => {
            const pct = Math.round((day.minutes / maxDayMinutes) * 100);
            return (
              <div
                key={day.dateKey}
                className="flex h-full flex-col items-center justify-end gap-1"
              >
                <span className="text-[10px] text-zinc-400 tabular-nums">
                  {day.minutes > 0 ? `${day.minutes}m` : ''}
                </span>
                <div className="flex w-full flex-1 items-end">
                  <div
                    className={`w-full rounded-t-md transition-all ${
                      day.minutes > 0 ? 'bg-[#0F4C81]/85' : 'bg-zinc-100'
                    }`}
                    style={{ height: `${Math.max(day.minutes > 0 ? 14 : 6, pct)}%` }}
                  />
                </div>
                <span className="text-[10px] text-zinc-400">{day.label}</span>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-black/[0.05] pt-2.5">
          {subjectFocusTotals.map(({ subject, minutes }) => (
            <div
              key={subject.id}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#F6F6F3] px-2.5 py-1 text-[11px] text-zinc-600 tabular-nums"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: subject.color }}
              />
              <span className="font-medium text-zinc-800">{subject.shortName}</span>
              <span className="text-zinc-400">{formatMinutes(minutes)}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Group 1: Study & AI Configuration */}
      <div className="space-y-1.5">
        <div className="apple-section-label">学习与助教配置</div>
        <div className="apple-card overflow-hidden rounded-2xl divide-y divide-black/[0.05]">
          <button
            type="button"
            onClick={() => setActiveSection('ai')}
            className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition active:bg-zinc-50"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0F4C81]/10 text-[#0F4C81]">
              <Bot className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-zinc-900">
                AI 助教接口
              </div>
              <div className="truncate text-[11px] text-zinc-400">
                {aiSummaryLabel}
              </div>
            </div>
            <span className="max-w-[110px] shrink-0 truncate text-[11px] font-medium text-zinc-400">
              {aiTrailingLabel}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-zinc-300" />
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('goal')}
            className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition active:bg-zinc-50"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700">
              <Target className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-zinc-900">
                考研目标与科目
              </div>
              <div className="truncate text-[11px] text-zinc-400 tabular-nums">
                每日 {settings.dailyGoalMinutes} 分钟 · {enabledSubjectsCount} 门已启用
              </div>
            </div>
            <span className="shrink-0 text-[11px] font-medium text-zinc-400 tabular-nums">
              {settings.examDate}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-zinc-300" />
          </button>
        </div>
      </div>

      {/* Group 2: App Updates & Local Data */}
      <div className="space-y-1.5">
        <div className="apple-section-label">应用更新与数据</div>
        <div className="apple-card overflow-hidden rounded-2xl divide-y divide-black/[0.05]">
          <button
            type="button"
            onClick={() => setActiveSection('ota')}
            className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition active:bg-zinc-50"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0F4C81]/10 text-[#0F4C81]">
              <CloudDownload className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-zinc-900">
                云端热更新
              </div>
              <div className="truncate text-[11px] text-zinc-400">
                免重装 APK 同步最新网页端
              </div>
            </div>
            <span className="shrink-0 text-[11px] font-medium text-zinc-400 tabular-nums">
              v{runningVersion}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-zinc-300" />
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('data')}
            className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition active:bg-zinc-50"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700">
              <Database className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-zinc-900">
                数据备份与空间瘦身
              </div>
              <div className="truncate text-[11px] text-zinc-400 tabular-nums">
                {chapters.length} 章节 · {mistakes.length} 错题 · {flashcards.length} 卡片
              </div>
            </div>
            <span className="shrink-0 text-[11px] font-medium text-zinc-400 tabular-nums">
              {formatBytes(storageFootprint.totalBytes)}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-zinc-300" />
          </button>
        </div>
      </div>

      <p className="pt-1 text-center text-[10px] text-zinc-400">
        所有学习数据与 API Key 仅存于本机 IndexedDB · 离线可用
      </p>
    </div>
  );
}
