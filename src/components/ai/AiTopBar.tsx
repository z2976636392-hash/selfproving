import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  FileDown,
  MessageCircleDashed,
  RefreshCw,
  Search,
  Settings2,
  Star,
  X,
} from 'lucide-react';
import { db } from '../../db/database';
import type { AiConfig } from '../../types/models';
import { fetchAvailableModels } from '../../utils/aiClient';
import {
  getAiEndpointState,
  patchActiveAiEndpoint,
  switchActiveAiEndpoint,
  toggleFavoriteModel,
} from '../../utils/aiEndpoints';
import { useBackHandler } from '../../utils/backHandler';
import { hapticSelection } from '../../utils/haptics';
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
  const [search, setSearch] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [loadingModels, setLoadingModels] = useState(false);
  const [fetchErr, setFetchErr] = useState<string | null>(null);

  useBackHandler(pickerOpen, () => {
    setPickerOpen(false);
    return true;
  });

  const { endpoints, activeEndpoint, activeEndpointId } = useMemo(
    () => getAiEndpointState(aiConfig),
    [aiConfig],
  );
  const models = aiConfig.availableModels ?? [];
  const favoriteModels = aiConfig.favoriteModels ?? [];
  const currentModel = aiConfig.model.trim();

  const filteredModels = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return kw ? models.filter((m) => m.toLowerCase().includes(kw)) : models;
  }, [models, search]);

  const modelLabel = currentModel || '未选模型';
  const endpointLabel = activeEndpoint?.name || '点击配置';

  const handleSelectEndpoint = async (endpointId: string) => {
    if (endpointId === activeEndpointId) return;
    void hapticSelection();
    const nextConfig = switchActiveAiEndpoint(aiConfig, endpointId);
    await db.settings.update('main', { aiConfig: nextConfig });
    setFetchErr(null);
    setSearch('');
  };

  const handleSelectModel = async (modelId: string) => {
    const trimmed = modelId.trim();
    if (!trimmed) return;
    void hapticSelection();
    const nextConfig = patchActiveAiEndpoint(aiConfig, { model: trimmed });
    await db.settings.update('main', { aiConfig: nextConfig });
    setCustomModel('');
    setPickerOpen(false);
  };

  const handleToggleFavorite = async (
    e: React.MouseEvent,
    modelId: string,
  ) => {
    e.stopPropagation();
    void hapticSelection();
    const nextConfig = toggleFavoriteModel(aiConfig, modelId);
    await db.settings.update('main', { aiConfig: nextConfig });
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
        model: currentModel || fetched[0] || '',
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

          {/* Title + Compact Model/Endpoint Trigger with ChevronDown */}
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="min-w-0 flex-1 text-left active:opacity-75"
            title="点击切换模型或 API 端口"
          >
            <div className="truncate text-[14px] font-bold leading-tight text-zinc-900">
              {title}
            </div>
            <div className="flex items-center gap-0.5 text-[11px] leading-tight text-zinc-400">
              <span className="truncate">
                {modelLabel} ({endpointLabel})
              </span>
              <ChevronDown className="h-3 w-3 shrink-0 text-zinc-400" />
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

      {/* Bottom Sheet: Model & Endpoint Picker */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/35"
          onClick={() => setPickerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-sheet-up flex max-h-[80vh] flex-col rounded-t-[24px] bg-white px-4 pt-2.5 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl"
          >
            {/* Drag Handle */}
            <div className="mx-auto mb-2.5 h-1 w-9 shrink-0 rounded-full bg-zinc-300" />

            {/* Sheet Header */}
            <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-[15px] font-bold text-zinc-900">
                  切换模型
                  {models.length > 0 && (
                    <span className="ml-1.5 text-xs font-medium text-zinc-400">
                      ({models.length})
                    </span>
                  )}
                </h2>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={loadingModels}
                  onClick={() => void handleRefreshModels()}
                  aria-label="刷新模型列表"
                  title="刷新模型列表"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F6F6F3] text-zinc-700 hover:bg-black/[0.06] active:scale-95 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loadingModels ? 'animate-spin text-[#0F4C81]' : ''}`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPickerOpen(false);
                    onOpenAiSettings();
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-[#F9F9F7] px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81] active:scale-95"
                >
                  <Settings2 className="h-3 w-3" />
                  接口配置
                </button>
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  aria-label="关闭"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-black/[0.04] hover:text-zinc-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Multi-Endpoint Horizontal Capsule Row */}
            {endpoints.length > 1 && (
              <div className="no-scrollbar mb-3 flex shrink-0 items-center gap-1.5 overflow-x-auto pb-0.5">
                {endpoints.map((ep) => {
                  const active = ep.id === activeEndpointId;
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => void handleSelectEndpoint(ep.id)}
                      className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition active:scale-95 ${
                        active
                          ? 'border-zinc-900 bg-zinc-900 text-white'
                          : 'border-black/[0.07] bg-[#F6F6F3] text-zinc-600 hover:bg-black/[0.05]'
                      }`}
                    >
                      {ep.name}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Favorite Models Quick-Pin Section */}
            {favoriteModels.length > 0 && (
              <div className="mb-3 shrink-0">
                <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-zinc-400">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  常用置顶
                </div>
                <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {favoriteModels.map((fav) => {
                    const selected = fav === currentModel;
                    return (
                      <button
                        key={fav}
                        type="button"
                        onClick={() => void handleSelectModel(fav)}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition active:scale-95 ${
                          selected
                            ? 'border-[#0F4C81] bg-[#0F4C81]/10 font-semibold text-[#0F4C81]'
                            : 'border-black/[0.08] bg-[#F9F9F7] text-zinc-700 hover:bg-black/[0.04]'
                        }`}
                      >
                        <span className="max-w-[180px] truncate">{fav}</span>
                        {selected && <Check className="h-3 w-3 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {fetchErr && (
              <div className="mb-2.5 flex shrink-0 items-center justify-between gap-2 rounded-xl bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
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

            {/* Search Input */}
            {models.length > 0 && (
              <div className="relative mb-2.5 shrink-0">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="筛选模型（如 deepseek / gemini / gpt）"
                  className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] py-2 pl-8 pr-3 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
                />
              </div>
            )}

            {/* Scrollable Model List */}
            <div className="min-h-0 flex-1 overflow-y-auto">
              {filteredModels.length > 0 ? (
                <div className="space-y-1 pb-1">
                  {filteredModels.map((m) => {
                    const selected = m === currentModel;
                    const isFav = favoriteModels.includes(m);
                    return (
                      <div
                        key={m}
                        role="button"
                        tabIndex={0}
                        onClick={() => void handleSelectModel(m)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            void handleSelectModel(m);
                          }
                        }}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                          selected
                            ? 'bg-[#0F4C81]/8 font-semibold text-[#0F4C81]'
                            : 'text-zinc-700 hover:bg-[#F6F6F3]'
                        }`}
                      >
                        <span className="min-w-0 flex-1 truncate">{m}</span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {selected && <Check className="h-3.5 w-3.5 text-[#0F4C81]" />}
                          <button
                            type="button"
                            onClick={(e) => void handleToggleFavorite(e, m)}
                            aria-label={isFav ? '取消收藏模型' : '收藏并置顶模型'}
                            title={isFav ? '取消常用' : '星标置顶'}
                            className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-black/[0.05] active:scale-90"
                          >
                            <Star
                              className={`h-3.5 w-3.5 transition ${
                                isFav
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-zinc-300 hover:text-zinc-500'
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-2xl bg-[#F6F6F3] py-6 text-center text-xs text-zinc-400">
                  {endpoints.length === 0 ? (
                    <div className="space-y-2">
                      <p>尚未配置 API 接口，请先前往接口配置添加</p>
                      <button
                        type="button"
                        onClick={() => {
                          setPickerOpen(false);
                          onOpenAiSettings();
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-white"
                      >
                        前往接口配置
                      </button>
                    </div>
                  ) : models.length === 0 ? (
                    '点右上角刷新图标拉取模型，或下方手动输入'
                  ) : (
                    '没有匹配的模型'
                  )}
                </div>
              )}
            </div>

            {/* Custom Model Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSelectModel(customModel);
              }}
              className="mt-2.5 flex shrink-0 items-center gap-2 border-t border-black/[0.06] pt-2.5"
            >
              <input
                type="text"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="输入自定义模型 ID"
                className="min-w-0 flex-1 rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
              />
              <button
                type="submit"
                disabled={!customModel.trim()}
                className="shrink-0 rounded-xl bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-35"
              >
                使用
              </button>
            </form>
          </div>
        </div>
      )}
    </header>
  );
}
