import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bot,
  Check,
  CheckCircle2,
  CloudDownload,
  Database,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  PlugZap,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wifi,
} from 'lucide-react';
import {
  db,
  exportDatabaseBackup,
  importDatabaseBackup,
  resetDatabaseToDefaults,
} from '../db/database';
import { createDefaultOtaConfig, getTodayDateKey } from '../db/seedData';
import type {
  AppSettings,
  Chapter,
  ChatMessage,
  Flashcard,
  FocusSession,
  MistakeItem,
  Subject,
} from '../types/models';
import { fetchAvailableModels, testAiConnection } from '../utils/aiClient';
import {
  deleteAiEndpoint,
  deriveEndpointName,
  getAiEndpointState,
  switchActiveAiEndpoint,
  upsertAiEndpoint,
} from '../utils/aiEndpoints';
import {
  compressImageToDataUrl,
  exportJsonBackupFile,
  isNativePlatform,
} from '../utils/nativeBridge';
import {
  compressOversizedStoredImages,
  computeStorageFootprint,
  pruneChatImages,
} from '../utils/storageCleaner';
import {
  checkOtaUpdate,
  downloadAndApplyOtaUpdate,
  getRunningVersion,
  resetToBuiltinVersion,
  type OtaCheckResult,
} from '../utils/otaUpdater';
import {
  computeDailyStudySeries,
  createId,
  formatBytes,
  formatMinutes,
} from '../utils/stats';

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

