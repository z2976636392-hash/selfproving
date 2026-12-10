import { useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowDownToLine, Loader2, X } from 'lucide-react';
import { db, ensureDatabaseReady } from './db/database';
import { createDefaultOtaConfig, createDefaultSettings } from './db/seedData';
import { BottomNav, type TabKey } from './components/BottomNav';
import { DashboardPage } from './pages/DashboardPage';
import { SubjectsPage } from './pages/SubjectsPage';
import { ReviewPage } from './pages/ReviewPage';
import { AiWorkspacePage, type AiWorkspaceMode } from './pages/AiWorkspacePage';
import { SettingsPage } from './pages/SettingsPage';
import type { AiDraftPayload, ExplainDraftPayload } from './types/models';
import { dispatchBackAction } from './utils/backHandler';
import { initNativeStatusBar, isNativePlatform } from './utils/nativeBridge';
import { syncStatusBarTheme } from './utils/statusBar';
import { resolveThemeIsDark } from './utils/theme';
import {
  checkOtaUpdate,
  downloadAndApplyOtaUpdate,
  notifyOtaAppReady,
  type OtaCheckResult,
} from './utils/otaUpdater';
import { isDueForReview } from './utils/srs';

export default function App() {
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('dashboard');
  const [aiMode, setAiMode] = useState<AiWorkspaceMode>('explain');
  const [pendingAiDraft, setPendingAiDraft] = useState<AiDraftPayload | null>(null);
  const [pendingExplainDraft, setPendingExplainDraft] = useState<ExplainDraftPayload | null>(null);
  const [pendingSubjectRoute, setPendingSubjectRoute] = useState<{
    subjectId?: string;
    englishTab?: 'vocab' | 'journals' | 'chapters';
  } | null>(null);
  const [focusAiSettings, setFocusAiSettings] = useState(false);
  const [availableOta, setAvailableOta] = useState<OtaCheckResult | null>(null);
  const [applyingOta, setApplyingOta] = useState(false);
  const [otaBannerErr, setOtaBannerErr] = useState<string | null>(null);
  const [exitToastVisible, setExitToastVisible] = useState(false);
  const autoCheckedOtaRef = useRef(false);
  const activeTabRef = useRef<TabKey>(activeTab);
  const lastBackPressRef = useRef(0);
  const exitToastTimerRef = useRef<number | null>(null);
  activeTabRef.current = activeTab;

  useEffect(() => {
    void notifyOtaAppReady();
    void initNativeStatusBar();
    ensureDatabaseReady()
      .then(() => setReady(true))
      .catch((err) => {
        setInitError((err as Error)?.message || '本地数据库初始化失败');
      });
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('App')) {
      return;
    }
    let cancelled = false;
    let listenerHandle: { remove: () => Promise<void> } | null = null;
    void CapacitorApp.addListener('backButton', () => {
      if (dispatchBackAction()) return;
      if (activeTabRef.current !== 'dashboard') {
        setActiveTab('dashboard');
        return;
      }
      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        void CapacitorApp.exitApp();
      } else {
        lastBackPressRef.current = now;
        setExitToastVisible(true);
        if (exitToastTimerRef.current) {
          window.clearTimeout(exitToastTimerRef.current);
        }
        exitToastTimerRef.current = window.setTimeout(() => {
          setExitToastVisible(false);
        }, 2000);
      }
    }).then((handle) => {
      if (cancelled) {
        void handle.remove();
      } else {
        listenerHandle = handle;
      }
    });
    return () => {
      cancelled = true;
      if (listenerHandle) void listenerHandle.remove();
      if (exitToastTimerRef.current) {
        window.clearTimeout(exitToastTimerRef.current);
      }
    };
  }, []);

  const settings = useLiveQuery(() => db.settings.get('main'), []) ?? createDefaultSettings();

  useEffect(() => {
    const mode = settings.themeMode ?? 'light';
    const mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;

    const applyTheme = () => {
      const systemPrefersDark = mediaQuery ? mediaQuery.matches : false;
      const isDark = resolveThemeIsDark(mode, systemPrefersDark);
      if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
      }
      void syncStatusBarTheme(isDark ? 'dark' : 'light');
    };

    applyTheme();

    if (!mediaQuery || mode !== 'system') return;
    const handleChange = () => applyTheme();
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }
    mediaQuery.addListener(handleChange);
    return () => mediaQuery.removeListener(handleChange);
  }, [settings.themeMode]);
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];
  const chapters = useLiveQuery(() => db.chapters.toArray(), []) ?? [];
  const tasks = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const focusSessions = useLiveQuery(() => db.focusSessions.toArray(), []) ?? [];
  const mistakes = useLiveQuery(() => db.mistakes.toArray(), []) ?? [];
  const flashcards = useLiveQuery(() => db.flashcards.toArray(), []) ?? [];
  const chatSessions = useLiveQuery(() => db.chatSessions.toArray(), []) ?? [];
  const chatMessages = useLiveQuery(() => db.chatMessages.toArray(), []) ?? [];
  const vocabProgress = useLiveQuery(() => db.vocabProgress.toArray(), []) ?? [];
  const mathFormulaProgress =
    useLiveQuery(() => db.mathFormulaProgress.toArray(), []) ?? [];
  const mathExamRecords =
    useLiveQuery(() => db.mathExamRecords.toArray(), []) ?? [];
  const mathMethods = useLiveQuery(() => db.mathMethods.toArray(), []) ?? [];
  const mechCardProgress =
    useLiveQuery(() => db.mechCardProgress.toArray(), []) ?? [];
  const englishJournalProgress =
    useLiveQuery(() => db.englishJournalProgress.toArray(), []) ?? [];

  const dueReviewCount = useMemo(() => {
    const now = Date.now();
    const dueM = mistakes.filter((m) => isDueForReview(m.nextReviewAt, now)).length;
    const dueF = flashcards.filter((f) => isDueForReview(f.nextReviewAt, now)).length;
    return dueM + dueF;
  }, [mistakes, flashcards]);

  // Silent OTA check once on native Android startup
  useEffect(() => {
    if (!ready || autoCheckedOtaRef.current || !isNativePlatform()) return;
    const otaCfg = { ...createDefaultOtaConfig(), ...settings.otaConfig };
    if (!otaCfg.autoCheck || !otaCfg.manifestUrl.trim()) return;
    autoCheckedOtaRef.current = true;
    void checkOtaUpdate(otaCfg)
      .then((res) => {
        if (res.hasUpdate) {
          setAvailableOta(res);
        }
      })
      .catch(() => {
        // Silent failure when offline
      });
  }, [ready, settings.otaConfig]);

  const handleApplyBannerOta = async () => {
    if (!availableOta || applyingOta) return;
    setApplyingOta(true);
    setOtaBannerErr(null);
    try {
      const otaCfg = { ...createDefaultOtaConfig(), ...settings.otaConfig };
      await downloadAndApplyOtaUpdate(availableOta, otaCfg);
    } catch (err) {
      setOtaBannerErr((err as Error)?.message || '下载更新失败');
      setApplyingOta(false);
    }
  };

  const handleAskAi = (draft: AiDraftPayload) => {
    setPendingAiDraft(draft);
    setAiMode('tutor');
    setActiveTab('ai');
  };

  const handleJumpToExplain = (draft: ExplainDraftPayload) => {
    setPendingExplainDraft(draft);
    setAiMode('explain');
    setActiveTab('ai');
  };

  if (initError) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#F6F6F3] p-6">
        <div className="apple-card max-w-sm rounded-2xl p-6 text-center">
          <div className="text-base font-bold text-rose-700">本地存储启动异常</div>
          <p className="mt-2 text-xs text-zinc-600">{initError}</p>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#F6F6F3] text-[#0F4C81]">
        <div className="h-9 w-9 animate-spin rounded-full border-3 border-[#0F4C81]/20 border-t-[#0F4C81]" />
        <p className="mt-3 text-xs font-medium text-zinc-500">正在加载 selfproving 本地数据...</p>
      </div>
    );
  }

  const isChatTab = activeTab === 'ai';

  return (
    <div className={isChatTab ? 'h-[100dvh] overflow-hidden bg-zinc-200/60' : 'min-h-[100dvh] bg-zinc-200/60'}>
      <div
        className={`mx-auto w-full max-w-md bg-[#F6F6F3] shadow-xl safe-top ${
          isChatTab ? 'flex h-full flex-col overflow-hidden' : 'min-h-[100dvh]'
        }`}
      >
        <main
          className={
            isChatTab
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-2 pb-[calc(5.15rem+env(safe-area-inset-bottom,0px))]'
              : 'px-4 pt-3'
          }
        >
          {availableOta && (
            <div className="animate-sheet-up apple-card mb-3 rounded-2xl px-3.5 py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 font-bold text-zinc-900">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#0F4C81]" />
                    <span>发现云端新版本 v{availableOta.remoteVersion}</span>
                  </div>
                  {availableOta.manifest.notes && (
                    <div className="mt-0.5 truncate text-[11px] text-zinc-500">
                      {availableOta.manifest.notes}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={applyingOta}
                    onClick={() => void handleApplyBannerOta()}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#0F4C81] px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-60"
                  >
                    {applyingOta ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ArrowDownToLine className="h-3 w-3" />
                    )}
                    {applyingOta ? '更新中...' : '立即热更'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAvailableOta(null)}
                    className="p-1 text-zinc-400 hover:text-zinc-600"
                    aria-label="稍后更新"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {otaBannerErr && (
                <div className="mt-1.5 text-[11px] text-rose-600">{otaBannerErr}</div>
              )}
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardPage
              settings={settings}
              subjects={subjects}
              tasks={tasks}
              focusSessions={focusSessions}
              dueReviewCount={dueReviewCount}
              onJumpToReview={() => setActiveTab('review')}
              onJumpToEnglishJournals={() => {
                setPendingSubjectRoute({ subjectId: 'english2', englishTab: 'journals' });
                setActiveTab('subjects');
              }}
              onJumpToEnglishVocab={() => {
                setPendingSubjectRoute({ subjectId: 'english2', englishTab: 'vocab' });
                setActiveTab('subjects');
              }}
              onJumpToAiPlanner={() =>
                handleAskAi({
                  personaId: 'planner',
                  prompt:
                    '请结合我目前的本地备考进度、距离初试的天数和待复习错题，帮我制定今天以及本周的数学二、英语二和机械设计基础复习安排。',
                })
              }
            />
          )}

          {activeTab === 'subjects' && (
            <SubjectsPage
              subjects={subjects}
              chapters={chapters}
              vocabProgress={vocabProgress}
              mathFormulaProgress={mathFormulaProgress}
              mathExamRecords={mathExamRecords}
              mathMethods={mathMethods}
              mechCardProgress={mechCardProgress}
              englishJournalProgress={englishJournalProgress}
              pendingRoute={pendingSubjectRoute}
              onConsumeRoute={() => setPendingSubjectRoute(null)}
              onAskAi={handleAskAi}
            />
          )}

          {activeTab === 'review' && (
            <ReviewPage
              subjects={subjects}
              mistakes={mistakes}
              flashcards={flashcards}
              onAskAi={handleAskAi}
              onJumpToExplain={handleJumpToExplain}
            />
          )}

          {activeTab === 'ai' && (
            <AiWorkspacePage
              mode={aiMode}
              onChangeMode={setAiMode}
              settings={settings}
              subjects={subjects}
              chapters={chapters}
              mistakes={mistakes}
              focusSessions={focusSessions}
              chatSessions={chatSessions}
              chatMessages={chatMessages}
              pendingExplainDraft={pendingExplainDraft}
              onConsumeExplainDraft={() => setPendingExplainDraft(null)}
              pendingTutorDraft={pendingAiDraft}
              onConsumeTutorDraft={() => setPendingAiDraft(null)}
              onOpenAiSettings={() => {
                setFocusAiSettings(true);
                setActiveTab('settings');
              }}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsPage
              settings={settings}
              subjects={subjects}
              chapters={chapters}
              focusSessions={focusSessions}
              mistakes={mistakes}
              flashcards={flashcards}
              chatMessages={chatMessages}
              focusAiSection={focusAiSettings}
              onClearFocusAiSection={() => setFocusAiSettings(false)}
            />
          )}
        </main>

        {exitToastVisible && (
          <div className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-zinc-900/90 px-4 py-1.5 text-xs font-medium text-white shadow-lg">
            再按一次退出应用
          </div>
        )}

        <BottomNav
          activeTab={activeTab}
          dueReviewCount={dueReviewCount}
          onSelect={setActiveTab}
        />
      </div>
    </div>
  );
}
