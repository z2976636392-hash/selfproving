import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  BookmarkPlus,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Search,
  Sparkles,
  Star,
  Volume2,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import type {
  AiDraftPayload,
  EnglishJournalProgress,
  JournalDataset,
  JournalPassage,
  JournalReadStatus,
  JournalSentenceItem,
  JournalVocabItem,
  VocabEntry,
} from '../types/models';
import {
  cleanWordToken,
  loadEnglishJournals,
  lookupJournalWord,
  type WordLookupResult,
} from '../utils/journalLoader';
import { enqueueFlashcardForReview } from '../utils/reviewQueue';
import { loadHongbaoshuVocab, speakEnglishWord } from '../utils/vocabLoader';

interface JournalReaderProps {
  journalProgress: EnglishJournalProgress[];
  onAskAi: (draft: AiDraftPayload) => void;
}

const STOPWORDS = new Set([
  'that', 'this', 'with', 'from', 'into', 'onto', 'upon', 'over', 'under',
  'than', 'then', 'when', 'where', 'which', 'what', 'whom', 'whose', 'while',
  'their', 'there', 'these', 'those', 'they', 'them', 'some', 'more', 'most',
  'less', 'only', 'just', 'even', 'also', 'such', 'many', 'much', 'each',
  'every', 'both', 'been', 'have', 'were', 'will', 'would', 'could', 'should',
  'make', 'made', 'part', 'days', 'week', 'year', 'time', 'work', 'life',
]);

const STATUS_META: Record<
  JournalReadStatus,
  { label: string; badgeCls: string; next: JournalReadStatus }
> = {
  unread: {
    label: '未读',
    badgeCls: 'bg-slate-100 text-slate-500',
    next: 'reading',
  },
  reading: {
    label: '精读中',
    badgeCls: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
    next: 'done',
  },
  done: {
    label: '已精读',
    badgeCls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
    next: 'unread',
  },
};

