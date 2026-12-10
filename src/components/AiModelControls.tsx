import { useMemo, useState } from 'react';
import {
  Brain,
  Check,
  ChevronDown,
  Cpu,
  Lightbulb,
  PlugZap,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import type { AiConfig, ReasoningEffort } from '../types/models';
import { fetchAvailableModels } from '../utils/aiClient';
import {
  getAiEndpointState,
  patchActiveAiEndpoint,
  switchActiveAiEndpoint,
} from '../utils/aiEndpoints';

import { useBackHandler } from '../utils/backHandler';
import { hapticSelection } from '../utils/haptics';

interface AiModelControlsProps {
  aiConfig: AiConfig;
  onOpenAiSettings?: () => void;
}

export const REASONING_EFFORT_OPTIONS: Array<{
  id: ReasoningEffort;
  label: string;
  shortLabel: string;
  tickLabel: string;
  desc: string;
}> = [
  { id: 'auto', label: '默认（auto）', shortLabel: '默认', tickLabel: '默认', desc: '按模型默认策略，不额外限制推理' },
  { id: 'low', label: '低（low · 快答）', shortLabel: '快答', tickLabel: '低·快答', desc: '简短思考，响应最快' },
  { id: 'medium', label: '中（medium · 均衡）', shortLabel: '均衡', tickLabel: '中·均衡', desc: '兼顾速度与推导，适合常规解题' },
  { id: 'high', label: '高（high · 深推）', shortLabel: '深推', tickLabel: '高·深推', desc: '充分展开推理，适合压轴证明与难题' },
];

export function effortToIndex(effort?: ReasoningEffort): number {
  const idx = REASONING_EFFORT_OPTIONS.findIndex((o) => o.id === (effort ?? 'auto'));
  return idx >= 0 ? idx : 0;
}

export function indexToEffort(index: number): ReasoningEffort {
  const clamped = Math.max(0, Math.min(REASONING_EFFORT_OPTIONS.length - 1, Math.round(index)));
  return REASONING_EFFORT_OPTIONS[clamped].id;
}

function EffortSliderPanel({
  currentEffort,
  onSelectEffort,
  onClose,
  className = '',
}: {
  currentEffort: ReasoningEffort;
  onSelectEffort: (effort: ReasoningEffort) => void;
  onClose: () => void;
  className?: string;
}) {
  const currentIndex = effortToIndex(currentEffort);
  const currentMeta = REASONING_EFFORT_OPTIONS[currentIndex];
  const progressPct = (currentIndex / (REASONING_EFFORT_OPTIONS.length - 1)) * 100;

  const handleIndexChange = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(REASONING_EFFORT_OPTIONS.length - 1, nextIdx));
    if (clamped !== currentIndex) {
      void hapticSelection();
    }
    onSelectEffort(indexToEffort(clamped));
  };

  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div
        onClick={(e) => e.stopPropagation()}
        className={`z-40 space-y-3 rounded-2xl border border-black/[0.08] bg-white p-3.5 shadow-xl ${className}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-zinc-900">思考强度</span>
              <span className="rounded-full bg-[#0F4C81]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0F4C81]">
                {currentMeta.label}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-500">{currentMeta.desc}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="收起思考强度调节"
            className="shrink-0 rounded-full p-1 text-zinc-400 hover:bg-black/[0.04] hover:text-zinc-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Segmented Range Slider */}
        <div className="px-1 pt-1">
          <input
            type="range"
            min={0}
            max={3}
            step={1}
            value={currentIndex}
            aria-label="调节思考强度"
            onChange={(e) => handleIndexChange(Number(e.target.value))}
            style={{
              background: `linear-gradient(to right, #0F4C81 0%, #0F4C81 ${progressPct}%, #E4E4E7 ${progressPct}%, #E4E4E7 100%)`,
            }}
            className="effort-slider w-full"
          />

          {/* 4 Clickable Tick Labels */}
          <div className="mt-2 grid grid-cols-4 gap-1">
            {REASONING_EFFORT_OPTIONS.map((opt, idx) => {
              const active = idx === currentIndex;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleIndexChange(idx)}
                  className={`rounded-lg py-1 text-center text-[10px] transition ${
                    active
                      ? 'bg-[#0F4C81]/10 font-bold text-[#0F4C81]'
                      : 'font-medium text-zinc-400 hover:bg-black/[0.04] hover:text-zinc-700'
                  }`}
                >
                  {opt.tickLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}

export function AiModelControls({
  aiConfig,
  onOpenAiSettings,
}: AiModelControlsProps) {
  const [openPanel, setOpenPanel] = useState<'none' | 'endpoint' | 'model' | 'effort'>('none');
  const [search, setSearch] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [loadingModels, setLoadingModels] = useState(false);
  const [fetchErr, setFetchErr] = useState<string | null>(null);

  const { endpoints, activeEndpoint, activeEndpointId } = useMemo(
    () => getAiEndpointState(aiConfig),
    [aiConfig],
  );

  const currentEffort: ReasoningEffort = aiConfig.reasoningEffort ?? 'auto';
  const currentEffortMeta =
    REASONING_EFFORT_OPTIONS.find((o) => o.id === currentEffort) ??
    REASONING_EFFORT_OPTIONS[0];
  const models = aiConfig.availableModels ?? [];

  const filteredModels = useMemo(() => {
    const kw = search.trim().toLowerCase();
    if (!kw) return models;
    return models.filter((m) => m.toLowerCase().includes(kw));
  }, [models, search]);

  const handleSelectEndpoint = async (endpointId: string) => {
    const nextConfig = switchActiveAiEndpoint(aiConfig, endpointId);
    await db.settings.update('main', { aiConfig: nextConfig });
    setFetchErr(null);
    setSearch('');
    setOpenPanel('none');
  };

  const handleRefreshModels = async () => {
    if (!aiConfig.baseUrl.trim()) {
      setFetchErr('请先去「我的」填写接口地址和 API Key');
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
      setFetchErr((err as Error)?.message || '拉取模型列表失败');
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSelectModel = async (modelId: string) => {
    const trimmed = modelId.trim();
    if (!trimmed) return;
    const nextConfig = patchActiveAiEndpoint(aiConfig, { model: trimmed });
    await db.settings.update('main', { aiConfig: nextConfig });
    setCustomModel('');
    setOpenPanel('none');
  };

  const handleSelectEffort = async (effort: ReasoningEffort) => {
    const nextConfig = patchActiveAiEndpoint(aiConfig, { reasoningEffort: effort });
    await db.settings.update('main', { aiConfig: nextConfig });
  };

  return (
    <div className="relative">
      {/* Minimalist Triple Selector Row: Endpoint + Model + Reasoning Effort */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() =>
            setOpenPanel((p) => (p === 'endpoint' ? 'none' : 'endpoint'))
          }
          title={activeEndpoint ? `当前端口：${activeEndpoint.name}` : '切换 API 端口'}
          className={`inline-flex max-w-[30%] shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
            openPanel === 'endpoint'
              ? 'border-zinc-900 bg-zinc-900 text-white'
              : 'border-black/[0.07] bg-white text-zinc-700'
          }`}
        >
          <PlugZap className={`h-3 w-3 shrink-0 ${openPanel === 'endpoint' ? 'text-white' : 'text-[#0F4C81]'}`} />
          <span className="truncate">
            {activeEndpoint?.name || '端口'}
          </span>
          <ChevronDown
            className={`h-3 w-3 shrink-0 opacity-60 transition ${
              openPanel === 'endpoint' ? 'rotate-180' : ''
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() =>
            setOpenPanel((p) => (p === 'model' ? 'none' : 'model'))
          }
          className={`flex min-w-0 flex-1 items-center justify-between gap-1 rounded-full border px-2.5 py-1 text-left text-[11px] transition ${
            openPanel === 'model'
              ? 'border-zinc-900 bg-zinc-900 text-white'
              : 'border-black/[0.07] bg-white text-zinc-700'
          }`}
        >
          <span className="flex min-w-0 items-center gap-1">
            <Cpu className={`h-3 w-3 shrink-0 ${openPanel === 'model' ? 'text-zinc-300' : 'text-zinc-400'}`} />
            <span className="truncate font-medium">
              {aiConfig.model.trim() || '未选模型'}
            </span>
          </span>
          <ChevronDown
            className={`h-3 w-3 shrink-0 opacity-60 transition ${
              openPanel === 'model' ? 'rotate-180' : ''
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() =>
            setOpenPanel((p) => (p === 'effort' ? 'none' : 'effort'))
          }
          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
            openPanel === 'effort'
              ? 'border-zinc-900 bg-zinc-900 text-white'
              : currentEffort !== 'auto'
                ? 'border-[#0F4C81]/30 bg-[#0F4C81]/8 text-[#0F4C81]'
                : 'border-black/[0.07] bg-white text-zinc-600'
          }`}
        >
          <Brain className="h-3 w-3 shrink-0" />
          {currentEffortMeta.shortLabel}
          <ChevronDown
            className={`h-3 w-3 shrink-0 opacity-60 transition ${
              openPanel === 'effort' ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>

      {/* Floating Endpoint Switcher Panel */}
      {openPanel === 'endpoint' && (
        <div className="absolute inset-x-0 top-full z-40 mt-1.5 space-y-2 rounded-2xl border border-black/[0.08] bg-white p-3 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-zinc-900">
              切换 API 端口{endpoints.length > 0 ? `（${endpoints.length}）` : ''}
            </span>
            <button
              type="button"
              onClick={() => setOpenPanel('none')}
              className="p-0.5 text-zinc-400 hover:text-zinc-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {endpoints.length > 0 ? (
            <div className="max-h-52 divide-y divide-black/[0.05] overflow-y-auto rounded-xl border border-black/[0.06]">
              {endpoints.map((ep) => {
                const selected = ep.id === activeEndpointId;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => void handleSelectEndpoint(ep.id)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition ${
                      selected
                        ? 'bg-[#0F4C81]/[0.05] text-[#0F4C81]'
                        : 'bg-white text-zinc-700 hover:bg-[#F9F9F7]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold">{ep.name}</div>
                      <div className="mt-0.5 truncate text-[10px] text-zinc-400">
                        {ep.baseUrl || '未填地址'}
                        {ep.model ? ` · ${ep.model}` : ''}
                      </div>
                    </div>
                    {selected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[#0F4C81]" />
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl bg-[#F6F6F3] py-3 text-center text-[11px] text-zinc-400">
              尚未添加任何 API 端口，请前往设置页添加
            </div>
          )}

          {onOpenAiSettings && (
            <button
              type="button"
              onClick={() => {
                setOpenPanel('none');
                onOpenAiSettings();
              }}
              className="flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-black/[0.12] bg-[#F9F9F7] py-1.5 text-xs font-semibold text-[#0F4C81]"
            >
              <Plus className="h-3.5 w-3.5" />
              管理 / 新增更多 API 端口
            </button>
          )}
        </div>
      )}

      {/* Floating Model Picker Panel */}
      {openPanel === 'model' && (
        <div className="absolute inset-x-0 top-full z-40 mt-1.5 space-y-2 rounded-2xl border border-black/[0.08] bg-white p-3 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-bold text-zinc-900">
              切换模型{models.length > 0 ? `（${models.length}）` : ''}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={loadingModels}
                onClick={() => void handleRefreshModels()}
                className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81]/8 px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`}
                />
                {loadingModels ? '拉取中...' : '刷新列表'}
              </button>
              <button
                type="button"
                onClick={() => setOpenPanel('none')}
                className="p-0.5 text-zinc-400 hover:text-zinc-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {fetchErr && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
              <span>{fetchErr}</span>
              {onOpenAiSettings && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenPanel('none');
                    onOpenAiSettings();
                  }}
                  className="shrink-0 font-bold underline"
                >
                  去设置
                </button>
              )}
            </div>
          )}

          {models.length > 0 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="筛选模型（如 gemini / deepseek / claude / gpt）"
                className="w-full rounded-xl border border-black/[0.07] bg-[#F9F9F7] py-1.5 pl-8 pr-2.5 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
              />
            </div>
          )}

          {filteredModels.length > 0 ? (
            <div className="max-h-48 space-y-0.5 overflow-y-auto pr-0.5">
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
                ? '点击右上角「刷新列表」拉取可用模型，或在下方手动输入'
                : '没有匹配的模型名称'}
            </div>
          )}

          {/* Manual custom model input */}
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
              placeholder="或输入自定义模型 ID"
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
        </div>
      )}

      {/* Floating Reasoning Effort Slider Panel */}
      {openPanel === 'effort' && (
        <EffortSliderPanel
          currentEffort={currentEffort}
          onSelectEffort={(effort) => void handleSelectEffort(effort)}
          onClose={() => setOpenPanel('none')}
          className="absolute inset-x-0 top-full mt-1.5"
        />
      )}
    </div>
  );
}

export function AiEffortChip({ aiConfig }: { aiConfig: AiConfig }) {
  const [open, setOpen] = useState(false);
  useBackHandler(open, () => {
    setOpen(false);
    return true;
  });

  const currentEffort: ReasoningEffort = aiConfig.reasoningEffort ?? 'auto';
  const currentMeta =
    REASONING_EFFORT_OPTIONS.find((o) => o.id === currentEffort) ??
    REASONING_EFFORT_OPTIONS[0];

  const handleSelect = async (effort: ReasoningEffort) => {
    const nextConfig = patchActiveAiEndpoint(aiConfig, { reasoningEffort: effort });
    await db.settings.update('main', { aiConfig: nextConfig });
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="切换思考强度"
        title={`思考强度：${currentMeta.label}`}
        className={`inline-flex h-8 items-center gap-1 rounded-full px-2 text-xs font-medium transition ${
          currentEffort !== 'auto'
            ? 'bg-[#0F4C81]/10 text-[#0F4C81]'
            : 'text-zinc-500 hover:bg-black/[0.04]'
        }`}
      >
        <Lightbulb className="h-[17px] w-[17px]" />
        {currentEffort !== 'auto' && (
          <span className="text-[10px] font-semibold">{currentMeta.shortLabel}</span>
        )}
      </button>

      {open && (
        <EffortSliderPanel
          currentEffort={currentEffort}
          onSelectEffort={(effort) => void handleSelect(effort)}
          onClose={() => setOpen(false)}
          className="absolute bottom-full left-0 mb-2 w-72 max-w-[82vw]"
        />
      )}
    </div>
  );
}
