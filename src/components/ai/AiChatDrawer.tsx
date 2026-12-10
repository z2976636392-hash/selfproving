import { useMemo, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronRight,
  GraduationCap,
  Search,
  Settings,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiConfig,
  AiPersonaId,
  ChatMessage,
  ChatSession,
} from '../../types/models';
import { AI_PERSONAS } from '../../utils/aiClient';
import { getAiEndpointState } from '../../utils/aiEndpoints';
import { useBackHandler } from '../../utils/backHandler';
import type { AiWorkspaceMode } from '../../pages/AiWorkspacePage';

interface AiChatDrawerProps {
  open: boolean;
  onClose: () => void;
  mode: AiWorkspaceMode;
  activeSessionId: string | null;
  activeTutorPersona: AiPersonaId;
  aiConfig: AiConfig;
  chatSessions: ChatSession[];
  chatMessages: ChatMessage[];
  onNewChat: (targetMode?: AiWorkspaceMode, personaId?: AiPersonaId) => void;
  onSelectSession: (session: ChatSession) => void;
  onDeleteSession: (sessionId: string) => void;
  onOpenAiSettings: () => void;
}

const TUTOR_PERSONAS: AiPersonaId[] = ['math2', 'english2', 'mech', 'planner'];

export function AiChatDrawer({
  open,
  onClose,
  mode,
  activeSessionId,
  activeTutorPersona,
  aiConfig,
  chatSessions,
  chatMessages,
  onNewChat,
  onSelectSession,
  onDeleteSession,
  onOpenAiSettings,
}: AiChatDrawerProps) {
  const [query, setQuery] = useState('');
  const [explainGroupOpen, setExplainGroupOpen] = useState(true);
  const [tutorGroupOpen, setTutorGroupOpen] = useState(true);

  const { activeEndpoint } = useMemo(
    () => getAiEndpointState(aiConfig),
    [aiConfig],
  );

  useBackHandler(open, onClose);

  const messageSearchIndex = useMemo(() => {
    const map = new Map<string, string>();
    for (const msg of chatMessages) {
      const prev = map.get(msg.sessionId) ?? '';
      map.set(msg.sessionId, `${prev} ${msg.content}`.toLowerCase());
    }
    return map;
  }, [chatMessages]);

  const { explainSessions, tutorSessions } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...chatSessions].sort((a, b) => b.updatedAt - a.updatedAt);
    const filtered = q
      ? sorted.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            (messageSearchIndex.get(s.id) ?? '').includes(q),
        )
      : sorted;

    return {
      explainSessions: filtered.filter((s) => s.personaId === 'explain'),
      tutorSessions: filtered.filter((s) => s.personaId !== 'explain'),
    };
  }, [chatSessions, query, messageSearchIndex]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 mx-auto flex w-full max-w-md safe-top safe-bottom"
      role="dialog"
      aria-modal="true"
      aria-label="AI 话题与助手抽屉"
    >
      {/* Left Slide-out Drawer Panel */}
      <aside className="animate-drawer-left flex h-full w-[78%] max-w-[310px] flex-col border-r border-black/[0.06] bg-white shadow-2xl">
        {/* Top Search & New Chat Row */}
        <div className="flex items-center gap-2 px-3.5 pt-3 pb-2.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索话题和消息"
              className="w-full rounded-full bg-[#F6F6F3] py-2 pl-8 pr-7 text-xs text-zinc-800 placeholder:text-zinc-400 outline-none focus:ring-1 focus:ring-[#0F4C81]/30"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-2 text-zinc-400"
                aria-label="清空搜索"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onClose();
            }}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-700 hover:bg-[#F6F6F3] active:scale-95"
            aria-label="新建对话"
            title="新建对话"
          >
            <SquarePen className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Mode Shortcuts + Collapsible Topic Groups */}
        <div className="flex-1 space-y-4 overflow-y-auto px-3 py-2">
          {/* Quick Assistants / Mode Entry */}
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                onNewChat('explain');
                onClose();
              }}
              className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition ${
                mode === 'explain' && !activeSessionId
                  ? 'bg-[#0F4C81]/8 font-semibold text-[#0F4C81]'
                  : 'text-zinc-700 hover:bg-[#F6F6F3]'
              }`}
            >
              <Camera className="h-3.5 w-3.5 shrink-0" />
              <span>拍题讲解 · 多模态</span>
            </button>
            <div className="grid grid-cols-2 gap-1 pt-0.5">
              {TUTOR_PERSONAS.map((pid) => {
                const p = AI_PERSONAS[pid];
                const isSelected =
                  mode === 'tutor' &&
                  activeTutorPersona === pid &&
                  !activeSessionId;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => {
                      onNewChat('tutor', pid);
                      onClose();
                    }}
                    className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-left text-[11px] font-medium transition ${
                      isSelected
                        ? 'bg-zinc-900 font-semibold text-white'
                        : 'bg-[#F6F6F3] text-zinc-600 hover:bg-zinc-200/70'
                    }`}
                  >
                    <GraduationCap className="h-3 w-3 shrink-0 opacity-75" />
                    <span className="truncate">{p.shortName}助教</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Topic Group 1: Explain Sessions */}
          <section className="space-y-1">
            <button
              type="button"
              onClick={() => setExplainGroupOpen((v) => !v)}
              className="flex w-full items-center justify-between px-1 py-1 text-left"
            >
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#0F4C81]/10 text-[10px] font-bold text-[#0F4C81] tabular-nums">
                  {explainSessions.length}
                </span>
                <span className="text-xs font-semibold text-zinc-800">拍题讲解</span>
              </div>
              {explainGroupOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
              )}
            </button>

            {explainGroupOpen && (
              <div className="space-y-0.5 pl-1">
                {explainSessions.length === 0 ? (
                  <div className="px-2 py-2 text-[11px] text-zinc-400">
                    {query ? '无匹配讲解话题' : '暂无讲解记录'}
                  </div>
                ) : (
                  explainSessions.map((sess) => {
                    const active = sess.id === activeSessionId;
                    return (
                      <div
                        key={sess.id}
                        className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 text-xs transition ${
                          active
                            ? 'bg-[#0F4C81]/8 font-semibold text-[#0F4C81]'
                            : 'text-zinc-700 hover:bg-[#F6F6F3]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectSession(sess);
                            onClose();
                          }}
                          className="min-w-0 flex-1 truncate text-left"
                        >
                          {sess.title}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSession(sess.id);
                          }}
                          className="shrink-0 rounded p-1 text-zinc-300 hover:text-rose-500"
                          aria-label={`删除 ${sess.title}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>

          {/* Topic Group 2: Tutor Sessions */}
          <section className="space-y-1">
            <button
              type="button"
              onClick={() => setTutorGroupOpen((v) => !v)}
              className="flex w-full items-center justify-between px-1 py-1 text-left"
            >
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-100 text-[10px] font-bold text-zinc-600 tabular-nums">
                  {tutorSessions.length}
                </span>
                <span className="text-xs font-semibold text-zinc-800">学科助教</span>
              </div>
              {tutorGroupOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
              )}
            </button>

            {tutorGroupOpen && (
              <div className="space-y-0.5 pl-1">
                {tutorSessions.length === 0 ? (
                  <div className="px-2 py-2 text-[11px] text-zinc-400">
                    {query ? '无匹配助教话题' : '暂无助教对话'}
                  </div>
                ) : (
                  tutorSessions.map((sess) => {
                    const active = sess.id === activeSessionId;
                    const pShort = AI_PERSONAS[sess.personaId]?.shortName ?? 'AI';
                    return (
                      <div
                        key={sess.id}
                        className={`flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 text-xs transition ${
                          active
                            ? 'bg-[#0F4C81]/8 font-semibold text-[#0F4C81]'
                            : 'text-zinc-700 hover:bg-[#F6F6F3]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectSession(sess);
                            onClose();
                          }}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          <span className="shrink-0 rounded bg-zinc-100 px-1 py-0.5 text-[9px] font-semibold text-zinc-500">
                            {pShort}
                          </span>
                          <span className="truncate">{sess.title}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSession(sess.id);
                          }}
                          className="shrink-0 rounded p-1 text-zinc-300 hover:text-rose-500"
                          aria-label={`删除 ${sess.title}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>
        </div>

        {/* Drawer Bottom Profile & Settings Bar */}
        <div className="flex items-center justify-between gap-2 border-t border-black/[0.06] px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-bold text-white">
              AI
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-zinc-900">
                {activeEndpoint?.name || '未配置接口'}
              </div>
              <div className="truncate text-[10px] text-zinc-400">
                {aiConfig.model.trim() || '点击右侧配置'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAiSettings();
            }}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-[#F6F6F3] hover:text-zinc-900"
            aria-label="配置 AI 接口"
            title="AI 接口配置"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Right Backdrop Peeking Main View */}
      <div
        className="animate-fade-in flex-1 bg-black/25 backdrop-blur-[1px]"
        onClick={onClose}
      />
    </div>
  );
}
