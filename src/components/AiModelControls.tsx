import { useMemo, useState } from 'react';
import {
  Brain,
  Check,
  ChevronDown,
  Cpu,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import type { AiConfig, ReasoningEffort } from '../types/models';
import { fetchAvailableModels } from '../utils/aiClient';

interface AiModelControlsProps {
  aiConfig: AiConfig;
  onOpenAiSettings?: () => void;
}

export const REASONING_EFFORT_OPTIONS: Array<{
  id: ReasoningEffort;
  label: string;
  shortLabel: string;
  desc: string;
}> = [
  { id: 'auto', label: '默认（自动）', shortLabel: '默认', desc: '按模型默认策略' },
  { id: 'low', label: '低（快速）', shortLabel: '低', desc: '简短思考，响应快' },
  { id: 'medium', label: '中（均衡）', shortLabel: '中', desc: '适合常规解题' },
  { id: 'high', label: '高（深度）', shortLabel: '高', desc: '适合压轴证明/难题' },
];

export function AiModelControls({
  aiConfig,
  onOpenAiSettings,
}: AiModelControlsProps) {
  const [openPanel, setOpenPanel] = useState<'none' | 'model' | 'effort'>('none');
  const [search, setSearch] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [loadingModels, setLoadingModels] = useState(false);
  const [fetchErr, setFetchErr] = useState<string | null>(null);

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

  const updateAiConfig = async (patch: Partial<AiConfig>) => {
    await db.settings.update('main', {
      aiConfig: {
        ...aiConfig,
        ...patch,
      },
    });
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
      await updateAiConfig({
        availableModels: fetched,
        model: aiConfig.model.trim() || fetched[0] || '',
      });
    } catch (err) {
      setFetchErr((err as Error)?.message || '拉取模型列表失败');
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSelectModel = async (modelId: string) => {
    const trimmed = modelId.trim();
    if (!trimmed) return;
    await updateAiConfig({ model: trimmed });
    setCustomModel('');
    setOpenPanel('none');
  };

  const handleSelectEffort = async (effort: ReasoningEffort) => {
    await updateAiConfig({ reasoningEffort: effort });
    setOpenPanel('none');
  };

  return (
    <div className="space-y-2">
      {/* Compact Dual Selector Row */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() =>
            setOpenPanel((p) => (p === 'model' ? 'none' : 'model'))
          }
          className={`flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-xl border px-2.5 py-1.5 text-left text-[11px] transition ${
            openPanel === 'model'
              ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
              : 'border-slate-200/90 bg-white text-slate-700'
          }`}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5 shrink-0 text-[#0F4C81]" />
            <span className="truncate font-semibold">
              {aiConfig.model.trim() || '未选模型'}
            </span>
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition ${
              openPanel === 'model' ? 'rotate-180' : ''
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() =>
            setOpenPanel((p) => (p === 'effort' ? 'none' : 'effort'))
          }
          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
            openPanel === 'effort' || currentEffort !== 'auto'
              ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
              : 'border-slate-200/90 bg-white text-slate-600'
          }`}
        >
          <Brain className="h-3.5 w-3.5 shrink-0" />
          思考：{currentEffortMeta.shortLabel}
          <ChevronDown
            className={`h-3 w-3 shrink-0 opacity-70 transition ${
              openPanel === 'effort' ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>

      {/* Model Picker Dropdown Panel */}
      {openPanel === 'model' && (
        <div className="space-y-2 rounded-2xl border border-sky-200 bg-white p-3 shadow-md">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800">
              切换模型{models.length > 0 ? `（共 ${models.length} 个）` : ''}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={loadingModels}
                onClick={() => void handleRefreshModels()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0F4C81]/10 px-2 py-1 text-[11px] font-semibold text-[#0F4C81] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`}
                />
                {loadingModels ? '拉取中...' : '刷新列表'}
              </button>
              <button
                type="button"
                onClick={() => setOpenPanel('none')}
                className="p-0.5 text-slate-400"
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
                  onClick={onOpenAiSettings}
                  className="shrink-0 font-bold underline"
                >
                  去设置
                </button>
              )}
            </div>
          )}

          {models.length > 0 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="筛选模型（如 gemini / deepseek / claude / gpt）"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
              />
            </div>
          )}

          {filteredModels.length > 0 ? (
            <div className="max-h-48 space-y-1 overflow-y-auto pr-0.5">
              {filteredModels.map((m) => {
                const selected = m === aiConfig.model.trim();
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => void handleSelectModel(m)}
                    className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs transition ${
                      selected
                        ? 'bg-sky-50 font-bold text-[#0F4C81]'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{m}</span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 py-3 text-center text-[11px] text-slate-400">
              {models.length === 0
                ? '点击右上角「刷新列表」自动拉取中转站全部模型，或在下方手动输入'
                : '没有匹配的模型名称'}
            </div>
          )}

          {/* Manual custom model input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSelectModel(customModel);
            }}
            className="flex items-center gap-1.5 border-t border-slate-100 pt-2"
          >
            <input
              type="text"
              value={customModel}
              onChange={(e) => setCustomModel(e.target.value)}
              placeholder="或直接输入自定义模型 ID"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0F4C81]"
            />
            <button
              type="submit"
              disabled={!customModel.trim()}
              className="shrink-0 rounded-xl bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              使用
            </button>
          </form>
        </div>
      )}

      {/* Reasoning Effort Picker Panel */}
      {openPanel === 'effort' && (
        <div className="space-y-2 rounded-2xl border border-indigo-200 bg-white p-3 shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800">
              思考强度（Reasoning Effort）
            </span>
            <button
              type="button"
              onClick={() => setOpenPanel('none')}
              className="p-0.5 text-slate-400"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {REASONING_EFFORT_OPTIONS.map((opt) => {
              const active = opt.id === currentEffort;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void handleSelectEffort(opt.id)}
                  className={`rounded-xl border px-2.5 py-2 text-left transition ${
                    active
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                      : 'border-slate-200 bg-slate-50/70 text-slate-700'
                  }`}
                >
                  <div className="text-xs font-bold">{opt.label}</div>
                  <div className="mt-0.5 text-[10px] opacity-75">{opt.desc}</div>
                </button>
              );
            })}
          </div>
          <p className="text-[10px] text-slate-400">
            选「默认」时不附带参数（兼容全部普通模型）；选低/中/高时发送标准 reasoning_effort 参数，适用于支持思考强度的推理模型。
          </p>
        </div>
      )}
    </div>
  );
}
