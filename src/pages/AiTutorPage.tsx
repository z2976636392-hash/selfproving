import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Camera,
  Copy,
  FileDown,
  GraduationCap,
  Plus,
  RotateCcw,
  Square,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import { getTodayDateKey } from '../db/seedData';
import { AiEffortChip } from '../components/AiModelControls';
import { AiTopBar } from '../components/ai/AiTopBar';
import { MarkdownMath } from '../components/MarkdownMath';
import type {
  AiDraftPayload,
  AiPersonaId,
  AppSettings,
  Chapter,
  ChatMessage,
  ChatSession,
  FocusSession,
  MistakeItem,
  Subject,
} from '../types/models';
import {
  AI_PERSONAS,
  buildProgressContextSummary,
  streamChatCompletion,
  validateAiConfig,
} from '../utils/aiClient';
import {
  captureNativePhoto,
  compressImageToDataUrl,
  exportTextFile,
  isNativePlatform,
} from '../utils/nativeBridge';
import {
  formatConversationAsMarkdown,
  formatSingleNoteAsMarkdown,
} from '../utils/noteExport';
import { useBackHandler } from '../utils/backHandler';
import { createId } from '../utils/stats';

interface AiTutorPageProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  mistakes: MistakeItem[];
  focusSessions: FocusSession[];
  chatSessions: ChatSession[];
  chatMessages: ChatMessage[];
  personaId: AiPersonaId;
  onChangePersonaId: (id: AiPersonaId) => void;
  activeSessionId: string | null;
  onSelectSessionId: (id: string | null) => void;
  pendingDraft: AiDraftPayload | null;
  onConsumeDraft: () => void;
  onOpenDrawer: () => void;
  onToggleMode: () => void;
  onOpenAiSettings: () => void;
}

const PERSONA_ORDER: AiPersonaId[] = ['math2', 'english2', 'mech', 'planner'];

function personaToSubjectId(personaId: AiPersonaId): string {
  if (personaId === 'math2') return 'math2';
  if (personaId === 'english2') return 'english2';
  if (personaId === 'mech') return 'mech-design';
  return 'math2';
}

