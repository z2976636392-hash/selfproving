import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { AiStreamStage } from '../../utils/aiClient';

interface ThinkingProgressCardProps {
  reasoning: string;
  isStreaming?: boolean;
  stage?: AiStreamStage | null;
  hasContent?: boolean;
  startedAt?: number | null;
}

export function ThinkingProgressCard({
  reasoning,
  isStreaming = false,
  stage = null,
  hasContent = false,
  startedAt = null,
}: ThinkingProgressCardProps) {
  const [expanded, setExpanded] = useState<boolean>(isStreaming && !hasContent);
  const userToggledRef = useRef(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const thinkingSecondsRef = useRef<number | null>(null);
  const reasoningScrollRef = useRef<HTMLDivElement | null>(null);

  // 实时秒表：仅在流式未进入正文输出阶段时持续跳动，正文开始后定格思考耗时
  useEffect(() => {
    if (!isStreaming) {
      return;
    }
    const baseTime = startedAt ?? Date.now();
    const updateTick = () => {
      const sec = Math.max(0, (Date.now() - baseTime) / 1000);
      setElapsedSec(sec);
      if (!hasContent) {
        thinkingSecondsRef.current = sec;
      }
    };
    updateTick();
    if (hasContent) {
      return;
    }
    const timer = window.setInterval(updateTick, 100);
    return () => window.clearInterval(timer);
  }, [isStreaming, startedAt, hasContent]);

  // 正文开始输出后自动折叠为摘要条（除非用户已手动点击过展开）
  useEffect(() => {
    if (!isStreaming) return;
    if (hasContent && !userToggledRef.current) {
      setExpanded(false);
    } else if (!hasContent && Boolean(reasoning) && !userToggledRef.current) {
      setExpanded(true);
    }
  }, [isStreaming, hasContent, reasoning]);

  // 思考期间自动平滑滚到底部，随时展示最新一行思维链
  useEffect(() => {
    if (!isStreaming || !expanded || !reasoningScrollRef.current) return;
    const el = reasoningScrollRef.current;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: 'smooth',
    });
  }, [reasoning, isStreaming, expanded]);

  const charCount = reasoning.trim().length;
  const displaySec = (thinkingSecondsRef.current ?? elapsedSec).toFixed(1);

  // 历史消息态（非流式）
  if (!isStreaming) {
    if (!charCount) return null;
    return (
      <div className="mb-2.5 rounded-xl border border-black/[0.06] bg-[#F6F6F3] transition-colors">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11px] text-zinc-600 transition active:opacity-75"
        >
          <span className="flex items-center gap-1.5 font-medium text-zinc-700">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0F4C81]/70" />
            <span>思考过程 · {charCount} 字</span>
          </span>
          <span className="inline-flex items-center gap-0.5 text-[10px] text-zinc-400">
            {expanded ? '收起' : '展开'}
            {expanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </span>
        </button>
        {expanded && (
          <div className="max-h-56 overflow-y-auto border-t border-black/[0.05] px-3 py-2 text-[11px] leading-relaxed text-zinc-500 whitespace-pre-wrap">
            {reasoning}
          </div>
        )}
      </div>
    );
  }

  // 流式态：正文已开始输出
  if (hasContent) {
    if (!charCount) return null;
    return (
      <div className="mb-2.5 rounded-xl border border-black/[0.06] bg-[#F6F6F3] transition-all">
        <button
          type="button"
          onClick={() => {
            userToggledRef.current = true;
            setExpanded((prev) => !prev);
          }}
          className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[11px] text-zinc-600 transition active:opacity-75"
        >
          <span className="flex items-center gap-1.5 font-medium text-zinc-700">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0F4C81]" />
            <span>
              已深度思考 {displaySec}s · {charCount} 字
            </span>
          </span>
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          )}
        </button>
        {expanded && (
          <div
            ref={reasoningScrollRef}
            className="max-h-40 overflow-y-auto border-t border-black/[0.05] px-3 py-2 text-[11px] leading-relaxed text-zinc-500 whitespace-pre-wrap"
          >
            {reasoning}
          </div>
        )}
      </div>
    );
  }

  // 流式态：等待连接 / 非流式降级 / 深度思考中
  let statusTitle = `连接模型中… · ${displaySec}s`;
  if (stage === 'fallback_non_stream') {
    statusTitle = `当前接口不支持流式，等待完整返回 · ${displaySec}s`;
  } else if (stage === 'thinking' || charCount > 0) {
    statusTitle = `深度思考中 · ${displaySec}s${charCount > 0 ? ` · ${charCount} 字` : ''}`;
  }

  return (
    <div className="mb-2 rounded-xl border border-[#0F4C81]/15 bg-[#F6F6F3] px-3 py-2 text-[11px] text-zinc-700">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0F4C81]/50" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#0F4C81]" />
          </span>
          <span className="truncate font-medium text-zinc-800">{statusTitle}</span>
        </div>
        {charCount > 0 && (
          <button
            type="button"
            onClick={() => {
              userToggledRef.current = true;
              setExpanded((prev) => !prev);
            }}
            className="inline-flex shrink-0 items-center gap-0.5 text-[10px] text-zinc-400 hover:text-[#0F4C81]"
          >
            {expanded ? '收起' : '展开'}
            {expanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </button>
        )}
      </div>
      {expanded && charCount > 0 && (
        <div
          ref={reasoningScrollRef}
          className="mt-2 max-h-36 overflow-y-auto border-t border-black/[0.05] pt-2 text-[11px] leading-relaxed text-zinc-500 whitespace-pre-wrap"
        >
          {reasoning}
        </div>
      )}
    </div>
  );
}
