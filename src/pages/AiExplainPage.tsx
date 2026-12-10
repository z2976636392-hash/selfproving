import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowDown,
  BookmarkPlus,
  Camera,
  Copy,
  FileDown,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  RotateCcw,
  Send,
  Settings,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import { getTodayDateKey } from '../db/seedData';
import { AiModelControls } from '../components/AiModelControls';
import { MarkdownMath } from '../components/MarkdownMath';
import {
  ERROR_REASONS,
  type AppSettings,
  type Chapter,
  type ChatMessage,
  type ChatSession,
  type ErrorReason,
  type ExplainDraftPayload,
  type ExplainMode,
  type FileAttachment,
  type FocusSession,
  type MistakeItem,
  type Subject,
} from '../types/models';
import {
  AI_PERSONAS,
  buildExplainSystemPrompt,
  buildProgressContextSummary,
  streamChatCompletion,
  validateAiConfig,
} from '../utils/aiClient';
import {
  ACCEPTED_UPLOAD_TYPES,
  formatFileSize,
  parseUploadedFile,
} from '../utils/fileParser';
import {
  captureNativePhoto,
  exportTextFile,
  isNativePlatform,
} from '../utils/nativeBridge';
import {
  formatConversationAsMarkdown,
  formatSingleNoteAsMarkdown,
} from '../utils/noteExport';
import { createId } from '../utils/stats';

interface AiExplainPageProps {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  mistakes: MistakeItem[];
  focusSessions: FocusSession[];
  chatSessions: ChatSession[];
  chatMessages: ChatMessage[];
  pendingDraft?: ExplainDraftPayload | null;
  onConsumeDraft?: () => void;
  onOpenAiSettings: () => void;
  modeSwitcher?: ReactNode;
}

const EXPLAIN_MODES: Array<{ id: ExplainMode; label: string; desc: string }> = [
  { id: 'step-by-step', label: '分步详讲', desc: '考点→步骤' },
  { id: 'hint', label: '启发提示', desc: '只给思路' },
  { id: 'practice', label: '举一反三', desc: '附变式题' },
];