export function JournalReader({ journalProgress, onAskAi }: JournalReaderProps) {
  const [dataset, setDataset] = useState<JournalDataset | null>(null);
  const [hongbaoshuIndex, setHongbaoshuIndex] = useState<Map<string, VocabEntry>>(
    () => new Map(),
  );
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<'list' | 'toolbox'>('list');
  const [activePassageId, setActivePassageId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | JournalReadStatus | 'starred'>('all');
  const [examTypeFilter, setExamTypeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Standalone full-screen reader states
  const [readerTab, setReaderTab] = useState<'article' | 'vocab' | 'sentences' | 'tips'>('article');
  const [fontSize, setFontSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [blindReadMode, setBlindReadMode] = useState(false);
  const [revealedTranslations, setRevealedTranslations] = useState<Record<number, boolean>>({});
  const [wordLookup, setWordLookup] = useState<{
    result: WordLookupResult;
    contextSentence: string;
  } | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2200);
  };

  useEffect(() => {
    let active = true;
    Promise.all([loadEnglishJournals(), loadHongbaoshuVocab().catch(() => null)])
      .then(([jData, vData]) => {
        if (!active) return;
        setDataset(jData);
        if (vData) {
          const map = new Map<string, VocabEntry>();
          for (const w of vData.words) {
            const key = w.word.toLowerCase();
            if (!map.has(key)) map.set(key, w);
          }
          setHongbaoshuIndex(map);
        }
      })
      .catch((err) => {
        if (active) setLoadErr((err as Error)?.message || '加载外刊数据失败');
      });
    return () => {
      active = false;
    };
  }, []);

  const progressMap = useMemo(
    () => new Map(journalProgress.map((p) => [p.passageId, p])),
    [journalProgress],
  );

  const doneCount = useMemo(
    () => journalProgress.filter((p) => p.status === 'done').length,
    [journalProgress],
  );

  const activePassage: JournalPassage | null = useMemo(() => {
    if (!dataset || !activePassageId) return null;
    return dataset.passages.find((p) => p.id === activePassageId) ?? null;
  }, [dataset, activePassageId]);

  useEffect(() => {
    if (!activePassage) return;
    setNoteDraft(progressMap.get(activePassage.id)?.note ?? '');
    setRevealedTranslations({});
    setWordLookup(null);
    setReaderTab('article');
  }, [activePassage?.id]);

  const highlightedTerms = useMemo(() => {
    if (!activePassage) return new Set<string>();
    const set = new Set<string>();
    for (const v of activePassage.vocab) {
      const parts = v.term.toLowerCase().split(/[\s/()]+/);
      for (const tok of parts) {
        if (tok.length >= 4 && !STOPWORDS.has(tok) && /^[a-z-]+$/.test(tok)) {
          set.add(tok);
        }
      }
    }
    return set;
  }, [activePassage]);

  const filteredPassages = useMemo(() => {
    if (!dataset) return [];
    const q = searchQuery.trim().toLowerCase();
    return dataset.passages.filter((p) => {
      const prog = progressMap.get(p.id);
      const status: JournalReadStatus = prog?.status ?? 'unread';
      if (statusFilter === 'starred' && !prog?.starred) return false;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'starred' &&
        status !== statusFilter
      ) {
        return false;
      }
      if (examTypeFilter !== 'all' && p.examType !== examTypeFilter) return false;
      if (
        q &&
        !p.title.toLowerCase().includes(q) &&
        !p.topic.toLowerCase().includes(q) &&
        !p.vocab.some((v) => v.term.toLowerCase().includes(q) || v.meaning.includes(q)) &&
        !p.paragraphs.some((para) => para.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });
  }, [dataset, progressMap, statusFilter, examTypeFilter, searchQuery]);

  const updatePassageProgress = async (
    passageId: string,
    patch: Partial<Pick<EnglishJournalProgress, 'status' | 'starred' | 'note'>>,
  ) => {
    const existing = progressMap.get(passageId);
    await db.englishJournalProgress.put({
      passageId,
      status: patch.status ?? existing?.status ?? 'unread',
      starred: patch.starred ?? existing?.starred ?? false,
      note: patch.note ?? existing?.note ?? '',
      updatedAt: Date.now(),
    });
  };

  const handleEnqueueVocab = async (item: JournalVocabItem, passage: JournalPassage) => {
    const res = await enqueueFlashcardForReview({
      id: `review-ejv-${passage.id}-${item.term.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      subjectId: 'english2',
      category: `外刊P${String(passage.index).padStart(2, '0')}词汇`,
      front: `**${item.term}** ${item.pos ? `\`${item.pos}\`` : ''}`,
      back: `${item.meaning}\n\n原文搭配：*${item.collocation}*`,
      example: `来自《${passage.title}》`,
    });
    showToast(res === 'added' ? '已加入「复习」抽背本' : '抽背卡片已更新');
  };

  const handleEnqueueHongbaoshuWord = async (entry: VocabEntry) => {
    const res = await enqueueFlashcardForReview({
      id: `review-vocab-${entry.id}`,
      subjectId: 'english2',
      category: `红宝书·${entry.unit}`,
      front: entry.word,
      back: entry.meaning,
    });
    showToast(res === 'added' ? '已从红宝书加入抽背本' : '抽背卡片已更新');
  };

  const handleEnqueueSentence = async (s: JournalSentenceItem, passage: JournalPassage) => {
    const breakdown = s.notes.map((n) => `- **${n.label}**：${n.text}`).join('\n');
    const res = await enqueueFlashcardForReview({
      id: `review-ejs-${passage.id}-${s.index}`,
      subjectId: 'english2',
      category: `外刊长难句`,
      front: s.sentence,
      back: `${s.translation}\n\n${breakdown}`,
      example: `Passage ${String(passage.index).padStart(2, '0')} · ${passage.title}`,
    });
    showToast(res === 'added' ? '长难句已加入抽背本' : '长难句卡片已更新');
  };

  const handleTokenTap = (rawToken: string, paragraph: string) => {
    if (!activePassage) return;
    const cleaned = cleanWordToken(rawToken);
    if (!cleaned || cleaned.length < 2) return;
    const result = lookupJournalWord(rawToken, activePassage.vocab, hongbaoshuIndex);
    setWordLookup({ result, contextSentence: paragraph });
  };

  const renderInteractiveParagraph = (paragraph: string, paraIdx: number) => {
    const tokens = paragraph.split(/(\s+)/);
    const sizeCls =
      fontSize === 'sm'
        ? 'text-[14px] leading-[1.8]'
        : fontSize === 'lg'
          ? 'text-[17.5px] leading-[1.95]'
          : 'text-[15.5px] leading-[1.86]';

    return (
      <div key={paraIdx} className="space-y-2">
        <p className={`${sizeCls} font-serif text-slate-800`}>
          {tokens.map((tok, i) => {
            if (/^\s+$/.test(tok)) return <Fragment key={i}>{tok}</Fragment>;
            const cleaned = cleanWordToken(tok);
            if (!cleaned) return <Fragment key={i}>{tok}</Fragment>;
            const isActiveWord = wordLookup?.result.query === cleaned;
            const isKeyTerm = !blindReadMode && highlightedTerms.has(cleaned);
            return (
              <span
                key={i}
                onClick={() => handleTokenTap(tok, paragraph)}
                className={`cursor-pointer rounded px-0.5 transition ${
                  isActiveWord
                    ? 'bg-teal-600 text-white'
                    : isKeyTerm
                      ? 'underline decoration-teal-500/70 decoration-dotted underline-offset-4 hover:bg-teal-50'
                      : 'hover:bg-teal-50/70'
                }`}
              >
                {tok}
              </span>
            );
          })}
        </p>
        <div className="flex items-center justify-between text-[10px] text-slate-400">
          <span>第 {paraIdx + 1} 段 · 轻点单词查释义</span>
          <button
            type="button"
            onClick={() =>
              onAskAi({
                personaId: 'english2',
                prompt: `请用考研英语二精读风格帮我解析外刊《${activePassage?.title}》第 ${paraIdx + 1} 段：\n1. 标出长难句的主干与修饰拆解；\n2. 给出地道中文译文与核心词汇搭配；\n3. 根据本段出 1 道仿真英二阅读理解单选题（附干扰项分析）。\n\n原文：\n${paragraph}`,
              })
            }
            className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 font-semibold text-teal-700"
          >
            <Bot className="h-3 w-3" />
            AI 精讲/出题
          </button>
        </div>
      </div>
    );
  };

  if (loadErr) {
    return (
      <div className="rounded-3xl border border-rose-200 bg-rose-50 p-5 text-center text-xs text-rose-700">
        {loadErr}
      </div>
    );
  }

  if (!dataset) {
    return (
      <div className="flex flex-col items-center justify-center rounded-3xl border border-slate-200 bg-white py-12 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin text-teal-600" />
        <p className="mt-2 text-xs">正在加载 25 篇外刊精读离线库...</p>
      </div>
    );
  }

  // ===== STANDALONE FULL-SCREEN READER VIEW =====
  if (activePassage) {
    const prog = progressMap.get(activePassage.id);
    const currentStatus: JournalReadStatus = prog?.status ?? 'unread';
    const isStarred = prog?.starred ?? false;
    const statusMeta = STATUS_META[currentStatus];
    const currentIdx = dataset.passages.findIndex((p) => p.id === activePassage.id);
    const prevPassage = currentIdx > 0 ? dataset.passages[currentIdx - 1] : null;
    const nextPassage =
      currentIdx >= 0 && currentIdx < dataset.passages.length - 1
        ? dataset.passages[currentIdx + 1]
        : null;

    return (
      <div className="fixed inset-0 z-50 mx-auto flex w-full max-w-md flex-col bg-[#FAF9F5] shadow-2xl safe-top safe-bottom">
        {/* Clean Standalone Reader Top Bar */}
        <header className="shrink-0 space-y-2 border-b border-slate-200/80 bg-white/95 px-3.5 py-2.5 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setWordLookup(null);
                setActivePassageId(null);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 active:bg-slate-200"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回
            </button>

            <div className="min-w-0 flex-1 text-center">
              <div className="truncate text-xs font-bold text-slate-800">
                P{String(activePassage.index).padStart(2, '0')} · {activePassage.title}
              </div>
              <div className="text-[10px] text-slate-400">
                {activePassage.topic} · {activePassage.wordCount} 词 · {activePassage.difficulty}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  void updatePassageProgress(activePassage.id, {
                    starred: !isStarred,
                  })
                }
                className={`rounded-full p-1.5 ${
                  isStarred ? 'text-amber-500' : 'text-slate-300'
                }`}
                aria-label="收藏外刊"
              >
                <Star className={`h-4 w-4 ${isStarred ? 'fill-amber-400' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() =>
                  void updatePassageProgress(activePassage.id, {
                    status: statusMeta.next,
                  })
                }
                className={`rounded-full px-2 py-1 text-[10px] font-bold ${statusMeta.badgeCls}`}
              >
                {statusMeta.label}
              </button>
            </div>
          </div>

          {/* Reader Mode & Section Switcher */}
          <div className="flex items-center gap-1.5">
            <div className="grid min-w-0 flex-1 grid-cols-4 gap-1 rounded-xl bg-slate-100 p-0.5">
              {(
                [
                  { id: 'article', label: '正文' },
                  { id: 'vocab', label: `词汇(${activePassage.vocab.length})` },
                  { id: 'sentences', label: `难句(${activePassage.sentences.length})` },
                  { id: 'tips', label: '笔记' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setReaderTab(tab.id)}
                  className={`rounded-lg py-1 text-[11px] font-bold transition ${
                    readerTab === tab.id
                      ? 'bg-white text-teal-700 shadow-2xs'
                      : 'text-slate-600'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {readerTab === 'article' && (
              <button
                type="button"
                onClick={() => setBlindReadMode((v) => !v)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-semibold ${
                  blindReadMode
                    ? 'bg-slate-800 text-white'
                    : 'bg-teal-50 text-teal-700'
                }`}
                title="考场裸读模式下隐藏文内生词虚线"
              >
                {blindReadMode ? (
                  <EyeOff className="h-3 w-3" />
                ) : (
                  <Eye className="h-3 w-3" />
                )}
                {blindReadMode ? '裸读' : '标注'}
              </button>
            )}
          </div>
        </header>

        {/* Main Independent Scrollable Canvas */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
          {toastMsg && (
            <div className="mb-3 rounded-xl bg-slate-800 px-3 py-1.5 text-center text-xs text-white">
              {toastMsg}
            </div>
          )}

          {readerTab === 'article' && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2 border-b border-slate-200/80 pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="rounded bg-teal-600 px-1.5 py-0.5 font-bold text-white">
                      {activePassage.examType}
                    </span>
                    <span className="text-slate-500">{activePassage.style}</span>
                  </div>
                  <h1 className="mt-1.5 font-serif text-lg font-bold leading-snug text-slate-900">
                    {activePassage.title}
                  </h1>
                </div>
                <div className="flex shrink-0 items-center gap-0.5 rounded-xl border border-slate-200 bg-white p-0.5 text-[10px]">
                  {(
                    [
                      { id: 'sm', label: '小' },
                      { id: 'md', label: '中' },
                      { id: 'lg', label: '大' },
                    ] as const
                  ).map((sz) => (
                    <button
                      key={sz.id}
                      type="button"
                      onClick={() => setFontSize(sz.id)}
                      className={`rounded-lg px-2 py-1 font-semibold ${
                        fontSize === sz.id
                          ? 'bg-teal-600 text-white'
                          : 'text-slate-500'
                      }`}
                    >
                      {sz.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-5 pb-16">
                {activePassage.paragraphs.map((para, idx) =>
                  renderInteractiveParagraph(para, idx),
                )}
              </div>
            </div>
          )}

          {readerTab === 'vocab' && (
            <div className="space-y-2 pb-4">
              {activePassage.vocab.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-start justify-between gap-2 rounded-2xl border border-slate-200/70 bg-white px-3.5 py-2.5 shadow-2xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-900">
                        {item.term}
                      </span>
                      {item.pos && (
                        <span className="rounded bg-teal-50 px-1.5 py-0.2 font-mono text-[10px] font-bold text-teal-700">
                          {item.pos}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => speakEnglishWord(item.term)}
                        className="text-slate-400 hover:text-teal-700"
                        aria-label={`朗读 ${item.term}`}
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-700">
                      {item.meaning}
                    </div>
                    {item.collocation && (
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        搭配：<span className="italic">{item.collocation}</span>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleEnqueueVocab(item, activePassage)}
                    className="shrink-0 rounded-full border border-teal-200 bg-teal-50/70 px-2.5 py-1 text-[10px] font-semibold text-teal-700 active:bg-teal-100"
                  >
                    + 抽背
                  </button>
                </div>
              ))}
              {activePassage.derivatives && (
                <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-3 text-xs text-teal-900">
                  <span className="font-bold">高频派生词：</span>
                  {activePassage.derivatives}
                </div>
              )}
            </div>
          )}

          {readerTab === 'sentences' && (
            <div className="space-y-3 pb-4">
              {activePassage.sentences.map((s) => {
                const showTrans = revealedTranslations[s.index] ?? true;
                return (
                  <div
                    key={s.index}
                    className="space-y-2 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="rounded-md bg-[#0F4C81] px-1.5 py-0.5 text-[10px] font-bold text-white">
                        长难句 {s.index}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedTranslations((prev) => ({
                              ...prev,
                              [s.index]: !showTrans,
                            }))
                          }
                          className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                        >
                          {showTrans ? '隐藏译文' : '显示译文'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleEnqueueSentence(s, activePassage)
                          }
                          className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700"
                        >
                          + 抽背
                        </button>
                      </div>
                    </div>
                    <p className="font-serif text-[13px] leading-relaxed font-semibold text-slate-900">
                      {s.sentence}
                    </p>
                    <div className="space-y-1">
                      {s.notes.map((n, ni) => (
                        <div
                          key={ni}
                          className="text-xs leading-relaxed text-slate-700"
                        >
                          <span className="font-bold text-[#0F4C81]">
                            【{n.label}】
                          </span>
                          {n.text}
                        </div>
                      ))}
                    </div>
                    {showTrans && s.translation && (
                      <div className="rounded-xl bg-teal-50/60 p-2.5 text-xs leading-relaxed text-slate-700">
                        <span className="font-bold text-teal-700">参考译文：</span>
                        {s.translation}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {readerTab === 'tips' && (
            <div className="space-y-3 pb-4">
              <div className="space-y-2">
                {activePassage.tips.map((t, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl border border-amber-200/70 bg-amber-50/70 p-3.5 text-xs leading-relaxed text-slate-700"
                  >
                    <span className="font-bold text-amber-800">{t.label}：</span>
                    {t.text}
                  </div>
                ))}
              </div>

              <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-3.5">
                <label className="block text-xs font-bold text-slate-700">
                  我的精读笔记（3 句话复述论证链 / 仿写句）
                </label>
                <textarea
                  rows={4}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  onBlur={() =>
                    void updatePassageProgress(activePassage.id, {
                      note: noteDraft,
                    })
                  }
                  placeholder="记下本篇核心论证链、写作可迁移句型或生词体会（失去焦点自动保存）..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs leading-relaxed outline-none focus:border-teal-600 focus:bg-white"
                />
              </div>
            </div>
          )}
        </div>

        {/* Clean Reader Bottom Footer Bar */}
        <footer className="shrink-0 flex items-center justify-between gap-2 border-t border-slate-200/80 bg-white/95 px-3.5 py-2.5 backdrop-blur-md">
          <button
            type="button"
            disabled={!prevPassage}
            onClick={() => prevPassage && setActivePassageId(prevPassage.id)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            上一篇
          </button>
          <button
            type="button"
            onClick={() =>
              void updatePassageProgress(activePassage.id, {
                status: currentStatus === 'done' ? 'reading' : 'done',
              })
            }
            className={`inline-flex items-center gap-1 rounded-xl px-4 py-1.5 text-xs font-bold ${
              currentStatus === 'done'
                ? 'bg-emerald-600 text-white'
                : 'bg-teal-600 text-white'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {currentStatus === 'done' ? '已打卡精读' : '标为已精读'}
          </button>
          <button
            type="button"
            disabled={!nextPassage}
            onClick={() => nextPassage && setActivePassageId(nextPassage.id)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-40"
          >
            下一篇
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </footer>

        {/* Instant Floating Bottom-Sheet Dictionary Popup (no scrolling needed!) */}
        {wordLookup && (
          <div className="fixed inset-x-0 bottom-0 z-[60] mx-auto w-full max-w-md px-3 pb-3 safe-bottom">
            <div className="rounded-3xl border border-teal-300 bg-white p-4 shadow-2xl ring-1 ring-black/5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-base font-extrabold text-slate-900">
                    {wordLookup.result.hongbaoshuMatch?.word ||
                      wordLookup.result.journalMatch?.term ||
                      wordLookup.result.query}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      speakEnglishWord(
                        wordLookup.result.hongbaoshuMatch?.word ||
                          wordLookup.result.query,
                      )
                    }
                    className="rounded-full bg-teal-50 p-1.5 text-teal-700"
                    aria-label="朗读单词"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setWordLookup(null)}
                  className="rounded-full p-1 text-slate-400 hover:bg-slate-100"
                  aria-label="关闭查词弹窗"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {wordLookup.result.journalMatch && (
                <div className="mt-2.5 rounded-2xl border border-teal-100 bg-teal-50/55 p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-teal-800">
                      本篇重点词汇 {wordLookup.result.journalMatch.pos}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleEnqueueVocab(
                          wordLookup.result.journalMatch!,
                          activePassage,
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-teal-700 shadow-2xs"
                    >
                      <BookmarkPlus className="h-3 w-3" />
                      入抽背本
                    </button>
                  </div>
                  <div className="mt-1 font-medium text-slate-800">
                    {wordLookup.result.journalMatch.meaning}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    搭配：{wordLookup.result.journalMatch.collocation}
                  </div>
                </div>
              )}

              {wordLookup.result.hongbaoshuMatch && (
                <div className="mt-2 rounded-2xl border border-sky-100 bg-sky-50/55 p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0F4C81]">
                      红宝书离线词库（{wordLookup.result.hongbaoshuMatch.unit}）
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleEnqueueHongbaoshuWord(
                          wordLookup.result.hongbaoshuMatch!,
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#0F4C81] shadow-2xs"
                    >
                      <BookmarkPlus className="h-3 w-3" />
                      收生词抽背
                    </button>
                  </div>
                  <div className="mt-1 text-slate-700">
                    {wordLookup.result.hongbaoshuMatch.meaning}
                  </div>
                </div>
              )}

              {!wordLookup.result.journalMatch &&
                !wordLookup.result.hongbaoshuMatch && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-2xl bg-slate-50 p-2.5 text-xs text-slate-600">
                    <span>红宝书未收录该词/专名，可一键问 AI 语境释义</span>
                    <button
                      type="button"
                      onClick={() =>
                        onAskAi({
                          personaId: 'english2',
                          prompt: `请结合下面这句话，帮我讲解单词 "${wordLookup.result.query}" 在考研英语二语境中的准确词义、词根记忆和搭配：\n${wordLookup.contextSentence}`,
                        })
                      }
                      className="shrink-0 rounded-full bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      问 AI
                    </button>
                  </div>
                )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ===== DIRECTORY / APPENDIX VIEW =====
  return (
    <div className="space-y-3">
      {/* Header Stats Card */}
      <div className="rounded-3xl border border-teal-200/80 bg-gradient-to-br from-teal-700 to-teal-600 p-4 text-white shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-teal-100">
              2027 考研英语二 · 外刊精读库
            </div>
            <div className="mt-0.5 text-lg font-extrabold">
              25 篇外刊 · 100 句长难句
            </div>
          </div>
          <div className="rounded-2xl bg-white/15 px-3 py-1.5 text-right">
            <div className="text-[10px] text-teal-100">已精读</div>
            <div className="text-base font-extrabold tabular-nums">
              {doneCount} / {dataset.passages.length}
            </div>
          </div>
        </div>
        <p className="mt-1.5 text-[11px] text-teal-100/90">
          点开任意一篇即进入沉浸式独立阅读界面，轻点单词底部即时弹出红宝书释义
        </p>
      </div>

      {/* Sub-view switcher: 25 Passages vs Appendix Writing Patterns & Nouns */}
      <div className="grid grid-cols-2 rounded-2xl bg-slate-200/70 p-1">
        <button
          type="button"
          onClick={() => setSubTab('list')}
          className={`rounded-xl py-1.5 text-xs font-bold transition ${
            subTab === 'list' ? 'bg-white text-teal-700 shadow-xs' : 'text-slate-600'
          }`}
        >
          外刊篇目（25）
        </button>
        <button
          type="button"
          onClick={() => setSubTab('toolbox')}
          className={`rounded-xl py-1.5 text-xs font-bold transition ${
            subTab === 'toolbox' ? 'bg-white text-teal-700 shadow-xs' : 'text-slate-600'
          }`}
        >
          高分句型与抽象词
        </button>
      </div>

      {toastMsg && (
        <div className="rounded-xl bg-slate-800 px-3 py-1.5 text-center text-xs text-white">
          {toastMsg}
        </div>
      )}

      {subTab === 'list' ? (
        <div className="space-y-2.5">
          {/* Search Bar */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索标题、话题、词汇或文中关键词..."
              className="w-full rounded-2xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs outline-none focus:border-teal-600"
            />
          </div>

          {/* Status + Exam Type Filters */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'unread', label: '未读' },
                { id: 'reading', label: '精读中' },
                { id: 'done', label: '已精读' },
                { id: 'starred', label: '★收藏' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  statusFilter === f.id
                    ? 'bg-teal-700 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
            {['all', '阅读 Part A', '完形填空', '新题型'].map((et) => (
              <button
                key={et}
                type="button"
                onClick={() => setExamTypeFilter(et)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                  examTypeFilter === et && et !== 'all'
                    ? 'bg-[#0F4C81] text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {et === 'all' ? '不限题型' : et}
              </button>
            ))}
          </div>

          {/* Passage Cards */}
          <div className="space-y-2">
            {filteredPassages.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-slate-200 bg-white py-10 text-center text-xs text-slate-400">
                没有匹配的外刊篇目
              </div>
            ) : (
              filteredPassages.map((p) => {
                const prog = progressMap.get(p.id);
                const status: JournalReadStatus = prog?.status ?? 'unread';
                const sMeta = STATUS_META[status];
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActivePassageId(p.id)}
                    className="flex w-full items-start justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-left shadow-2xs transition active:scale-[0.99]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="rounded bg-teal-600 px-1.5 py-0.5 font-bold text-white">
                          {String(p.index).padStart(2, '0')}
                        </span>
                        <span className="rounded bg-teal-50 px-1.5 py-0.5 font-semibold text-teal-700">
                          {p.topic}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                          {p.examType}
                        </span>
                        <span className="text-slate-400">
                          {p.wordCount}词 · {p.difficulty}
                        </span>
                      </div>
                      <div className="mt-1.5 truncate font-serif text-sm font-bold text-slate-900">
                        {p.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {p.vocab.length} 词汇搭配 · {p.sentences.length} 长难句解析
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${sMeta.badgeCls}`}
                      >
                        {sMeta.label}
                      </span>
                      {prog?.starred && (
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* 12 High-score Writing Sentence Patterns */}
          <section className="space-y-2 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
              <Sparkles className="h-4 w-4 text-teal-600" />
              可直接复用的 12 组作文/翻译高分句型
            </div>
            <div className="space-y-2">
              {dataset.patterns.map((pat) => (
                <div
                  key={pat.index}
                  className="rounded-2xl border border-slate-100 bg-slate-50/70 p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-teal-700">
                      {pat.index}. {pat.tag}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(pat.template);
                          showToast('已复制句型模板');
                        }}
                        className="rounded-full bg-white p-1 text-slate-400 hover:text-teal-700"
                        aria-label="复制句型"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void enqueueFlashcardForReview({
                            id: `review-ejp-${pat.index}`,
                            subjectId: 'english2',
                            category: '外刊写作句型',
                            front: `英二高分句型：${pat.tag}`,
                            back: pat.template,
                          }).then(() => showToast('已加入抽背卡片库'))
                        }
                        className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700"
                      >
                        + 抽背
                      </button>
                    </div>
                  </div>
                  <div className="mt-1 font-serif text-xs text-slate-800">
                    {pat.template}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 12 Abstract Nouns */}
          <section className="space-y-2 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
              <BookOpen className="h-4 w-4 text-[#0F4C81]" />
              英二阅读高频抽象名词速记（12 词）
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {dataset.abstractNouns.map((n, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-bold text-slate-900">{n.word}</span>
                    <span className="mx-1.5 text-slate-500">· {n.meaning}</span>
                  </div>
                  <span className="truncate text-[11px] italic text-teal-700">
                    {n.collocation}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* 20-Day Study Plan */}
          {dataset.studyPlan.length > 0 && (
            <section className="space-y-2 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
              <div className="text-sm font-bold text-slate-800">
                20 天精读推进方案
              </div>
              <div className="space-y-1.5">
                {dataset.studyPlan.map((step, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                  >
                    <span className="font-bold text-[#0F4C81]">{step.days}：</span>
                    <span className="text-slate-700">{step.task}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
