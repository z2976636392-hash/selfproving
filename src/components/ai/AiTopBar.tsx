import { useMemo, useState } from 'react';
import {
  Check,
  FileDown,
  MessageCircleDashed,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { db } from '../../db/database';
import type { AiConfig } from '../../types/models';
import { fetchAvailableModels } from '../../utils/aiClient';
import {
  getAiEndpointState,
  patchActiveAiEndpoint,
  switchActiveAiEndpoint,
} from '../../utils/aiEndpoints';
import type { AiWorkspaceMode } from '../../pages/AiWorkspacePage';

interface AiTopBarProps {
  title: string;
  mode: AiWorkspaceMode;
  aiConfig: AiConfig;
  hasMessages: boolean;
  onOpenDrawer: () => void;
  onToggleMode: () => void;
  onNewChat: () => void;
  onExportNote: () => void;
  onOpenAiSettings: () => void;
}

export function AiTopBar({
  title,
  mode,
  aiConfig,
  hasMessages,
  onOpenDrawer,
  onToggleMode,
  onNewChat,
  onExportNote,
  onOpenAiSettings,
}: AiTopBarProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<'model' | 'endpoint'>('model');
  const [search, setSearch] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [loadingModels, setLoadingModels] = useState(false);
  const [fetchErr, setFetchErr] = useState<string | null>(null);

  const { endpoints, activeEndpoint, activeEndpointId } = useMemo(
    () => getAiEndpointState(aiConfig),
    [aiConfig],
  );
  const models = aiConfig.availableModels ?? [];
  const filteredModels = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return kw ? models.filter((m) => m.toLowerCase().includes(kw)) : models;
  }, [models, search]);

  const modelLabel = aiConfig.model.trim() || '未选模型';
  const endpointLabel = activeEndpoint?.name || '点击配置';

  const handleSelectEndpoint = async (endpointId: string) => {
    const nextConfig = switchActiveAiEndpoint(aiConfig, endpointId);
    await db.settings.update('main', { aiConfig: nextConfig });
    setFetchErr(null);
    setPickerTab('model');
  };

  const handleSelectModel = async (modelId: string) => {
    const trimmed = modelId.trim();
    if (!trimmed) return;
    const nextConfig = patchActiveAiEndpoint(aiConfig, { model: trimmed });
    await db.settings.update('main', { aiConfig: nextConfig });
    setCustomModel('');
    setPickerOpen(false);
  };

  const handleRefreshModels = async () => {
    if (!aiConfig.baseUrl.trim()) {
      setFetchErr('请先配置接口地址与 API Key');
      return;
    }
    setLoadingModels(true);
    setFetchErr(null);
    try {
      const fetched = await fetchAvailableModels(aiConfig.baseUrl, aiConfig.apiKey);
      const nextConfig = patchActiveAiEndpoint(aiConfig, {
        availableModels: fetched,
        model: aiConfig.model.trim() || fetched[0] || '',
      });
      await db.settings.update('main', { aiConfig: nextConfig });
    } catch (err) {
      setFetchErr((err as Error)?.message || '拉取模型失败');
    } finally {
      setLoadingModels(false);
    }
  };

  return (
    <header className="relative z-30 shrink-0 bg-[#F6F6F3]">
      {/* Single-Row Cherry-Style Minimalist Header */}
      <div className="flex h-11 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {/* Two-line Drawer Toggle (matching user's circled icon) */}
          <button
            type="button"
            onClick={onOpenDrawer}
            aria-label="打开话题与助手抽屉"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-800 hover:bg-black/[0.04] active:scale-95"
          >
            <svg
              viewBox="0 0 20 20"
              className="h-[18px] w-[18px]"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
            >
              <line x1="3" y1="7" x2="17" y2="7" />
              <line x1="3" y1="13" x2="12" y2="13" />
            </svg>
          </button>

          {/* Title + Compact Model/Endpoint Trigger */}
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            className="min-w-0 flex-1 text-left"
            title="点击切换模型或 API 端口"
          >
            <div className="truncate text-[14px] font-bold leading-tight text-zinc-900">
              {title}
            </div>
            <div className="truncate text-[11px] leading-tight text-zinc-400">
              {modelLabel} ({endpointLabel})
            </div>
          </button>
        </div>

        {/* Right Minimalist Actions */}
        <div className="flex shrink-0 items-center gap-1">
          {hasMessages && (
            <button
              type="button"
              onClick={onExportNote}
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-600 hover:bg-black/[0.04] active:scale-95"
              aria-label="导出 Markdown 笔记"
              title="导出笔记"
            >
              <FileDown className="h-[17px] w-[17px]" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMode}
            className="rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-700 active:scale-95"
            title="切换拍题讲解 / 学科助教"
          >
            {mode === 'explain' ? '拍题' : '助教'}
          </button>
          <button
            type="button"
            onClick={onNewChat}
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 hover:bg-black/[0.04] active:scale-95"
            aria-label="新建对话"
            title="新对话"
          >
            <MessageCircleDashed className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>

      {/* Floating Endpoint & Model Picker Popover */}
      {pickerOpen && (
        <div className="absolute inset-x-0 top-full z-40 mt-1 space-y-2.5 rounded-2xl border border-black/[0.08] bg-white p-3 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <div className="grid grid-cols-2 gap-0.5 rounded-xl bg-black/[0.045] p-0.5">
              <button
                type="button"
                onClick={() => setPickerTab('model')}
                className={`rounded-[9px] px-3 py-1 text-[11px] font-semibold transition ${
                  pickerTab === 'model'
                    ? 'bg-white text-zinc-900 shadow-2xs'
                    : 'text-zinc-500'
                }`}
              >
                模型 ({models.length})
              </button>
              <button
                type="button"
                onClick={() => setPickerTab('endpoint')}
                className={`rounded-[9px] px-3 py-1 text-[11px] font-semibold transition ${
                  pickerTab === 'endpoint'
                    ? 'bg-white text-zinc-900 shadow-2xs'
                    : 'text-zinc-500'
                }`}
              >
                端口 ({endpoints.length})
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              {pickerTab === 'model' && (
                <button
                  type="button"
                  disabled={loadingModels}
                  onClick={() => void handleRefreshModels()}
                  className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81]/8 px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`} />
                  {loadingModels ? '拉取中' : '刷新'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="p-0.5 text-zinc-400 hover:text-zinc-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {fetchErr && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
              <span>{fetchErr}</span>
              <button
                type="button"
                onClick={() => {
                  setPickerOpen(false);
                  onOpenAiSettings();
                }}
                className="shrink-0 font-bold underline"
              >
                去配置
              </button>
            </div>
          )}

          {pickerTab === 'model' ? (
            <>
              {models.length > 0 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="筛选模型（如 deepseek / gemini / gpt）"
                    className="w-full rounded-xl border border-black/[0.07] bg-[#F9F9F7] py-1.5 pl-8 pr-2.5 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
                  />
                </div>
              )}

              {filteredModels.length > 0 ? (
                <div className="max-h-48 space-y-0.5 overflow-y-auto">
                  {filteredModels.map((m) => {
                    const selected = m === aiConfig.model.trim();
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => void handleSelectModel(m)}
                        className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs transition ${
                          selected
                            ? 'bg-[#0F4C81]/8 font-semibold text-[#0F4C81]'
                            : 'text-zinc-700 hover:bg-[#F6F6F3]'
                        }`}
                      >
                        <span className="truncate">{m}</span>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl bg-[#F6F6F3] py-3 text-center text-[11px] text-zinc-400">
                  {models.length === 0
                    ? '点右上角「刷新」拉取模型，或下方手动输入'
                    : '没有匹配的模型'}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSelectModel(customModel);
                }}
                className="flex items-center gap-1.5 border-t border-black/[0.05] pt-2"
              >
                <input
                  type="text"
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                  placeholder="输入自定义模型 ID"
                  className="min-w-0 flex-1 rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-2.5 py-1.5 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={!customModel.trim()}
                  className="shrink-0 rounded-xl bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-35"
                >
                  使用
                </button>
              </form>
            </>
          ) : (
            <div className="space-y-2">
              {endpoints.length > 0 ? (
                <div className="max-h-48 divide-y divide-black/[0.04] overflow-y-auto rounded-xl border border-black/[0.06]">
                  {endpoints.map((ep) => {
                    const selected = ep.id === activeEndpointId;
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() => void handleSelectEndpoint(ep.id)}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition ${
                          selected
                            ? 'bg-[#0F4C81]/6 text-[#0F4C81]'
                            : 'bg-white text-zinc-700 hover:bg-[#F9F9F7]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold">{ep.name}</div>
                          <div className="truncate text-[10px] text-zinc-400">
                            {ep.baseUrl || '未填地址'}
                            {ep.model ? ` · ${ep.model}` : ''}
                          </div>
                        </div>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl bg-[#F6F6F3] py-3 text-center text-[11px] text-zinc-400">
                  暂无保存的端口
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setPickerOpen(false);
                  onOpenAiSettings();
                }}
                className="flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-black/[0.12] bg-[#F9F9F7] py-1.5 text-xs font-semibold text-[#0F4C81]"
              >
                <Plus className="h-3.5 w-3.5" />
                管理 / 新增 API 端口
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