export function AiExplainPage({
  settings,
  subjects,
  chapters,
  mistakes,
  focusSessions,
  chatSessions,
  chatMessages,
  pendingDraft,
  onConsumeDraft,
  onOpenAiSettings,
  modeSwitcher,
}: AiExplainPageProps) {
  const enabledSubjects = useMemo(
    () => subjects.filter((s) => s.enabled).sort((a, b) => a.order - b.order),
    [subjects],
  );

  const [subjectId, setSubjectId] = useState<string>(
    enabledSubjects[0]?.id ?? 'math2',
  );
  const [explainMode, setExplainMode] = useState<ExplainMode>('step-by-step');
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<FileAttachment[]>([]);
  const [isParsingFile, setIsParsingFile] = useState(false);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [streamingReasoning, setStreamingReasoning] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [lastSavedMistakeId, setLastSavedMistakeId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const stickToBottomRef = useRef(true);

  const aiConfigError = validateAiConfig(settings.aiConfig);
  const currentSubject = enabledSubjects.find((s) => s.id === subjectId);

  const explainSessions = useMemo(
    () =>
      chatSessions
        .filter((s) => s.personaId === 'explain')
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
    if (
      enabledSubjects.length > 0 &&
      !enabledSubjects.some((s) => s.id === subjectId)
    ) {
      setSubjectId(enabledSubjects[0].id);
    }
  }, [enabledSubjects, subjectId]);

  useEffect(() => {
    if (!pendingDraft) return;
    if (pendingDraft.subjectId && enabledSubjects.some((s) => s.id === pendingDraft.subjectId)) {
      setSubjectId(pendingDraft.subjectId);
    }
    if (pendingDraft.mode) {
      setExplainMode(pendingDraft.mode);
    }
    setActiveSessionId(null);
    setInputText(pendingDraft.prompt);
    setPendingAttachments(
      pendingDraft.imageDataUrl
        ? [
            {
              id: createId('att'),
              name: '错题原图.jpg',
              mimeType: 'image/jpeg',
              size: Math.round((pendingDraft.imageDataUrl.length * 3) / 4),
              kind: 'image',
              dataUrl: pendingDraft.imageDataUrl,
            },
          ]
        : [],
    );
    setErrorMsg(null);
    onConsumeDraft?.();
  }, [pendingDraft, enabledSubjects, onConsumeDraft]);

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

  const handleTakePhoto = async () => {
    setErrorMsg(null);
    if (isNativePlatform()) {
      const dataUrl = await captureNativePhoto('camera');
      if (dataUrl) {
        setPendingAttachments((prev) => [
          ...prev,
          {
            id: createId('att'),
            name: `拍题照片-${new Date().toTimeString().slice(0, 5).replace(':', '')}.jpg`,
            mimeType: 'image/jpeg',
            size: Math.round((dataUrl.length * 3) / 4),
            kind: 'image',
            dataUrl,
          },
        ]);
      }
      return;
    }
    cameraInputRef.current?.click();
  };

  const handlePickGallery = async () => {
    setErrorMsg(null);
    if (isNativePlatform()) {
      const dataUrl = await captureNativePhoto('photos');
      if (dataUrl) {
        setPendingAttachments((prev) => [
          ...prev,
          {
            id: createId('att'),
            name: `相册题目-${new Date().toTimeString().slice(0, 5).replace(':', '')}.jpg`,
            mimeType: 'image/jpeg',
            size: Math.round((dataUrl.length * 3) / 4),
            kind: 'image',
            dataUrl,
          },
        ]);
      }
      return;
    }
    galleryInputRef.current?.click();
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    setIsParsingFile(true);
    const added: FileAttachment[] = [];
    const errors: string[] = [];

    for (const file of Array.from(files)) {
      try {
        const parsed = await parseUploadedFile(file);
        added.push(parsed);
      } catch (err) {
        errors.push((err as Error)?.message || `解析「${file.name}」失败`);
      }
    }

    if (added.length > 0) {
      setPendingAttachments((prev) => [...prev, ...added]);
    }
    if (errors.length > 0) {
      setErrorMsg(errors.join('；'));
    }
    setIsParsingFile(false);
  };

  const handleRemoveAttachment = (attId: string) => {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== attId));
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? inputText).trim();
    if ((!text && pendingAttachments.length === 0) || isStreaming || isParsingFile) {
      return;
    }
    setErrorMsg(null);

    const validationError = validateAiConfig(settings.aiConfig);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    const now = Date.now();
    let sessionId = activeSessionId;
    if (!sessionId) {
      sessionId = createId('explain');
      const firstAttachmentName = pendingAttachments[0]?.name;
      const titleSource =
        text || (firstAttachmentName ? `讲解：${firstAttachmentName}` : '拍题讲解');
      await db.chatSessions.add({
        id: sessionId,
        title: titleSource.slice(0, 24),
        personaId: 'explain',
        createdAt: now,
        updatedAt: now,
      });
      setActiveSessionId(sessionId);
    } else {
      await db.chatSessions.update(sessionId, { updatedAt: now });
    }

    const attachmentsToSend = [...pendingAttachments];
    const firstImage = attachmentsToSend.find((a) => a.kind === 'image')?.dataUrl;
    const defaultPrompt = attachmentsToSend.some((a) => a.kind === 'document')
      ? '请帮我梳理并详细讲解我上传的这份文件内容。'
      : '请帮我详细讲解图片里的这道题。';

    const userMsg: ChatMessage = {
      id: createId('msg'),
      sessionId,
      role: 'user',
      content: text || defaultPrompt,
      imageDataUrl: firstImage,
      attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
      createdAt: now,
    };
    await db.chatMessages.add(userMsg);

    const historyForApi = [
      ...currentMessages.map((m) => ({
        role: m.role,
        content: m.content,
        imageDataUrl: m.imageDataUrl,
        attachments: m.attachments,
      })),
      {
        role: userMsg.role,
        content: userMsg.content,
        imageDataUrl: userMsg.imageDataUrl,
        attachments: userMsg.attachments,
      },
    ];

    setInputText('');
    setPendingAttachments([]);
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

    const customSystemPrompt = buildExplainSystemPrompt({
      subjectLabel: currentSubject?.name ?? '考研综合',
      mode: explainMode,
    });

    let finalText = '';
    let finalReasoning = '';
    try {
      const result = await streamChatCompletion({
        config: settings.aiConfig,
        personaId: 'explain',
        history: historyForApi,
        contextSummary,
        customSystemPrompt,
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
        setErrorMsg((err as Error)?.message || '请求失败，请检查 AI 接口与网络');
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

  const handleSaveAsMistake = async (assistantContent: string, index: number) => {
    const prevUser = [...currentMessages.slice(0, index)]
      .reverse()
      .find((m) => m.role === 'user');
    const firstImg =
      prevUser?.imageDataUrl ||
      prevUser?.attachments?.find((a) => a.kind === 'image')?.dataUrl;
    const ts = Date.now();
    const newId = createId('mistake');
    await db.mistakes.add({
      id: newId,
      subjectId,
      title: (prevUser?.content || 'AI 讲解收录错题').slice(0, 32),
      questionText: prevUser?.content || '',
      answerNote: assistantContent,
      imageDataUrl: firstImg,
      errorReason: '思路卡壳',
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
      nextReviewAt: ts,
      createdAt: ts,
    });
    setLastSavedMistakeId(newId);
    showToast('已连同题图收录到错题本（可点击下方修改错因）');
  };

  const handleUpdateSavedMistakeReason = async (reason: ErrorReason) => {
    if (!lastSavedMistakeId) return;
    await db.mistakes.update(lastSavedMistakeId, { errorReason: reason });
    setLastSavedMistakeId(null);
    showToast(`错因已更新为「${reason}」`);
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
    const customSystemPrompt = buildExplainSystemPrompt({
      subjectLabel: currentSubject?.name ?? '考研综合',
      mode: explainMode,
    });

    let finalText = '';
    let finalReasoning = '';
    try {
      const result = await streamChatCompletion({
        config: settings.aiConfig,
        personaId: 'explain',
        history: priorMessages.map((m) => ({
          role: m.role,
          content: m.content,
          imageDataUrl: m.imageDataUrl,
          attachments: m.attachments,
        })),
        contextSummary,
        customSystemPrompt,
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
        setErrorMsg((e as Error)?.message || '重新生成失败，请检查网络与接口');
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
    const activeSess = explainSessions.find((s) => s.id === activeSessionId);
    const title = activeSess?.title || `AI讲解-${currentSubject?.shortName ?? '考研'}`;
    const md = formatConversationAsMarkdown({
      title,
      sectionLabel: `AI 讲解 · ${currentSubject?.name ?? '考研综合'}`,
      messages: currentMessages,
    });
    const res = await exportTextFile(
      `${title.replace(/[\\/:*?"<>|]/g, '_')}-${getTodayDateKey()}.md`,
      md,
      'text/markdown;charset=utf-8',
      '导出 AI 讲解笔记',
    );
    showToast(res.method === 'share' ? '已调起分享导出 Markdown 笔记' : '已下载 Markdown 笔记');
  };

  const handleExportSingleNote = async (msg: ChatMessage, idx: number) => {
    const prevUser = [...currentMessages.slice(0, idx)]
      .reverse()
      .find((m) => m.role === 'user');
    const firstLine =
      msg.content.split('\n').find((l) => l.trim().length > 0)?.replace(/^#+\s*/, '') ||
      'AI讲解笔记';
    const md = formatSingleNoteAsMarkdown({
      title: firstLine.slice(0, 36),
      question: prevUser?.content,
      reasoning: msg.reasoning,
      content: msg.content,
    });
    const res = await exportTextFile(
      `讲解笔记-${getTodayDateKey()}.md`,
      md,
      'text/markdown;charset=utf-8',
      '导出单条讲解笔记',
    );
    showToast(res.method === 'share' ? '已调起分享导出笔记' : '已下载单条笔记');
  };

  const handleSaveAsCard = async (content: string) => {
    const firstLine =
      content.split('\n').find((l) => l.trim().length > 0) ?? 'AI 讲解考点';
    const ts = Date.now();
    await db.flashcards.add({
      id: createId('fc'),
      subjectId,
      category: `AI讲解·${currentSubject?.shortName ?? '考点'}`,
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

  const handleDeleteSession = async (sessionId: string) => {
    await db.transaction('rw', [db.chatSessions, db.chatMessages], async () => {
      await db.chatMessages.where('sessionId').equals(sessionId).delete();
      await db.chatSessions.delete(sessionId);
    });
    if (activeSessionId === sessionId) {
      setActiveSessionId(null);
    }
  };

  const hasConversation = currentMessages.length > 0 || isStreaming;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Minimalist Persistent Header */}
      <header className="relative z-30 shrink-0 space-y-2 border-b border-black/[0.06] bg-[#F6F6F3] pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            {modeSwitcher ?? (
              <h1 className="text-sm font-bold text-zinc-900">拍题讲解</h1>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {currentMessages.length > 0 && (
              <button
                type="button"
                onClick={() => void handleExportSessionNote()}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-black/[0.07] bg-white px-2 py-1 text-[11px] font-medium text-zinc-600"
                title="导出整段对话为 Markdown 笔记"
              >
                <FileDown className="h-3.5 w-3.5" />
                笔记
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-black/[0.07] bg-white px-2 py-1 text-[11px] font-medium text-zinc-600"
            >
              <History className="h-3.5 w-3.5" />
              记录
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSessionId(null);
                setPendingAttachments([]);
                setErrorMsg(null);
                setShowScrollBottom(false);
              }}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-white"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              新题
            </button>
          </div>
        </div>

        {/* Single-Row Combined Subject + Explain Mode Bar */}
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
          {enabledSubjects.map((s) => {
            const active = s.id === subjectId;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSubjectId(s.id)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  active
                    ? 'bg-zinc-900 text-white'
                    : 'bg-white text-zinc-600 ring-1 ring-black/[0.07]'
                }`}
              >
                {s.shortName}
              </button>
            );
          })}
          <span className="mx-0.5 h-3.5 w-px shrink-0 bg-zinc-300" />
          {EXPLAIN_MODES.map((m) => {
            const active = m.id === explainMode;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setExplainMode(m.id)}
                title={m.desc}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  active
                    ? 'bg-[#0F4C81] text-white'
                    : 'bg-white text-zinc-600 ring-1 ring-black/[0.07]'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <AiModelControls
          aiConfig={settings.aiConfig}
          onOpenAiSettings={onOpenAiSettings}
        />

        {/* Unconfigured API Banner */}
        {aiConfigError && (
          <button
            type="button"
            onClick={onOpenAiSettings}
            className="apple-card flex w-full items-center justify-between gap-2 rounded-2xl px-3 py-2 text-left transition active:scale-[0.99]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-500" />
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-zinc-900">
                  尚未填写 AI 接口与 Key
                </div>
                <div className="truncate text-[10px] text-zinc-400">
                  点击前往「我的 → AI 助教接口」填入配置
                </div>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-zinc-900 px-2.5 py-1 text-[10px] font-semibold text-white">
              <Settings className="h-3 w-3" />
              去配置
            </span>
          </button>
        )}

        {/* Floating History Drawer */}
        {showHistory && (
          <div className="absolute inset-x-0 top-full z-40 mt-1.5 space-y-2 rounded-2xl border border-black/[0.08] bg-white p-3 shadow-lg">
            <div className="flex items-center justify-between text-xs font-bold text-zinc-900">
              <span>AI 讲解历史（{explainSessions.length}）</span>
              <button type="button" onClick={() => setShowHistory(false)}>
                <X className="h-4 w-4 text-zinc-400" />
              </button>
            </div>
            {explainSessions.length === 0 ? (
              <div className="rounded-xl bg-[#F6F6F3] py-3 text-center text-xs text-zinc-400">
                暂无讲解记录
              </div>
            ) : (
              <div className="max-h-52 divide-y divide-black/[0.04] overflow-y-auto rounded-xl border border-black/[0.05]">
                {explainSessions.map((sess) => (
                  <div
                    key={sess.id}
                    className={`flex items-center justify-between px-2.5 py-2 text-xs ${
                      sess.id === activeSessionId
                        ? 'bg-[#0F4C81]/[0.06] font-semibold text-[#0F4C81]'
                        : 'bg-white text-zinc-700 hover:bg-[#F9F9F7]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSessionId(sess.id);
                        setShowHistory(false);
                        stickToBottomRef.current = true;
                      }}
                      className="min-w-0 flex-1 truncate text-left"
                    >
                      {sess.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSession(sess.id)}
                      className="p-1 text-zinc-300 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </header>

      {/* Scrollable Conversation Area */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollAreaRef}
          onScroll={handleChatScroll}
          className="h-full space-y-3 overflow-y-auto overscroll-contain py-3"
        >
        {currentMessages.length === 0 && !isStreaming ? (
          <div className="space-y-4 pt-2">
            {/* Editorial Minimalist Welcome */}
            <div className="px-1 text-center">
              <div className="text-base font-bold tracking-tight text-zinc-900">
                拍题、传资料，或直接打字提问
              </div>
              <p className="mt-1 text-[11px] text-zinc-400">
                支持手写拍照与 PDF / Word / TXT / Markdown 讲义本地解析
              </p>
            </div>

            {/* Clean Monochrome 3-Action Grid */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleTakePhoto}
                className="flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-zinc-900 py-3.5 text-white shadow-2xs active:scale-95"
              >
                <Camera className="h-4 w-4" />
                <span className="text-xs font-semibold">拍照讲题</span>
              </button>
              <button
                type="button"
                onClick={handlePickGallery}
                className="apple-card flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3.5 text-zinc-800 active:scale-95"
              >
                <ImageIcon className="h-4 w-4 text-[#0F4C81]" />
                <span className="text-xs font-semibold">相册选图</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="apple-card flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3.5 text-zinc-800 active:scale-95"
              >
                <Paperclip className="h-4 w-4 text-[#0F4C81]" />
                <span className="text-xs font-semibold">上传文件</span>
              </button>
            </div>

            {/* Quick Prompts Inset List */}
            <div className="space-y-1.5">
              <div className="apple-section-label">常用讲解追问话术</div>
              <div className="apple-card overflow-hidden rounded-2xl divide-y divide-black/[0.05]">
                {AI_PERSONAS.explain.quickPrompts.map((qp, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setInputText(qp)}
                    className="block w-full px-3.5 py-2.5 text-left text-xs text-zinc-700 transition active:bg-[#F6F6F3]"
                  >
                    {qp}
                  </button>
                ))}
              </div>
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
                  {/* Attachments inside User Message */}
                  {msg.attachments && msg.attachments.length > 0 ? (
                    <div className="mb-2 space-y-2">
                      {msg.attachments.map((att) =>
                        att.kind === 'image' && att.dataUrl ? (
                          <button
                            key={att.id}
                            type="button"
                            onClick={() => setPreviewImage(att.dataUrl ?? null)}
                            className="block overflow-hidden rounded-xl"
                          >
                            <img
                              src={att.dataUrl}
                              alt={att.name}
                              className="max-h-48 rounded-xl object-contain"
                            />
                          </button>
                        ) : (
                          <div
                            key={att.id}
                            className="flex items-center gap-2 rounded-xl bg-white/12 px-2.5 py-2 text-xs text-white"
                          >
                            <FileText className="h-4 w-4 shrink-0 text-zinc-200" />
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-semibold">{att.name}</div>
                              <div className="text-[10px] text-zinc-300">
                                {formatFileSize(att.size)}
                                {att.pageCount ? ` · ${att.pageCount} 页` : ''}
                                {att.extractedText
                                  ? ` · 已提取 ${att.extractedText.length} 字`
                                  : ''}
                              </div>
                            </div>
                          </div>
                        ),
                      )}
                    </div>
                  ) : (
                    msg.imageDataUrl && (
                      <button
                        type="button"
                        onClick={() => setPreviewImage(msg.imageDataUrl ?? null)}
                        className="mb-2 block overflow-hidden rounded-xl"
                      >
                        <img
                          src={msg.imageDataUrl}
                          alt="题目图片"
                          className="max-h-48 rounded-xl object-contain"
                        />
                      </button>
                    )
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
                            showToast('已复制讲解内容');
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
                          存入错题本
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
                      {streamingReasoning ? '整理最终讲解...' : '正在审题并组织讲解...'}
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
          <div className="space-y-1.5 rounded-2xl bg-zinc-900 px-3 py-2 text-center text-xs text-white">
            <div>{toastMsg}</div>
            {lastSavedMistakeId && (
              <div className="flex flex-wrap justify-center gap-1">
                {ERROR_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => void handleUpdateSavedMistakeReason(r)}
                    className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] hover:bg-white/25"
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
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

      {/* Hidden Native/Web File Inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          void handleUploadFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => {
          void handleUploadFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_UPLOAD_TYPES}
        multiple
        onChange={(e) => {
          void handleUploadFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Pinned Bottom Composer */}
      <div className="shrink-0 pt-2 pb-1">
        <div className="apple-card rounded-2xl p-2">
        {/* Pending Attachments Preview Strip */}
        {(pendingAttachments.length > 0 || isParsingFile) && (
          <div className="no-scrollbar mb-2 flex items-center gap-2 overflow-x-auto pb-1">
            {pendingAttachments.map((att) =>
              att.kind === 'image' && att.dataUrl ? (
                <div key={att.id} className="relative shrink-0">
                  <img
                    src={att.dataUrl}
                    alt={att.name}
                    onClick={() => setPreviewImage(att.dataUrl ?? null)}
                    className="h-14 w-14 cursor-pointer rounded-xl border border-black/[0.08] object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveAttachment(att.id)}
                    aria-label="移除图片"
                    className="absolute -right-1.5 -top-1.5 rounded-full bg-zinc-900 p-0.5 text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <div
                  key={att.id}
                  className="relative flex max-w-[200px] shrink-0 items-center gap-2 rounded-xl border border-black/[0.07] bg-[#F6F6F3] px-2.5 py-1.5 pr-6"
                >
                  <FileText className="h-4 w-4 shrink-0 text-[#0F4C81]" />
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-semibold text-zinc-900">
                      {att.name}
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      {formatFileSize(att.size)}
                      {att.pageCount ? ` · ${att.pageCount}页` : ''}
                      {att.extractedText ? ` · ${att.extractedText.length}字` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveAttachment(att.id)}
                    aria-label="移除文件"
                    className="absolute right-1.5 top-1.5 rounded-full bg-zinc-800 p-0.5 text-white"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              ),
            )}
            {isParsingFile && (
              <div className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#F6F6F3] px-3 py-2 text-xs text-zinc-600">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F4C81]" />
                解析文件中...
              </div>
            )}
          </div>
        )}

        <div className="space-y-1.5">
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
            placeholder="打字提问或补充说明（支持拍照 / 传文件后继续追问）..."
            className="max-h-28 w-full resize-none rounded-xl bg-[#F9F9F7] px-3 py-2 text-xs leading-relaxed text-zinc-900 outline-none focus:bg-white focus:ring-1 focus:ring-[#0F4C81]/25"
          />

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleTakePhoto}
                className="inline-flex items-center gap-1 rounded-full bg-[#F6F6F3] px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 active:bg-zinc-200"
                aria-label="拍照讲题"
              >
                <Camera className="h-3.5 w-3.5 text-[#0F4C81]" />
                拍照
              </button>
              <button
                type="button"
                onClick={handlePickGallery}
                className="inline-flex items-center gap-1 rounded-full bg-[#F6F6F3] px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 active:bg-zinc-200"
                aria-label="从相册选图"
              >
                <ImageIcon className="h-3.5 w-3.5 text-[#0F4C81]" />
                图片
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-full bg-[#F6F6F3] px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 active:bg-zinc-200"
                aria-label="上传文档文件"
              >
                <Paperclip className="h-3.5 w-3.5 text-[#0F4C81]" />
                文件
              </button>
            </div>

            {isStreaming ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="inline-flex items-center gap-1 rounded-full bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white"
                aria-label="停止生成"
              >
                <Square className="h-3 w-3 fill-current" />
                停止
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={(!inputText.trim() && pendingAttachments.length === 0) || isParsingFile}
                className="inline-flex items-center gap-1 rounded-full bg-zinc-900 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-35"
                aria-label="发送讲解请求"
              >
                <Send className="h-3.5 w-3.5" />
                发送
              </button>
            )}
          </div>
        </div>
        </div>
      </div>

      {/* Lightbox Image Preview */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
        >
          <img
            src={previewImage}
            alt="放大查看题目"
            className="max-h-[85vh] max-w-full rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