const COLOR_SWATCHES = ['#0F4C81', '#0D9488', '#D97706', '#DC2626', '#7C3AED', '#2563EB'];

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
  const aiSectionRef = useRef<HTMLElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Target settings state
  const [targetSchool, setTargetSchool] = useState(settings.targetSchool);
  const [targetMajor, setTargetMajor] = useState(settings.targetMajor);
  const [examDate, setExamDate] = useState(settings.examDate);
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(settings.dailyGoalMinutes);
  const [motto, setMotto] = useState(settings.motto);

  // Multi-endpoint AI settings state (blank by default as requested)
  const endpointState = useMemo(
    () => getAiEndpointState(settings.aiConfig),
    [settings.aiConfig],
  );
  const [editingEndpointId, setEditingEndpointId] = useState<string | null>(
    endpointState.activeEndpoint?.id ?? null,
  );
  const [isCreatingEndpoint, setIsCreatingEndpoint] = useState(false);
  const [endpointName, setEndpointName] = useState(
    endpointState.activeEndpoint?.name ?? '',
  );
  const [baseUrl, setBaseUrl] = useState(settings.aiConfig.baseUrl);
  const [apiKey, setApiKey] = useState(settings.aiConfig.apiKey);
  const [model, setModel] = useState(settings.aiConfig.model);
  const [includeProgressContext, setIncludeProgressContext] = useState(
    settings.aiConfig.includeProgressContext,
  );
  const [showKey, setShowKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>(
    settings.aiConfig.availableModels ?? [],
  );
  const [modelSearch, setModelSearch] = useState('');
  const [aiStatusMsg, setAiStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const lastAutoFetchKeyRef = useRef<string>('');

  // Custom subject form
  const [showAddSubject, setShowAddSubject] = useState(false);
  const [subName, setSubName] = useState('');
  const [subShort, setSubShort] = useState('');
  const [subScore, setSubScore] = useState(100);
  const [subColor, setSubColor] = useState(COLOR_SWATCHES[4]);

  // Backup & Storage Cleaner state
  const [includeImagesInExport, setIncludeImagesInExport] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [cleaningStorage, setCleaningStorage] = useState(false);
  const [storageFeedback, setStorageFeedback] = useState<string | null>(null);

  const storageFootprint = useMemo(
    () =>
      computeStorageFootprint({
        mistakes,
        chatMessages,
      }),
    [mistakes, chatMessages],
  );

  // OTA live-update state
  const mergedOta = { ...createDefaultOtaConfig(), ...settings.otaConfig };
  const [otaManifestUrl, setOtaManifestUrl] = useState(mergedOta.manifestUrl);
  const [otaAutoCheck, setOtaAutoCheck] = useState(mergedOta.autoCheck);
  const [otaUseMirror, setOtaUseMirror] = useState(mergedOta.useChinaMirror);
  const [otaMirrorPrefix, setOtaMirrorPrefix] = useState(mergedOta.mirrorPrefix);
  const [runningVersion, setRunningVersion] = useState('1.0.0');
  const [isOtaBundle, setIsOtaBundle] = useState(false);
  const [checkingOta, setCheckingOta] = useState(false);
  const [applyingOta, setApplyingOta] = useState(false);
  const [pendingOtaResult, setPendingOtaResult] = useState<OtaCheckResult | null>(null);
  const [otaMsg, setOtaMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    void getRunningVersion().then((info) => {
      setRunningVersion(info.version);
      setIsOtaBundle(info.isOtaBundle);
    });
  }, []);

  useEffect(() => {
    setTargetSchool(settings.targetSchool);
    setTargetMajor(settings.targetMajor);
    setExamDate(settings.examDate);
    setDailyGoalMinutes(settings.dailyGoalMinutes);
    setMotto(settings.motto);
    setIncludeProgressContext(settings.aiConfig.includeProgressContext);

    if (!isCreatingEndpoint) {
      const state = getAiEndpointState(settings.aiConfig);
      const target =
        state.endpoints.find((ep) => ep.id === editingEndpointId) ??
        state.activeEndpoint;
      if (target) {
        setEditingEndpointId(target.id);
        setEndpointName(target.name);
        setBaseUrl(target.baseUrl);
        setApiKey(target.apiKey);
        setModel(target.model);
        setAvailableModels(target.availableModels ?? []);
      } else {
        setEditingEndpointId(null);
        setEndpointName('');
        setBaseUrl(settings.aiConfig.baseUrl);
        setApiKey(settings.aiConfig.apiKey);
        setModel(settings.aiConfig.model);
        setAvailableModels(settings.aiConfig.availableModels ?? []);
      }
    }

    const nextOta = { ...createDefaultOtaConfig(), ...settings.otaConfig };
    setOtaManifestUrl(nextOta.manifestUrl);
    setOtaAutoCheck(nextOta.autoCheck);
    setOtaUseMirror(nextOta.useChinaMirror);
    setOtaMirrorPrefix(nextOta.mirrorPrefix);
  }, [settings, isCreatingEndpoint, editingEndpointId]);

  useEffect(() => {
    if (focusAiSection) {
      aiSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      onClearFocusAiSection?.();
    }
  }, [focusAiSection, onClearFocusAiSection]);

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3200);
  };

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

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    await db.settings.update('main', {
      targetSchool: targetSchool.trim() || '西安交通大学',
      targetMajor: targetMajor.trim() || '机械工程（专硕）',
      examDate: examDate || '2027-12-19',
      dailyGoalMinutes: Math.max(30, dailyGoalMinutes),
      motto: motto.trim(),
    });
    notify('考研目标与倒计时设置已保存');
  };

  const handleStartNewEndpoint = () => {
    setIsCreatingEndpoint(true);
    setEditingEndpointId(null);
    setEndpointName('');
    setBaseUrl('');
    setApiKey('');
    setModel('');
    setAvailableModels([]);
    setModelSearch('');
    setAiStatusMsg(null);
    lastAutoFetchKeyRef.current = '';
  };

  const handleCancelNewEndpoint = () => {
    setIsCreatingEndpoint(false);
    const active = endpointState.activeEndpoint;
    setEditingEndpointId(active?.id ?? null);
    setEndpointName(active?.name ?? '');
    setBaseUrl(active?.baseUrl ?? '');
    setApiKey(active?.apiKey ?? '');
    setModel(active?.model ?? '');
    setAvailableModels(active?.availableModels ?? []);
    setAiStatusMsg(null);
  };

  const handleSelectEndpoint = async (endpointId: string) => {
    setIsCreatingEndpoint(false);
    setEditingEndpointId(endpointId);
    const nextConfig = switchActiveAiEndpoint(settings.aiConfig, endpointId);
    const target = nextConfig.endpoints?.find((ep) => ep.id === endpointId);
    if (target) {
      setEndpointName(target.name);
      setBaseUrl(target.baseUrl);
      setApiKey(target.apiKey);
      setModel(target.model);
      setAvailableModels(target.availableModels ?? []);
      setModelSearch('');
    }
    await db.settings.update('main', { aiConfig: nextConfig });
    setAiStatusMsg({
      type: 'ok',
      text: `已切换到端口「${target?.name ?? ''}」`,
    });
  };

  const handleDeleteEndpoint = async (endpointId: string, name: string) => {
    if (!window.confirm(`确定删除 API 端口「${name}」吗？`)) return;
    const nextConfig = deleteAiEndpoint(settings.aiConfig, endpointId);
    await db.settings.update('main', { aiConfig: nextConfig });
    setIsCreatingEndpoint(false);
    setEditingEndpointId(nextConfig.activeEndpointId || null);
    setAiStatusMsg({ type: 'ok', text: `已删除端口「${name}」` });
  };

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = baseUrl.trim();
    const trimmedKey = apiKey.trim();
    const trimmedModel = model.trim();
    if (!trimmedUrl && !trimmedKey && !trimmedModel) {
      setAiStatusMsg({ type: 'err', text: '请至少填写接口地址（Base URL）或 API Key' });
      return;
    }

    const { nextConfig, savedId } = upsertAiEndpoint(
      settings.aiConfig,
      {
        id: isCreatingEndpoint ? undefined : (editingEndpointId ?? undefined),
        name: endpointName.trim() || deriveEndpointName(trimmedUrl, endpointState.endpoints.length + 1),
        baseUrl: trimmedUrl,
        apiKey: trimmedKey,
        model: trimmedModel,
        availableModels,
      },
      { activate: true, includeProgressContext },
    );

    await db.settings.update('main', { aiConfig: nextConfig });
    setIsCreatingEndpoint(false);
    setEditingEndpointId(savedId);
    const saved = nextConfig.endpoints?.find((ep) => ep.id === savedId);
    setAiStatusMsg({
      type: 'ok',
      text: `端口「${saved?.name ?? '接口'}」已保存并设为当前启用端口`,
    });
  };

  const handleFetchModels = async (silent = false) => {
    const trimmedUrl = baseUrl.trim();
    const trimmedKey = apiKey.trim();
    if (!trimmedUrl) {
      if (!silent) {
        setAiStatusMsg({ type: 'err', text: '请先填写接口地址（Base URL）再获取模型' });
      }
      return;
    }
    setFetchingModels(true);
    if (!silent) setAiStatusMsg(null);
    try {
      const models = await fetchAvailableModels(trimmedUrl, trimmedKey);
      const nextModel = model.trim() || models[0] || '';
      setAvailableModels(models);
      setModelSearch('');
      if (!model.trim() && models.length > 0) {
        setModel(models[0]);
      }
      const { nextConfig, savedId } = upsertAiEndpoint(
        settings.aiConfig,
        {
          id: isCreatingEndpoint ? undefined : (editingEndpointId ?? undefined),
          name: endpointName.trim() || deriveEndpointName(trimmedUrl, endpointState.endpoints.length + 1),
          baseUrl: trimmedUrl,
          apiKey: trimmedKey,
          model: nextModel,
          availableModels: models,
        },
        { activate: true, includeProgressContext },
      );
      await db.settings.update('main', { aiConfig: nextConfig });
      setIsCreatingEndpoint(false);
      setEditingEndpointId(savedId);
      setAiStatusMsg({
        type: 'ok',
        text: `已为当前端口自动获取并缓存 ${models.length} 个模型（讲解与助教页随时切换）`,
      });
    } catch (err) {
      if (!silent) {
        setAiStatusMsg({
          type: 'err',
          text: (err as Error)?.message || '获取模型列表失败',
        });
      }
    } finally {
      setFetchingModels(false);
    }
  };

  const handleAutoFetchOnBlur = () => {
    const trimmedUrl = baseUrl.trim();
    const trimmedKey = apiKey.trim();
    const pairKey = `${trimmedUrl}|${trimmedKey}`;
    if (
      /^https?:\/\/.+/.test(trimmedUrl) &&
      trimmedKey.length >= 8 &&
      availableModels.length === 0 &&
      lastAutoFetchKeyRef.current !== pairKey
    ) {
      lastAutoFetchKeyRef.current = pairKey;
      void handleFetchModels(true);
    }
  };

  const filteredModels = useMemo(() => {
    const kw = modelSearch.trim().toLowerCase();
    if (!kw) return availableModels;
    return availableModels.filter((m) => m.toLowerCase().includes(kw));
  }, [availableModels, modelSearch]);

  const handleTestAi = async () => {
    setTestingAi(true);
    setAiStatusMsg(null);
    const { nextConfig, savedId } = upsertAiEndpoint(
      settings.aiConfig,
      {
        id: isCreatingEndpoint ? undefined : (editingEndpointId ?? undefined),
        name: endpointName.trim() || deriveEndpointName(baseUrl, endpointState.endpoints.length + 1),
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        model: model.trim(),
        availableModels,
      },
      { activate: true, includeProgressContext },
    );
    try {
      await db.settings.update('main', { aiConfig: nextConfig });
      setIsCreatingEndpoint(false);
      setEditingEndpointId(savedId);
      const reply = await testAiConnection(nextConfig);
      setAiStatusMsg({ type: 'ok', text: `连接测试通过：${reply}` });
    } catch (err) {
      setAiStatusMsg({
        type: 'err',
        text: (err as Error)?.message || '连接测试失败',
      });
    } finally {
      setTestingAi(false);
    }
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
    notify('已新增自定义科目');
  };

  const handleDeleteSubject = async (sub: Subject) => {
    if (sub.isBuiltin) return;
    await db.transaction('rw', [db.subjects, db.chapters], async () => {
      await db.chapters.where('subjectId').equals(sub.id).delete();
      await db.subjects.delete(sub.id);
    });
    notify(`已删除科目「${sub.name}」`);
  };

  const handleExportBackup = async () => {
    try {
      const payload = await exportDatabaseBackup(db, {
        includeImages: includeImagesInExport,
      });
      const json = JSON.stringify(payload, null, 2);
      const filename = `selfproving-backup-${getTodayDateKey()}.json`;
      const res = await exportJsonBackupFile(filename, json);
      notify(
        res.method === 'share'
          ? '已调起系统分享导出备份文件'
          : `已下载备份文件：${filename}`,
      );
    } catch (err) {
      notify(`导出失败：${(err as Error)?.message || '未知错误'}`);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const { counts } = await importDatabaseBackup(parsed, db);
      notify(
        `恢复成功：${counts.subjects} 个科目、${counts.chapters} 章、${counts.mistakes} 道错题、${counts.flashcards} 张卡片`,
      );
    } catch (err) {
      notify(`导入失败：${(err as Error)?.message || 'JSON 格式错误'}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveOtaConfig = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const otaConfig = {
      manifestUrl: otaManifestUrl.trim(),
      autoCheck: otaAutoCheck,
      useChinaMirror: otaUseMirror,
      mirrorPrefix: otaMirrorPrefix.trim(),
    };
    await db.settings.update('main', { otaConfig });
    setOtaMsg({ type: 'ok', text: '云端更新配置已保存' });
    return otaConfig;
  };

  const handleCheckOta = async () => {
    setCheckingOta(true);
    setOtaMsg(null);
    setPendingOtaResult(null);
    try {
      const otaConfig = await handleSaveOtaConfig();
      const res = await checkOtaUpdate(otaConfig);
      if (res.hasUpdate) {
        setPendingOtaResult(res);
        setOtaMsg({
          type: 'ok',
          text: `发现新版本 v${res.remoteVersion}（当前 v${res.currentVersion}）${res.manifest.notes ? `：${res.manifest.notes}` : ''}`,
        });
      } else {
        setOtaMsg({
          type: 'ok',
          text: `当前已是最新版本（v${res.currentVersion}，云端 v${res.remoteVersion}）`,
        });
      }
    } catch (err) {
      setOtaMsg({
        type: 'err',
        text: (err as Error)?.message || '检查更新失败',
      });
    } finally {
      setCheckingOta(false);
    }
  };

  const handleApplyOta = async () => {
    if (!pendingOtaResult) return;
    setApplyingOta(true);
    setOtaMsg({ type: 'ok', text: `正在下载 v${pendingOtaResult.remoteVersion} 更新包...` });
    try {
      const otaConfig = {
        manifestUrl: otaManifestUrl.trim(),
        autoCheck: otaAutoCheck,
        useChinaMirror: otaUseMirror,
        mirrorPrefix: otaMirrorPrefix.trim(),
      };
      await downloadAndApplyOtaUpdate(pendingOtaResult, otaConfig);
    } catch (err) {
      setOtaMsg({
        type: 'err',
        text: (err as Error)?.message || '热更新下载失败',
      });
      setApplyingOta(false);
    }
  };

  const handleResetBuiltinOta = async () => {
    if (!window.confirm('确定回滚到安装包内置版本吗？（你的学习数据不会丢失）')) return;
    await resetToBuiltinVersion();
  };

  const handleResetDefaults = async () => {
    if (!window.confirm('确定清空当前全部本地学习数据并恢复西交大机械专硕初始模板吗？')) {
      return;
    }
    await resetDatabaseToDefaults(db);
    notify('已恢复为初始模板数据');
  };

  const handlePruneChatImages = async (olderThanDays: number) => {
    const label = olderThanDays === 0 ? '全部' : `${olderThanDays} 天前`;
    if (
      olderThanDays === 0 &&
      !window.confirm('确定清理全部 AI 对话附图吗？（文字记录、公式笔记与错题本图片都会完整保留）')
    ) {
      return;
    }
    setCleaningStorage(true);
    setStorageFeedback(null);
    try {
      const { updatedMessages, freedBytes } = await pruneChatImages(db, {
        olderThanDays,
      });
      setStorageFeedback(
        updatedMessages > 0
          ? `已清理 ${updatedMessages} 条${label}对话截图，释放 ${formatBytes(freedBytes)} 空间`
          : `暂无${label}对话截图需要清理`,
      );
    } finally {
      setCleaningStorage(false);
    }
  };

  const handleCompressOversizedImages = async () => {
    setCleaningStorage(true);
    setStorageFeedback(null);
    try {
      const { compressedCount, savedBytes } = await compressOversizedStoredImages(
        db,
        compressImageToDataUrl,
      );
      setStorageFeedback(
        compressedCount > 0
          ? `已无损瘦身 ${compressedCount} 张大图，共节省 ${formatBytes(savedBytes)} 空间`
          : '当前全部图片体积已很精简，无需额外压缩',
      );
    } finally {
      setCleaningStorage(false);
    }
  };

  return (
    <div className="space-y-4 pb-24">
      <header className="pt-1">
        <h1 className="text-lg font-bold text-slate-900">我的与数据管理</h1>
        <p className="text-xs text-slate-500">
          所有学习记录与 API Key 均仅保存在本机，支持 JSON 随时备份换机
        </p>
      </header>

      {feedback && (
        <div className="flex items-center gap-2 rounded-2xl bg-emerald-600 px-3.5 py-2.5 text-xs font-medium text-white shadow-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* 7-Day Study Statistics */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#0F4C81]" />
            <h2 className="text-sm font-bold text-slate-800">近 7 天专注投入</h2>
          </div>
          <span className="text-xs font-semibold text-[#0F4C81]">
            累计 {formatMinutes(totalFocusMinutes)}
          </span>
        </div>

        <div className="mt-4 grid h-28 grid-cols-7 items-end gap-2 px-1">
          {dailySeries.map((day) => {
            const pct = Math.round((day.minutes / maxDayMinutes) * 100);
            return (
              <div key={day.dateKey} className="flex h-full flex-col items-center justify-end gap-1">
                <span className="text-[10px] text-slate-400 tabular-nums">
                  {day.minutes > 0 ? `${day.minutes}m` : ''}
                </span>
                <div className="flex w-full flex-1 items-end">
                  <div
                    className="w-full rounded-t-lg bg-[#0F4C81]/85 transition-all"
                    style={{ height: `${Math.max(day.minutes > 0 ? 12 : 4, pct)}%` }}
                  />
                </div>
                <span className="text-[10px] text-slate-500">{day.label}</span>
              </div>
            );
          })}
        </div>

        <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
          {subjectFocusTotals.map(({ subject, minutes }) => {
            const ratio =
              totalFocusMinutes > 0
                ? Math.round((minutes / totalFocusMinutes) * 100)
                : 0;
            return (
              <div key={subject.id} className="flex items-center gap-2 text-xs">
                <span className="w-12 shrink-0 font-medium text-slate-700">
                  {subject.shortName}
                </span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${ratio}%`, backgroundColor: subject.color }}
                  />
                </div>
                <span className="w-16 shrink-0 text-right text-[11px] text-slate-500 tabular-nums">
                  {formatMinutes(minutes)}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Multi-Endpoint AI API Configuration (Blank by default as requested) */}
      <section
        ref={aiSectionRef}
        className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-[#0F4C81]" />
            <h2 className="text-sm font-bold text-slate-800">AI 多端口接口配置</h2>
          </div>
          <button
            type="button"
            onClick={handleStartNewEndpoint}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#0F4C81]/10 px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81] active:bg-[#0F4C81]/20"
          >
            <Plus className="h-3.5 w-3.5" />
            新增端口
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          支持同时保存多个 OpenAI 兼容 API 端口（独立保存 Key 与模型列表），在设置页及 AI 讲解/助教顶部均可一键自由切换。
        </p>

        {/* Saved Endpoints Switcher List */}
        {endpointState.endpoints.length > 0 && (
          <div className="mt-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
              <span>已保存端口（{endpointState.endpoints.length} 个，点击切换）</span>
            </div>
            <div className="space-y-1.5">
              {endpointState.endpoints.map((ep) => {
                const isActive =
                  !isCreatingEndpoint && ep.id === endpointState.activeEndpointId;
                return (
                  <div
                    key={ep.id}
                    className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 transition ${
                      isActive
                        ? 'border-[#0F4C81] bg-sky-50/75 shadow-2xs'
                        : 'border-slate-200/80 bg-slate-50/60 hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleSelectEndpoint(ep.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        <PlugZap
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isActive ? 'text-[#0F4C81]' : 'text-slate-400'
                          }`}
                        />
                        <span
                          className={`truncate text-xs font-bold ${
                            isActive ? 'text-[#0F4C81]' : 'text-slate-800'
                          }`}
                        >
                          {ep.name}
                        </span>
                        {isActive && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#0F4C81] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            <Check className="h-2.5 w-2.5" />
                            使用中
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-slate-500">
                        {ep.baseUrl || '未填地址'}
                        {ep.model ? ` · ${ep.model}` : ''}
                        {ep.availableModels && ep.availableModels.length > 0
                          ? `（${ep.availableModels.length} 模型）`
                          : ''}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteEndpoint(ep.id, ep.name)}
                      className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-500"
                      aria-label={`删除端口 ${ep.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {isCreatingEndpoint && (
          <div className="mt-3 flex items-center justify-between rounded-2xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-[#0F4C81]">
            <span className="font-semibold">正在新增 API 端口（保存后立即启用）</span>
            {endpointState.endpoints.length > 0 && (
              <button
                type="button"
                onClick={handleCancelNewEndpoint}
                className="text-[11px] font-semibold underline"
              >
                取消
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSaveAiConfig} className="mt-3 space-y-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              端口名称（备注，选填）
            </label>
            <input
              type="text"
              value={endpointName}
              onChange={(e) => setEndpointName(e.target.value)}
              placeholder="例如：飞鱼中转 / DeepSeek 官方 / 备用端口（留空自动按域名命名）"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              接口地址（Base URL）
            </label>
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              onBlur={handleAutoFetchOnBlur}
              placeholder="例如：https://api.example.com/v1"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              API Key
            </label>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                onBlur={handleAutoFetchOnBlur}
                placeholder="填写你的 API Key（sk-...）"
                className="w-full rounded-xl border border-slate-200 py-2 pl-3 pr-9 text-xs outline-none focus:border-[#0F4C81]"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="absolute right-2.5 top-2 text-slate-400"
                aria-label="切换密钥可见性"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-[11px] font-semibold text-slate-600">
                模型名称（Model）
              </label>
              <button
                type="button"
                onClick={() => void handleFetchModels(false)}
                disabled={fetchingModels}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0F4C81]/10 px-2 py-0.5 text-[11px] font-semibold text-[#0F4C81] active:bg-[#0F4C81]/20 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${fetchingModels ? 'animate-spin' : ''}`}
                />
                {fetchingModels ? '获取中...' : '自动获取模型'}
              </button>
            </div>

            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="填完接口和 Key 后自动获取，或手动输入模型 ID"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
            />

            {availableModels.length > 0 && (
              <div className="mt-2 space-y-1.5 rounded-2xl border border-sky-100 bg-sky-50/60 p-2.5">
                <div className="flex items-center justify-between text-[11px] text-slate-600">
                  <span className="font-semibold text-[#0F4C81]">
                    已获取 {availableModels.length} 个模型，点击切换
                  </span>
                  {availableModels.length > 8 && (
                    <span className="text-[10px] text-slate-400">
                      筛选匹配 {filteredModels.length} 项
                    </span>
                  )}
                </div>
                {availableModels.length > 8 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder="按关键词筛选模型（如 deepseek / qwen / gpt / gemini）"
                      className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                )}
                <select
                  value={filteredModels.includes(model) ? model : ''}
                  onChange={(e) => {
                    if (e.target.value) setModel(e.target.value);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-[#0F4C81]"
                >
                  <option value="">-- 从已获取的列表中选择模型 --</option>
                  {filteredModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 pt-0.5 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={includeProgressContext}
              onChange={(e) => setIncludeProgressContext(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-[#0F4C81]"
            />
            提问时自动附带本地进度摘要（倒计时/掌握度/错题数）
          </label>

          {aiStatusMsg && (
            <div
              className={`rounded-xl px-3 py-2 text-xs ${
                aiStatusMsg.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-rose-50 text-rose-700'
              }`}
            >
              {aiStatusMsg.text}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0F4C81] py-2 text-xs font-semibold text-white"
            >
              <Save className="h-3.5 w-3.5" />
              {isCreatingEndpoint ? '保存并启用新端口' : '保存当前端口'}
            </button>
            <button
              type="button"
              onClick={handleTestAi}
              disabled={testingAi}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
            >
              <Wifi className="h-3.5 w-3.5" />
              {testingAi ? '测试中...' : '测试连通性'}
            </button>
          </div>
        </form>
      </section>

      {/* Exam Goal Settings */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <h2 className="text-sm font-bold text-slate-800">考研目标与倒计时设置</h2>
        <form onSubmit={handleSaveGoal} className="mt-3 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">目标院校</label>
              <input
                type="text"
                value={targetSchool}
                onChange={(e) => setTargetSchool(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">目标专业</label>
              <input
                type="text"
                value={targetMajor}
                onChange={(e) => setTargetMajor(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">初试日期</label>
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">每日专注目标（分钟）</label>
              <input
                type="number"
                min={30}
                max={960}
                step={30}
                value={dailyGoalMinutes}
                onChange={(e) => setDailyGoalMinutes(Number(e.target.value) || 360)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-slate-500">顶部激励语</label>
            <input
              type="text"
              value={motto}
              onChange={(e) => setMotto(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white"
          >
            保存考研目标
          </button>
        </form>
      </section>

      {/* Subject Management */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-800">科目管理（自由增删与显隐）</h2>
            <p className="text-[11px] text-slate-500">
              前期可按需隐藏政治，专心主攻数二、英语二和机械设计基础
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddSubject((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81]/10 px-3 py-1 text-xs font-semibold text-[#0F4C81]"
          >
            <Plus className="h-3.5 w-3.5" />
            新增
          </button>
        </div>

        {showAddSubject && (
          <form
            onSubmit={handleAddSubject}
            className="mt-3 space-y-2 rounded-2xl border border-sky-100 bg-sky-50/70 p-3"
          >
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                placeholder="科目全称（如 复试机械制造）"
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={subShort}
                onChange={(e) => setSubShort(e.target.value)}
                placeholder="简称（2-3字）"
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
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
                      subColor === c ? 'ring-2 ring-slate-800 ring-offset-1' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <input
                type="number"
                value={subScore}
                onChange={(e) => setSubScore(Number(e.target.value) || 100)}
                className="w-16 rounded-xl border border-slate-200 bg-white px-2 py-1 text-center text-xs"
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

        <div className="mt-3 space-y-2">
          {[...subjects]
            .sort((a, b) => a.order - b.order)
            .map((sub) => (
              <div
                key={sub.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: sub.color }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-800">
                      {sub.name}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <label className="flex items-center gap-1 text-[11px] text-slate-500">
                    目标
                    <input
                      type="number"
                      defaultValue={sub.targetScore}
                      onBlur={(e) =>
                        handleUpdateTargetScore(sub, Number(e.target.value) || sub.targetScore)
                      }
                      className="w-12 rounded-lg border border-slate-200 bg-white px-1.5 py-0.5 text-center text-xs text-slate-700"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => handleToggleSubject(sub)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      sub.enabled
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    {sub.enabled ? '启用' : '隐藏'}
                  </button>
                  {!sub.isBuiltin && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSubject(sub)}
                      className="p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
        </div>
      </section>

      {/* Cloud OTA Live Update Section */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CloudDownload className="h-4 w-4 text-[#0F4C81]" />
            <h2 className="text-sm font-bold text-slate-800">云端热更新（免重装 APK）</h2>
          </div>
          <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-[#0F4C81]">
            v{runningVersion}
            {isOtaBundle ? ' · OTA' : ' · 内置'}
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          代码更新发布到云端后，点一下即可把新版网页包下载到手机本地，免重装 APK 且更新完依然离线可用。
        </p>

        <form onSubmit={handleSaveOtaConfig} className="mt-3 space-y-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              更新清单地址（version.json）
            </label>
            <input
              type="url"
              value={otaManifestUrl}
              onChange={(e) => setOtaManifestUrl(e.target.value)}
              placeholder="https://github.com/你的账号/仓库/releases/download/ota-latest/version.json"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={otaAutoCheck}
                onChange={(e) => setOtaAutoCheck(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#0F4C81]"
              />
              启动时自动检查更新
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={otaUseMirror}
                onChange={(e) => setOtaUseMirror(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#0F4C81]"
              />
              国内 GitHub 加速镜像
            </label>
          </div>

          {otaUseMirror && (
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">
                加速镜像前缀（留空则直连）
              </label>
              <input
                type="url"
                value={otaMirrorPrefix}
                onChange={(e) => setOtaMirrorPrefix(e.target.value)}
                placeholder="https://gh-proxy.com/"
                className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-[#0F4C81]"
              />
            </div>
          )}

          {otaMsg && (
            <div
              className={`rounded-xl px-3 py-2 text-xs ${
                otaMsg.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-rose-50 text-rose-700'
              }`}
            >
              {otaMsg.text}
            </div>
          )}

          <div className="flex gap-2 pt-0.5">
            <button
              type="button"
              disabled={checkingOta || applyingOta}
              onClick={() => void handleCheckOta()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0F4C81] py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingOta ? 'animate-spin' : ''}`} />
              {checkingOta ? '检查中...' : '检查新版本'}
            </button>
            {pendingOtaResult && (
              <button
                type="button"
                disabled={applyingOta}
                onClick={() => void handleApplyOta()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                <CloudDownload className="h-3.5 w-3.5" />
                {applyingOta ? '下载更新中...' : `立即更新 v${pendingOtaResult.remoteVersion}`}
              </button>
            )}
          </div>

          {isNativePlatform() && isOtaBundle && (
            <button
              type="button"
              onClick={() => void handleResetBuiltinOta()}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 text-[11px] font-medium text-slate-600"
            >
              回滚到安装包内置版本
            </button>
          )}
        </form>
      </section>

      {/* Local Data Backup & Restore */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-[#0F4C81]" />
          <h2 className="text-sm font-bold text-slate-800">纯本地数据备份与恢复</h2>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-slate-50 py-2">
            <div className="text-sm font-bold text-slate-800">{chapters.length}</div>
            <div className="text-[10px] text-slate-500">考纲章节</div>
          </div>
          <div className="rounded-xl bg-slate-50 py-2">
            <div className="text-sm font-bold text-slate-800">{mistakes.length}</div>
            <div className="text-[10px] text-slate-500">错题记录</div>
          </div>
          <div className="rounded-xl bg-slate-50 py-2">
            <div className="text-sm font-bold text-slate-800">{flashcards.length}</div>
            <div className="text-[10px] text-slate-500">抽背卡片</div>
          </div>
        </div>

        <label className="mt-3 flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={includeImagesInExport}
            onChange={(e) => setIncludeImagesInExport(e.target.checked)}
            className="h-3.5 w-3.5 rounded accent-[#0F4C81]"
          />
          导出备份时包含错题与聊天图片（文件体积会略大）
        </label>

        <input
          ref={importInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleImportFile}
          className="hidden"
        />

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0F4C81] py-2.5 text-xs font-semibold text-white"
          >
            <Download className="h-3.5 w-3.5" />
            导出 JSON 备份
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-semibold text-slate-700"
          >
            <Upload className="h-3.5 w-3.5" />
            从 JSON 恢复
          </button>
        </div>

        {/* Image Storage Monitor & Slimming Panel */}
        <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <HardDrive className="h-4 w-4 text-[#0F4C81]" />
              <span className="text-xs font-bold text-slate-800">
                图片体积监控与瘦身
              </span>
            </div>
            <span className="text-xs font-bold text-[#0F4C81] tabular-nums">
              共 {formatBytes(storageFootprint.totalBytes)}
            </span>
          </div>

          <div className="h-2.5 flex w-full overflow-hidden rounded-full bg-slate-100">
            {storageFootprint.totalBytes > 0 && (
              <>
                <div
                  className="bg-amber-500"
                  style={{
                    width: `${Math.round((storageFootprint.mistakeImageBytes / storageFootprint.totalBytes) * 100)}%`,
                  }}
                  title="错题图片"
                />
                <div
                  className="bg-sky-500"
                  style={{
                    width: `${Math.round((storageFootprint.chatImageBytes / storageFootprint.totalBytes) * 100)}%`,
                  }}
                  title="AI对话图片"
                />
                <div
                  className="bg-emerald-500"
                  style={{
                    width: `${Math.round(((storageFootprint.docTextBytes + storageFootprint.otherDataBytes) / storageFootprint.totalBytes) * 100)}%`,
                  }}
                  title="文字与题库数据"
                />
              </>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-[10px] text-slate-600">
            <div className="rounded-xl bg-amber-50/70 px-2 py-1.5">
              <div className="font-semibold text-amber-800">
                错题图 ({storageFootprint.mistakeImageCount})
              </div>
              <div className="tabular-nums text-amber-700">
                {formatBytes(storageFootprint.mistakeImageBytes)}
              </div>
            </div>
            <div className="rounded-xl bg-sky-50/70 px-2 py-1.5">
              <div className="font-semibold text-[#0F4C81]">
                对话图 ({storageFootprint.chatImageCount})
              </div>
              <div className="tabular-nums text-sky-700">
                {formatBytes(storageFootprint.chatImageBytes)}
              </div>
            </div>
            <div className="rounded-xl bg-emerald-50/70 px-2 py-1.5">
              <div className="font-semibold text-emerald-800">文字/文档</div>
              <div className="tabular-nums text-emerald-700">
                {formatBytes(storageFootprint.docTextBytes + storageFootprint.otherDataBytes)}
              </div>
            </div>
          </div>

          {storageFeedback && (
            <div className="rounded-xl bg-sky-50 px-3 py-1.5 text-[11px] font-medium text-[#0F4C81]">
              {storageFeedback}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={cleaningStorage || storageFootprint.oversizedImageCount === 0}
              onClick={() => void handleCompressOversizedImages()}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-sky-200 bg-sky-50/70 px-2 py-2 text-[11px] font-semibold text-[#0F4C81] disabled:opacity-45"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              瘦身大图 ({storageFootprint.oversizedImageCount})
            </button>
            <button
              type="button"
              disabled={cleaningStorage || storageFootprint.chatImageCount === 0}
              onClick={() =>
                void handlePruneChatImages(storageFootprint.oldChatImageCount > 0 ? 30 : 0)
              }
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-amber-200 bg-amber-50/70 px-2 py-2 text-[11px] font-semibold text-amber-800 disabled:opacity-45"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              {storageFootprint.oldChatImageCount > 0
                ? `清 30 天前对话图 (${storageFootprint.oldChatImageCount})`
                : `清空对话附图 (${storageFootprint.chatImageCount})`}
            </button>
          </div>
          <p className="text-[10px] text-slate-400">
            清理对话附图只会移除聊天中的旧照片，所有文字提问、公式笔记以及错题本图片都会完整保留。
          </p>
        </div>

        <button
          type="button"
          onClick={handleResetDefaults}
          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 py-2 text-xs font-medium text-rose-600"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          重置为初始西交大专硕模板
        </button>
      </section>
    </div>
  );
}