export function AiTutorPage({
  settings,
  subjects,
  chapters,
  mistakes,
  focusSessions,
  chatSessions,
  chatMessages,
  personaId,
  onChangePersonaId,
  activeSessionId,
  onSelectSessionId,
  pendingDraft,
  onConsumeDraft,
  onOpenDrawer,
  onToggleMode,
  onOpenAiSettings,
}: AiTutorPageProps) {
  const [showPersonaMenu, setShowPersonaMenu] = useState(false);

  useBackHandler(showPersonaMenu, () => {
    setShowPersonaMenu(false);
  });
  const [inputText, setInputText] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | undefined>(undefined);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [streamingReasoning, setStreamingReasoning] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const stickToBottomRef = useRef(true);

  const aiConfigError = validateAiConfig(settings.aiConfig);
  const currentPersona = AI_PERSONAS[personaId];

  const sortedSessions = useMemo(
    () =>
      chatSessions
        .filter((s) => s.personaId !== 'explain')
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [chatSessions],
  );

  const currentMessages = useMemo(
    () =>
      activeSessionId
        ? chatMessages
            .filter((m) => m.sessionId === activeSessionId)
            .sort((a, b) => a.createdAt - b.createdAt)
        : [],
    [chatMessages, activeSessionId],
  );

  useEffect(() => {
    if (!pendingDraft) return;
    onChangePersonaId(pendingDraft.personaId);
    onSelectSessionId(null);
    setInputText(pendingDraft.prompt);
    setAttachedImage(pendingDraft.imageDataUrl);
    onConsumeDraft();
  }, [pendingDraft, onConsumeDraft, onChangePersonaId, onSelectSessionId]);

  useEffect(() => {
    if (stickToBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
    }
  }, [currentMessages.length, streamingContent, isStreaming]);

  const handleChatScroll = () => {
    const el = scrollAreaRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceToBottom < 96;
    setShowScrollBottom(distanceToBottom > 180);
  };

  const scrollToBottom = () => {
    stickToBottomRef.current = true;
    setShowScrollBottom(false);
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2600);
  };

  const handleAttachPhoto = async () => {
    if (isNativePlatform()) {
      const captured = await captureNativePhoto();
      if (captured) setAttachedImage(captured);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setAttachedImage(compressed);
    } catch {
      setErrorMsg('图片读取失败，请更换图片重试');
    } finally {
      e.target.value = '';
    }
  };

  const handleStopStream = () => {
    abortRef.current?.abort();
  };

  const handleSend = async (overridePrompt?: string) => {
    const text = (overridePrompt ?? inputText).trim();
    if ((!text && !attachedImage) || isStreaming) return;
    setErrorMsg(null);

    const validationError = validateAiConfig(settings.aiConfig);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    const now = Date.now();
    let sessionId = activeSessionId;
    if (!sessionId) {
      sessionId = createId('chat');
      const titleSource = text || '图片题目答疑';
      await db.chatSessions.add({
        id: sessionId,
        title: titleSource.slice(0, 22),
        personaId,
        createdAt: now,
        updatedAt: now,
      });
      onSelectSessionId(sessionId);
    } else {
      await db.chatSessions.update(sessionId, { updatedAt: now });
    }

    const userMsg: ChatMessage = {
      id: createId('msg'),
      sessionId,
      role: 'user',
      content: text || '请帮我解析这张题目图片。',
      imageDataUrl: attachedImage,
      createdAt: now,
    };
    await db.chatMessages.add(userMsg);

    const historyForApi = [
      ...currentMessages.map((m) => ({
        role: m.role,
        content: m.content,
        imageDataUrl: m.imageDataUrl,
      })),
      {
        role: userMsg.role,
        content: userMsg.content,
        imageDataUrl: userMsg.imageDataUrl,
      },
    ];

    setInputText('');
    setAttachedImage(undefined);
    stickToBottomRef.current = true;
    setShowScrollBottom(false);
    setIsStreaming(true);
    setStreamingContent('');
    setStreamingReasoning('');

    const controller = new AbortController();
    abortRef.current = controller;

    const todayKey = getTodayDateKey();
    const todayFocusMinutes = focusSessions
      .filter((s) => s.dateKey === todayKey)
      .reduce((sum, s) => sum + s.durationMinutes, 0);

    const contextSummary = settings.aiConfig.includeProgressContext
      ? buildProgressContextSummary({
          settings,
          subjects,
          chapters,
          mistakes,
          todayFocusMinutes,
        })
      : undefined;

    let finalText = '';
    let finalReasoning = '';
    try {
      const result = await streamChatCompletion({
        config: settings.aiConfig,
        personaId,
        history: historyForApi,
        contextSummary,
        signal: controller.signal,
        onDelta: (_delta, acc) => {
          finalText = acc;
          setStreamingContent(acc);
        },
        onReasoningDelta: (_delta, accR) => {
          finalReasoning = accR;
          setStreamingReasoning(accR);
        },
      });
      finalText = result.content || finalText;
      finalReasoning = result.reasoning || finalReasoning;
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setErrorMsg((err as Error)?.message || '请求失败，请检查 AI 接口配置');
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
      if (finalText.trim()) {
        await db.chatMessages.add({
          id: createId('msg'),
          sessionId,
          role: 'assistant',
          content: finalText,
          reasoning: finalReasoning.trim() || undefined,
          createdAt: Date.now(),
        });
        await db.chatSessions.update(sessionId, { updatedAt: Date.now() });
      }
      setStreamingContent('');
      setStreamingReasoning('');
    }
  };

  const handleSaveAsCard = async (content: string) => {
    const firstLine = content.split('\n').find((l) => l.trim().length > 0) ?? 'AI 总结考点';
    const ts = Date.now();
    await db.flashcards.add({
      id: createId('fc'),
      subjectId: personaToSubjectId(personaId),
      category: `AI ${currentPersona.shortName}精选`,
      front: firstLine.replace(/^#+\s*/, '').slice(0, 60),
      back: content.slice(0, 900),
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
      nextReviewAt: ts,
      createdAt: ts,
    });
    showToast('已保存到抽背卡片库');
  };

  const handleSaveAsMistake = async (assistantContent: string, index: number) => {
    const prevUser = [...currentMessages.slice(0, index)]
      .reverse()
      .find((m) => m.role === 'user');
    const ts = Date.now();
    await db.mistakes.add({
      id: createId('mistake'),
      subjectId: personaToSubjectId(personaId),
      title: (prevUser?.content || 'AI 解析错题').slice(0, 32),
      questionText: prevUser?.content || '',
      answerNote: assistantContent,
      imageDataUrl: prevUser?.imageDataUrl,
      errorReason: '思路卡壳',
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
      nextReviewAt: ts,
      createdAt: ts,
    });
    showToast('已收录到错题本');
  };

  const handleRegenerateMessage = async (assistantMsg: ChatMessage, idx: number) => {
    if (isStreaming || !activeSessionId) return;
    const err = validateAiConfig(settings.aiConfig);
    if (err) {
      setErrorMsg(err);
      return;
    }
    const priorMessages = currentMessages.slice(0, idx);
    if (!priorMessages.some((m) => m.role === 'user')) return;

    await db.chatMessages.delete(assistantMsg.id);
    setErrorMsg(null);
    stickToBottomRef.current = true;
    setShowScrollBottom(false);
    setIsStreaming(true);
    setStreamingContent('');
    setStreamingReasoning('');

    const controller = new AbortController();
    abortRef.current = controller;

    const todayKey = getTodayDateKey();
    const todayFocusMinutes = focusSessions
      .filter((s) => s.dateKey === todayKey)
      .reduce((sum, s) => sum + s.durationMinutes, 0);
    const contextSummary = settings.aiConfig.includeProgressContext
      ? buildProgressContextSummary({
          settings,
          subjects,
          chapters,
          mistakes,
          todayFocusMinutes,
        })
      : undefined;

    let finalText = '';
    let finalReasoning = '';
    try {
      const result = await streamChatCompletion({
        config: settings.aiConfig,
        personaId,
        history: priorMessages.map((m) => ({
          role: m.role,
          content: m.content,
          imageDataUrl: m.imageDataUrl,
        })),
        contextSummary,
        signal: controller.signal,
        onDelta: (_delta, acc) => {
          finalText = acc;
          setStreamingContent(acc);
        },
        onReasoningDelta: (_delta, accR) => {
          finalReasoning = accR;
          setStreamingReasoning(accR);
        },
      });
      finalText = result.content || finalText;
      finalReasoning = result.reasoning || finalReasoning;
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') {
        setErrorMsg((e as Error)?.message || '重新生成失败，请检查 AI 接口配置');
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
      if (finalText.trim()) {
        await db.chatMessages.add({
          id: createId('msg'),
          sessionId: activeSessionId,
          role: 'assistant',
          content: finalText,
          reasoning: finalReasoning.trim() || undefined,
          createdAt: Date.now(),
        });
        await db.chatSessions.update(activeSessionId, { updatedAt: Date.now() });
      }
      setStreamingContent('');
      setStreamingReasoning('');
    }
  };

  const handleExportSessionNote = async () => {
    if (currentMessages.length === 0) return;
    const activeSess = sortedSessions.find((s) => s.id === activeSessionId);
    const title = activeSess?.title || `${currentPersona.name}笔记`;
    const md = formatConversationAsMarkdown({
      title,
      sectionLabel: `AI 考研助教 · ${currentPersona.name}`,
      messages: currentMessages,
    });
    const res = await exportTextFile(
      `${title.replace(/[\\/:*?"<>|]/g, '_')}-${getTodayDateKey()}.md`,
      md,
      'text/markdown;charset=utf-8',
      '导出 AI 助教笔记',
    );
    showToast(res.method === 'share' ? '已调起分享导出 Markdown 笔记' : '已下载 Markdown 笔记');
  };

  const handleExportSingleNote = async (msg: ChatMessage, idx: number) => {
    const prevUser = [...currentMessages.slice(0, idx)]
      .reverse()
      .find((m) => m.role === 'user');
    const firstLine =
      msg.content.split('\n').find((l) => l.trim().length > 0)?.replace(/^#+\s*/, '') ||
      'AI助教笔记';
    const md = formatSingleNoteAsMarkdown({
      title: firstLine.slice(0, 36),
      question: prevUser?.content,
      reasoning: msg.reasoning,
      content: msg.content,
    });
    const res = await exportTextFile(
      `助教笔记-${getTodayDateKey()}.md`,
      md,
      'text/markdown;charset=utf-8',
      '导出单条助教笔记',
    );
    showToast(res.method === 'share' ? '已调起分享导出笔记' : '已下载单条笔记');
  };

  const hasConversation = currentMessages.length > 0 || isStreaming;
  const activeSession = sortedSessions.find((s) => s.id === activeSessionId);

  const handleNewChat = () => {
    onSelectSessionId(null);
    setErrorMsg(null);
    setShowScrollBottom(false);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AiTopBar
        title={activeSession?.title || `新对话 · ${currentPersona.shortName}助教`}
        mode="tutor"
        aiConfig={settings.aiConfig}
        hasMessages={currentMessages.length > 0}
        onOpenDrawer={onOpenDrawer}
        onToggleMode={onToggleMode}
        onNewChat={handleNewChat}
        onExportNote={() => void handleExportSessionNote()}
        onOpenAiSettings={onOpenAiSettings}
      />

      {/* Scrollable Chat Messages Area */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollAreaRef}
          onScroll={handleChatScroll}
          className="flex h-full flex-col overflow-y-auto overscroll-contain py-3"
        >
        {aiConfigError && (
          <button
            type="button"
            onClick={onOpenAiSettings}
            className="apple-card mb-3 flex w-full shrink-0 items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-left transition active:scale-[0.99]"
          >
            <span className="flex min-w-0 items-center gap-2 text-xs text-zinc-700">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              <span className="truncate font-medium">尚未填写 AI 接口与 Key</span>
            </span>
            <span className="shrink-0 rounded-full bg-zinc-900 px-2.5 py-0.5 text-[10px] font-semibold text-white">
              去配置
            </span>
          </button>
        )}

        {currentMessages.length === 0 && !isStreaming ? (
          <div className="my-auto space-y-5 px-2 py-6 text-center">
            <div>
              <div className="text-base font-bold tracking-tight text-zinc-900">
                {currentPersona.name}
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                {currentPersona.description}
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-1.5">
              {currentPersona.quickPrompts.slice(0, 3).map((qp, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    if (aiConfigError) {
                      setInputText(qp);
                    } else {
                      void handleSend(qp);
                    }
                  }}
                  className="apple-card max-w-full truncate rounded-full px-3 py-1.5 text-[11px] text-zinc-600 transition active:scale-95"
                >
                  {qp}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {currentMessages.map((msg, idx) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`min-w-0 max-w-[92%] overflow-x-hidden px-3.5 py-2.5 ${
                    msg.role === 'user'
                      ? 'rounded-2xl rounded-br-sm bg-zinc-900 text-white'
                      : 'apple-card rounded-2xl rounded-bl-sm text-zinc-900'
                  }`}
                >
                  {msg.imageDataUrl && (
                    <img
                      src={msg.imageDataUrl}
                      alt="提问附图"
                      className="mb-2 max-h-44 rounded-xl object-contain"
                    />
                  )}
                  {msg.role === 'user' ? (
                    <div className="whitespace-pre-wrap text-xs leading-relaxed">
                      {msg.content}
                    </div>
                  ) : (
                    <>
                      {msg.reasoning && (
                        <details className="mb-2 rounded-xl bg-[#F6F6F3] px-2.5 py-1.5 text-[11px] text-zinc-600">
                          <summary className="cursor-pointer font-semibold text-zinc-700">
                            查看思考过程（{msg.reasoning.length} 字）
                          </summary>
                          <div className="mt-1.5 whitespace-pre-wrap border-t border-black/[0.06] pt-1.5 text-[11px] leading-relaxed text-zinc-500">
                            {msg.reasoning}
                          </div>
                        </details>
                      )}
                      <MarkdownMath content={msg.content} className="text-xs" />
                      <div className="mt-2.5 flex flex-wrap items-center gap-2.5 border-t border-black/[0.05] pt-2 text-[11px] text-zinc-400">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(msg.content);
                            showToast('已复制回复内容');
                          }}
                          className="inline-flex items-center gap-1 hover:text-[#0F4C81]"
                        >
                          <Copy className="h-3 w-3" />
                          复制
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExportSingleNote(msg, idx)}
                          className="inline-flex items-center gap-1 hover:text-[#0F4C81]"
                        >
                          <FileDown className="h-3 w-3" />
                          导出.md
                        </button>
                        <button
                          type="button"
                          disabled={isStreaming}
                          onClick={() => void handleRegenerateMessage(msg, idx)}
                          className="inline-flex items-center gap-1 hover:text-[#0F4C81] disabled:opacity-40"
                        >
                          <RotateCcw className="h-3 w-3" />
                          重答
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveAsMistake(msg.content, idx)}
                          className="inline-flex items-center gap-1 hover:text-[#0F4C81]"
                        >
                          <BookmarkPlus className="h-3 w-3" />
                          存为错题
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveAsCard(msg.content)}
                          className="inline-flex items-center gap-1 hover:text-[#0F4C81]"
                        >
                          <BookmarkPlus className="h-3 w-3" />
                          存为卡片
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            ))}

            {isStreaming && (
              <div className="flex justify-start">
                <div className="apple-card min-w-0 max-w-[92%] overflow-x-hidden rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-zinc-900">
                  {streamingReasoning && (
                    <div className="mb-2 rounded-xl bg-[#F6F6F3] px-2.5 py-1.5 text-[11px] text-zinc-600">
                      <div className="font-semibold text-zinc-700">深度思考中...</div>
                      <div className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap text-zinc-500">
                        {streamingReasoning}
                      </div>
                    </div>
                  )}
                  {streamingContent ? (
                    <MarkdownMath content={streamingContent} className="text-xs" />
                  ) : (
                    <span className="text-xs text-zinc-400">
                      {streamingReasoning ? '整理最终回答...' : '思考推导中...'}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            {errorMsg}
          </div>
        )}

        {toastMsg && (
          <div className="rounded-xl bg-zinc-900 px-3 py-1.5 text-center text-xs text-white">
            {toastMsg}
          </div>
        )}
        <div ref={bottomRef} />
        </div>

        {showScrollBottom && hasConversation && (
          <button
            type="button"
            onClick={scrollToBottom}
            aria-label="回到底部"
            className="apple-card absolute bottom-3 right-1 z-20 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold text-[#0F4C81] shadow-md active:scale-95"
          >
            <ArrowDown className="h-3.5 w-3.5" />
            回到底部
          </button>
        )}
      </div>

      {/* Pinned Cherry-Style Rounded Bottom Composer Bar */}
      <div className="relative shrink-0 pt-2 pb-1">
        {showPersonaMenu && (
          <div className="absolute inset-x-0 bottom-full z-40 mb-2 space-y-2 rounded-2xl border border-black/[0.08] bg-white p-3 shadow-lg">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-900">切换学科助教</span>
              <button
                type="button"
                onClick={() => setShowPersonaMenu(false)}
                className="p-0.5 text-zinc-400"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {PERSONA_ORDER.map((pid) => {
                const p = AI_PERSONAS[pid];
                const active = pid === personaId;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => {
                      onChangePersonaId(pid);
                      onSelectSessionId(null);
                      setShowScrollBottom(false);
                      setShowPersonaMenu(false);
                    }}
                    className={`rounded-xl border px-3 py-2 text-left transition ${
                      active
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-black/[0.06] bg-[#F9F9F7] text-zinc-700'
                    }`}
                  >
                    <div className="text-xs font-semibold">{p.name}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="rounded-[24px] border border-black/[0.08] bg-white px-3.5 pt-2.5 pb-2 shadow-xs">
          {attachedImage && (
            <div className="relative mb-2 inline-block">
              <img
                src={attachedImage}
                alt="待发送图片"
                className="h-16 rounded-xl border border-black/[0.08] object-cover"
              />
              <button
                type="button"
                onClick={() => setAttachedImage(undefined)}
                className="absolute -right-1.5 -top-1.5 rounded-full bg-zinc-900 p-0.5 text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />

          <textarea
            rows={2}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={`向${currentPersona.shortName}助教提问...`}
            className="max-h-28 w-full resize-none bg-transparent text-xs leading-relaxed text-zinc-900 placeholder:text-zinc-400 outline-none"
          />

          <div className="mt-1 flex items-center justify-between gap-2">
            {/* Left Minimalist Icon Row */}
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setShowPersonaMenu((v) => !v)}
                className={`inline-flex h-8 items-center gap-1 rounded-full px-2 text-[11px] font-semibold transition ${
                  showPersonaMenu
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-600 hover:bg-black/[0.04]'
                }`}
                aria-label="切换学科助教"
              >
                <GraduationCap className="h-3.5 w-3.5" />
                <span>{currentPersona.shortName}</span>
              </button>

              <AiEffortChip aiConfig={settings.aiConfig} />

              <button
                type="button"
                onClick={handleAttachPhoto}
                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-black/[0.04] hover:text-[#0F4C81]"
                aria-label="附带题目图片"
                title="附带题目图片"
              >
                <Camera className="h-[17px] w-[17px]" />
              </button>
            </div>

            {/* Right Actions (+ & circular ↑ send) */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleAttachPhoto}
                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-black/[0.04]"
                aria-label="添加图片"
                title="添加图片"
              >
                <Plus className="h-[18px] w-[18px]" />
              </button>

              {isStreaming ? (
                <button
                  type="button"
                  onClick={handleStopStream}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-500 text-white active:scale-95"
                  aria-label="停止生成"
                >
                  <Square className="h-3 w-3 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={!inputText.trim() && !attachedImage}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-900 text-white transition active:scale-95 disabled:bg-zinc-200 disabled:text-zinc-400"
                  aria-label="发送消息"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
