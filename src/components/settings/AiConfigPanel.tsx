import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  PlugZap,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Wifi,
} from 'lucide-react';
import { db } from '../../db/database';
import type { AppSettings } from '../../types/models';
import { fetchAvailableModels, testAiConnection } from '../../utils/aiClient';
import {
  deleteAiEndpoint,
  deriveEndpointName,
  getAiEndpointState,
  switchActiveAiEndpoint,
  upsertAiEndpoint,
} from '../../utils/aiEndpoints';

interface AiConfigPanelProps {
  settings: AppSettings;
}

export function AiConfigPanel({ settings }: AiConfigPanelProps) {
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

  useEffect(() => {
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
  }, [settings.aiConfig, isCreatingEndpoint, editingEndpointId]);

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
        name:
          endpointName.trim() ||
          deriveEndpointName(trimmedUrl, endpointState.endpoints.length + 1),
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
          name:
            endpointName.trim() ||
            deriveEndpointName(trimmedUrl, endpointState.endpoints.length + 1),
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
        text: `已为当前端口自动获取并缓存 ${models.length} 个模型`,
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
        name:
          endpointName.trim() ||
          deriveEndpointName(baseUrl, endpointState.endpoints.length + 1),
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

  return (
    <div className="space-y-3">
      {/* Saved Endpoints */}
      <section className="apple-card rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-zinc-900">已保存端口</h2>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              独立保存 Key 与模型列表，AI 页顶部可随时切换
            </p>
          </div>
          <button
            type="button"
            onClick={handleStartNewEndpoint}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-white active:scale-95"
          >
            <Plus className="h-3 w-3" />
            新增端口
          </button>
        </div>

        {endpointState.endpoints.length > 0 ? (
          <div className="mt-3 divide-y divide-black/[0.05] overflow-hidden rounded-xl border border-black/[0.06]">
            {endpointState.endpoints.map((ep) => {
              const isActive =
                !isCreatingEndpoint && ep.id === endpointState.activeEndpointId;
              return (
                <div
                  key={ep.id}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 transition ${
                    isActive ? 'bg-[#0F4C81]/[0.04]' : 'bg-white'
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
                          isActive ? 'text-[#0F4C81]' : 'text-zinc-400'
                        }`}
                      />
                      <span
                        className={`truncate text-xs font-semibold ${
                          isActive ? 'text-[#0F4C81]' : 'text-zinc-900'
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
                    <div className="mt-0.5 truncate text-[10px] text-zinc-400">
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
                    className="shrink-0 rounded-lg p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-500"
                    aria-label={`删除端口 ${ep.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-3 rounded-xl bg-[#F6F6F3] px-3 py-4 text-center text-xs text-zinc-400">
            暂未配置 API 端口，请在下方填写你的 OpenAI 兼容接口
          </div>
        )}
      </section>

      {/* Endpoint Form */}
      <section className="apple-card rounded-2xl p-4">
        {isCreatingEndpoint && (
          <div className="mb-3 flex items-center justify-between rounded-xl bg-[#0F4C81]/8 px-3 py-2 text-xs text-[#0F4C81]">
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

        <form onSubmit={handleSaveAiConfig} className="space-y-3">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-zinc-500">
              端口名称（备注，选填）
            </label>
            <input
              type="text"
              value={endpointName}
              onChange={(e) => setEndpointName(e.target.value)}
              placeholder="例如：飞鱼中转 / DeepSeek 官方（留空自动按域名命名）"
              className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[#0F4C81] focus:bg-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-zinc-500">
              接口地址（Base URL）
            </label>
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              onBlur={handleAutoFetchOnBlur}
              placeholder="例如：https://api.example.com/v1"
              className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[#0F4C81] focus:bg-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-zinc-500">
              API Key
            </label>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                onBlur={handleAutoFetchOnBlur}
                placeholder="填写你的 API Key（sk-...）"
                className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] py-2 pl-3 pr-9 text-xs text-zinc-900 outline-none focus:border-[#0F4C81] focus:bg-white"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="absolute right-2.5 top-2 text-zinc-400"
                aria-label="切换密钥可见性"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-[11px] font-semibold text-zinc-500">
                模型名称（Model）
              </label>
              <button
                type="button"
                onClick={() => void handleFetchModels(false)}
                disabled={fetchingModels}
                className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81]/8 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F4C81] disabled:opacity-50"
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
              className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[#0F4C81] focus:bg-white"
            />

            {availableModels.length > 0 && (
              <div className="mt-2 space-y-1.5 rounded-xl bg-[#F6F6F3] p-2.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span className="font-semibold text-[#0F4C81]">
                    已获取 {availableModels.length} 个模型
                  </span>
                  {availableModels.length > 8 && (
                    <span className="text-[10px] text-zinc-400 tabular-nums">
                      匹配 {filteredModels.length} 项
                    </span>
                  )}
                </div>
                {availableModels.length > 8 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
                    <input
                      type="text"
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder="按关键词筛选模型（如 deepseek / qwen / gemini）"
                      className="w-full rounded-lg border border-black/[0.06] bg-white py-1.5 pl-8 pr-3 text-xs outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                )}
                <select
                  value={filteredModels.includes(model) ? model : ''}
                  onChange={(e) => {
                    if (e.target.value) setModel(e.target.value);
                  }}
                  className="w-full rounded-lg border border-black/[0.06] bg-white px-2.5 py-2 text-xs text-zinc-800 outline-none focus:border-[#0F4C81]"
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

          <label className="flex items-center gap-2 pt-0.5 text-xs text-zinc-600">
            <input
              type="checkbox"
              checked={includeProgressContext}
              onChange={(e) => setIncludeProgressContext(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-[#0F4C81]"
            />
            提问时附带本地进度摘要（倒计时/掌握度/错题数）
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
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-zinc-900 py-2.5 text-xs font-semibold text-white active:scale-98"
            >
              <Save className="h-3.5 w-3.5" />
              {isCreatingEndpoint ? '保存并启用新端口' : '保存当前端口'}
            </button>
            <button
              type="button"
              onClick={handleTestAi}
              disabled={testingAi}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-black/[0.08] bg-white px-3.5 py-2.5 text-xs font-semibold text-zinc-700 disabled:opacity-50"
            >
              <Wifi className="h-3.5 w-3.5" />
              {testingAi ? '测试中...' : '测试连通'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
