import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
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
import { useBackHandler } from '../utils/backHandler';
import { hapticSelection } from '../utils/haptics';
import {
  getSavedAccent,
  saveAccent,
  speakWord,
  type PronunciationAccent,
} from '../utils/pronunciation';
import { loadHongbaoshuVocab } from '../utils/vocabLoader';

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
    badgeCls: 'bg-zinc-100 text-zinc-500',
    next: 'reading',
  },
  reading: {
    label: '精读中',
    badgeCls: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/80',
    next: 'done',
  },
  done: {
    label: '已精读',
    badgeCls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80',
    next: 'unread',
  },
};

type ReaderFontSize = 'sm' | 'md' | 'lg';
type ReaderLineHeight = 'compact' | 'normal' | 'relaxed';
type ReaderPaperTheme = 'warm' | 'sepia' | 'charcoal';

interface ReaderPrefs {
  fontSize: ReaderFontSize;
  lineHeight: ReaderLineHeight;
  paper: ReaderPaperTheme;
}

const READER_PREFS_KEY = 'selfproving.reader.prefs.v1';

const PAPER_THEME_META: Record<
  ReaderPaperTheme,
  { label: string; bg: string; headerBg: string; text: string; muted: string; border: string }
> = {
  warm: {
    label: '暖白',
    bg: '#FAF9F5',
    headerBg: 'rgba(250, 249, 245, 0.95)',
    text: '#27272A',
    muted: '#71717A',
    border: 'rgba(228, 228, 231, 0.85)',
  },
  sepia: {
    label: '羊皮纸',
    bg: '#F3EBD8',
    headerBg: 'rgba(243, 235, 216, 0.95)',
    text: '#3B2F20',
    muted: '#78664E',
    border: 'rgba(180, 158, 124, 0.32)',
  },
  charcoal: {
    label: '暖炭夜读',
    bg: '#181816',
    headerBg: 'rgba(24, 24, 22, 0.95)',
    text: '#E6E4DD',
    muted: '#9A9890',
    border: 'rgba(255, 255, 255, 0.1)',
  },
};

function loadReaderPrefs(): ReaderPrefs {
  try {
    const raw = window.localStorage.getItem(READER_PREFS_KEY);
    if (!raw) return { fontSize: 'md', lineHeight: 'normal', paper: 'warm' };
    const parsed = JSON.parse(raw) as Partial<ReaderPrefs>;
    return {
      fontSize: parsed.fontSize === 'sm' || parsed.fontSize === 'lg' ? parsed.fontSize : 'md',
      lineHeight:
        parsed.lineHeight === 'compact' || parsed.lineHeight === 'relaxed'
          ? parsed.lineHeight
          : 'normal',
      paper:
        parsed.paper === 'sepia' || parsed.paper === 'charcoal' ? parsed.paper : 'warm',
    };
  } catch {
    return { fontSize: 'md', lineHeight: 'normal', paper: 'warm' };
  }
}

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
  const [readerPrefs, setReaderPrefs] = useState<ReaderPrefs>(() => loadReaderPrefs());
  const [showTypographyMenu, setShowTypographyMenu] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [accent, setAccent] = useState<PronunciationAccent>(() => getSavedAccent());
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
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

  const updateReaderPrefs = (patch: Partial<ReaderPrefs>) => {
    void hapticSelection();
    setReaderPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(READER_PREFS_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const toggleAccent = () => {
    void hapticSelection();
    const next: PronunciationAccent = accent === 'en-US' ? 'en-GB' : 'en-US';
    setAccent(next);
    saveAccent(next);
  };

  useEffect(() => {
    if (!activePassage) return;
    setNoteDraft(progressMap.get(activePassage.id)?.note ?? '');
    setRevealedTranslations({});
    setWordLookup(null);
    setShowTypographyMenu(false);
    setScrollProgress(0);
    setReaderTab('article');
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [activePassage?.id]);

  useBackHandler(subTab === 'toolbox' && !activePassage, () => {
    setSubTab('list');
  });
  useBackHandler(Boolean(activePassage), () => {
    setWordLookup(null);
    setActivePassageId(null);
  });
  useBackHandler(Boolean(wordLookup), () => {
    setWordLookup(null);
  });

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
    const fontSizeCls =
      readerPrefs.fontSize === 'sm'
        ? 'text-[14px]'
        : readerPrefs.fontSize === 'lg'
          ? 'text-[17.5px]'
          : 'text-[15.5px]';
    const lineHeightCls =
      readerPrefs.lineHeight === 'compact'
        ? 'leading-[1.65]'
        : readerPrefs.lineHeight === 'relaxed'
          ? 'leading-[2.05]'
          : 'leading-[1.85]';
    const isCharcoalPaper = readerPrefs.paper === 'charcoal';

    return (
      <div key={paraIdx} className="space-y-2.5">
        <p
          className={`${fontSizeCls} ${lineHeightCls} font-editorial-serif tracking-[0.005em] ${
            isCharcoalPaper ? 'text-[#E6E4DD]' : ''
          }`}
          style={{ color: PAPER_THEME_META[readerPrefs.paper].text }}
        >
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
                    ? 'bg-[#0F4C81] text-white'
                    : isKeyTerm
                      ? 'underline decoration-[#0F4C81]/60 decoration-dotted underline-offset-4 hover:bg-[#0F4C81]/8'
                      : 'hover:bg-zinc-200/60'
                }`}
              >
                {tok}
              </span>
            );
          })}
        </p>
        <div className="flex items-center justify-between text-[10px] text-zinc-400">
          <span>第 {paraIdx + 1} 段 · 轻点单词查释义</span>
          <button
            type="button"
            onClick={() =>
              onAskAi({
                personaId: 'english2',
                prompt: `请用考研英语二精读风格帮我解析外刊《${activePassage?.title}》第 ${paraIdx + 1} 段：\n1. 标出长难句的主干与修饰拆解；\n2. 给出地道中文译文与核心词汇搭配；\n3. 根据本段出 1 道仿真英二阅读理解单选题（附干扰项分析）。\n\n原文：\n${paragraph}`,
              })
            }
            className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81]/8 px-2.5 py-0.5 font-semibold text-[#0F4C81] transition hover:bg-[#0F4C81]/14"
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
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-center text-xs text-rose-700">
        {loadErr}
      </div>
    );
  }

  if (!dataset) {
    return (
      <div className="space-y-2.5" aria-label="正在加载外刊精读库">
        <div className="apple-card space-y-2.5 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <div className="skeleton-shimmer h-4 w-32 rounded-md" />
            <div className="skeleton-shimmer h-5 w-16 rounded-full" />
          </div>
          <div className="skeleton-shimmer h-1.5 w-full rounded-full" />
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="apple-card space-y-2 rounded-2xl p-3.5">
            <div className="flex items-center justify-between">
              <div className="skeleton-shimmer h-3.5 w-20 rounded" />
              <div className="skeleton-shimmer h-4 w-12 rounded-full" />
            </div>
            <div className="skeleton-shimmer h-4 w-4/5 rounded" />
            <div className="skeleton-shimmer h-3 w-2/3 rounded" />
          </div>
        ))}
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

    const paperMeta = PAPER_THEME_META[readerPrefs.paper];
    const isCharcoalPaper = readerPrefs.paper === 'charcoal';

    return (
      <div
        className="fixed inset-0 z-50 mx-auto flex w-full max-w-md flex-col overflow-hidden shadow-2xl transition-colors duration-200 safe-top safe-bottom"
        style={{ backgroundColor: paperMeta.bg, color: paperMeta.text }}
      >
        {/* Subtle Paper Fiber Texture Overlay */}
        <div
          aria-hidden="true"
          className="paper-grain-overlay pointer-events-none absolute inset-0 z-0 opacity-[0.028]"
        />
        {/* 1.5px Top Reading Progress Hairline */}
        <div className="relative z-20 h-[1.5px] w-full bg-black/[0.06]">
          <div
            className="h-full bg-[#0F4C81] transition-[width] duration-150"
            style={{ width: `${Math.round(scrollProgress * 100)}%` }}
          />
        </div>
        {/* Clean Standalone Reader Top Bar */}
        <header
          className="relative z-20 shrink-0 space-y-2 border-b px-3.5 py-2.5 backdrop-blur-md"
          style={{
            backgroundColor: paperMeta.headerBg,
            borderColor: paperMeta.border,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setWordLookup(null);
                setActivePassageId(null);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-zinc-200/60 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 active:bg-zinc-200"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回
            </button>

            <div className="min-w-0 flex-1 text-center">
              <div className="truncate text-xs font-bold text-zinc-900">
                P{String(activePassage.index).padStart(2, '0')} · {activePassage.title}
              </div>
              <div className="text-[10px] text-zinc-400">
                {activePassage.topic} · {activePassage.wordCount} 词 · {activePassage.difficulty}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  void hapticSelection();
                  setShowTypographyMenu((v) => !v);
                }}
                className={`rounded-lg px-2 py-1 font-editorial-serif text-xs font-bold transition ${
                  showTypographyMenu
                    ? 'bg-[#0F4C81] text-white'
                    : isCharcoalPaper
                      ? 'bg-white/10 text-zinc-200'
                      : 'bg-black/[0.05] text-zinc-700'
                }`}
                aria-label="排版设置"
              >
                Aa
              </button>
              <button
                type="button"
                onClick={() =>
                  void updatePassageProgress(activePassage.id, {
                    starred: !isStarred,
                  })
                }
                className={`rounded-full p-1.5 ${
                  isStarred ? 'text-amber-500' : 'text-zinc-300'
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
            <div className="grid min-w-0 flex-1 grid-cols-4 gap-1 rounded-xl bg-zinc-200/60 p-0.5">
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
                      ? 'bg-white text-[#0F4C81] shadow-2xs'
                      : 'text-zinc-500'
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
                className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-semibold transition ${
                  blindReadMode
                    ? 'bg-zinc-900 text-white'
                    : 'bg-[#0F4C81]/10 text-[#0F4C81]'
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

          {/* Apple Books Style Aa Typography Popover */}
          {showTypographyMenu && (
            <div className="animate-sheet-up apple-card space-y-2.5 rounded-2xl p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-zinc-500">字号</span>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/[0.045] p-0.5">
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
                      onClick={() => updateReaderPrefs({ fontSize: sz.id })}
                      className={`rounded-lg px-3 py-1 text-[11px] font-semibold transition ${
                        readerPrefs.fontSize === sz.id
                          ? 'bg-white text-[#0F4C81] shadow-2xs'
                          : 'text-zinc-500'
                      }`}
                    >
                      {sz.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-zinc-500">行距</span>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/[0.045] p-0.5">
                  {(
                    [
                      { id: 'compact', label: '紧凑' },
                      { id: 'normal', label: '舒适' },
                      { id: 'relaxed', label: '宽松' },
                    ] as const
                  ).map((lh) => (
                    <button
                      key={lh.id}
                      type="button"
                      onClick={() => updateReaderPrefs({ lineHeight: lh.id })}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        readerPrefs.lineHeight === lh.id
                          ? 'bg-white text-[#0F4C81] shadow-2xs'
                          : 'text-zinc-500'
                      }`}
                    >
                      {lh.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-zinc-500">纸色</span>
                <div className="flex items-center gap-1.5">
                  {(['warm', 'sepia', 'charcoal'] as const).map((paperKey) => {
                    const meta = PAPER_THEME_META[paperKey];
                    const active = readerPrefs.paper === paperKey;
                    return (
                      <button
                        key={paperKey}
                        type="button"
                        onClick={() => updateReaderPrefs({ paper: paperKey })}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold transition ${
                          active
                            ? 'border-[#0F4C81] ring-1 ring-[#0F4C81]/30'
                            : 'border-black/10 opacity-80'
                        }`}
                        style={{ backgroundColor: meta.bg, color: meta.text }}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </header>

        {/* Main Independent Scrollable Canvas */}
        <div
          ref={scrollContainerRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const maxScroll = el.scrollHeight - el.clientHeight;
            setScrollProgress(maxScroll > 0 ? Math.min(1, Math.max(0, el.scrollTop / maxScroll)) : 0);
          }}
          className="flex-1 overflow-y-auto overscroll-contain px-4 py-5"
        >
          {toastMsg && (
            <div className="mb-3 rounded-xl bg-zinc-900 px-3 py-1.5 text-center text-xs text-white">
              {toastMsg}
            </div>
          )}

          {readerTab === 'article' && (
            <div className="space-y-5">
              <div className="border-b pb-3.5" style={{ borderColor: paperMeta.border }}>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="rounded bg-[#0F4C81] px-1.5 py-0.5 font-bold text-white">
                    {activePassage.examType}
                  </span>
                  <span style={{ color: paperMeta.muted }}>{activePassage.style}</span>
                </div>
                <h1
                  className="font-editorial-serif mt-1.5 text-lg font-bold leading-snug"
                  style={{ color: paperMeta.text }}
                >
                  {activePassage.title}
                </h1>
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
                  className="apple-card flex items-start justify-between gap-2 rounded-2xl px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-zinc-900">
                        {item.term}
                      </span>
                      {item.pos && (
                        <span className="rounded bg-[#0F4C81]/8 px-1.5 py-0.2 font-mono text-[10px] font-bold text-[#0F4C81]">
                          {item.pos}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => speakWord(item.term, accent)}
                        className="text-zinc-400 hover:text-[#0F4C81]"
                        aria-label={`朗读 ${item.term}`}
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-700">
                      {item.meaning}
                    </div>
                    {item.collocation && (
                      <div className="mt-0.5 text-[11px] text-zinc-500">
                        搭配：<span className="italic">{item.collocation}</span>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleEnqueueVocab(item, activePassage)}
                    className="shrink-0 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[10px] font-semibold text-[#0F4C81] active:bg-zinc-100"
                  >
                    + 抽背
                  </button>
                </div>
              ))}
              {activePassage.derivatives && (
                <div className="apple-card rounded-2xl border-l-2 border-l-[#0F4C81] p-3 text-xs text-zinc-700">
                  <span className="font-bold text-[#0F4C81]">高频派生词：</span>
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
                    className="apple-card space-y-2 rounded-2xl p-3.5"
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
                          className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600"
                        >
                          {showTrans ? '隐藏译文' : '显示译文'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleEnqueueSentence(s, activePassage)
                          }
                          className="rounded-full bg-[#0F4C81]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0F4C81]"
                        >
                          + 抽背
                        </button>
                      </div>
                    </div>
                    <p className="font-editorial-serif text-[13.5px] leading-relaxed font-semibold text-zinc-900">
                      {s.sentence}
                    </p>
                    <div className="space-y-1">
                      {s.notes.map((n, ni) => (
                        <div
                          key={ni}
                          className="text-xs leading-relaxed text-zinc-700"
                        >
                          <span className="font-bold text-[#0F4C81]">
                            【{n.label}】
                          </span>
                          {n.text}
                        </div>
                      ))}
                    </div>
                    {showTrans && s.translation && (
                      <div className="rounded-xl border border-zinc-200/70 bg-[#FAF9F5] p-2.5 text-xs leading-relaxed text-zinc-700">
                        <span className="font-bold text-[#0F4C81]">参考译文：</span>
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
                    className="apple-card rounded-2xl border-l-2 border-l-[#0F4C81] p-3.5 text-xs leading-relaxed text-zinc-700"
                  >
                    <span className="font-bold text-[#0F4C81]">{t.label}：</span>
                    {t.text}
                  </div>
                ))}
              </div>

              <div className="apple-card space-y-1.5 rounded-2xl p-3.5">
                <label className="block text-xs font-bold text-zinc-700">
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
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50 p-2.5 text-xs leading-relaxed outline-none focus:border-[#0F4C81] focus:bg-white"
                />
              </div>
            </div>
          )}
        </div>

        {/* Clean Reader Bottom Footer Bar */}
        <footer className="shrink-0 flex items-center justify-between gap-2 border-t border-zinc-200/80 bg-[#FAF9F5]/95 px-3.5 py-2.5 backdrop-blur-md">
          <button
            type="button"
            disabled={!prevPassage}
            onClick={() => prevPassage && setActivePassageId(prevPassage.id)}
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 disabled:opacity-40"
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
            className={`inline-flex items-center gap-1 rounded-xl px-4 py-1.5 text-xs font-bold transition ${
              currentStatus === 'done'
                ? 'bg-emerald-600 text-white'
                : 'bg-[#0F4C81] text-white'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {currentStatus === 'done' ? '已打卡精读' : '标为已精读'}
          </button>
          <button
            type="button"
            disabled={!nextPassage}
            onClick={() => nextPassage && setActivePassageId(nextPassage.id)}
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 disabled:opacity-40"
          >
            下一篇
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </footer>

        {/* Instant Floating Bottom-Sheet Dictionary Popup (no scrolling needed!) */}
        {wordLookup && (
          <div className="fixed inset-x-0 bottom-0 z-[60] mx-auto w-full max-w-md px-3 pb-3 safe-bottom">
            <div className="animate-sheet-up apple-card rounded-2xl bg-white/95 p-4 shadow-xl backdrop-blur-xl">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-base font-extrabold text-zinc-900">
                    {wordLookup.result.hongbaoshuMatch?.word ||
                      wordLookup.result.journalMatch?.term ||
                      wordLookup.result.query}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      speakWord(
                        wordLookup.result.hongbaoshuMatch?.word ||
                          wordLookup.result.query,
                        accent,
                      )
                    }
                    className="rounded-full bg-[#0F4C81]/10 p-1.5 text-[#0F4C81]"
                    aria-label="朗读单词"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleAccent}
                    className="rounded-full border border-black/[0.08] bg-[#F6F6F3] px-2 py-0.5 text-[10px] font-semibold text-zinc-600"
                    title="切换美音/英音"
                  >
                    {accent === 'en-US' ? '美 US' : '英 UK'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setWordLookup(null)}
                  className="rounded-full p-1 text-zinc-400 hover:bg-zinc-100"
                  aria-label="关闭查词弹窗"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {wordLookup.result.journalMatch && (
                <div className="mt-2.5 rounded-xl border border-zinc-200/80 bg-[#FAF9F5] p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0F4C81]">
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
                      className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#0F4C81] shadow-2xs"
                    >
                      <BookmarkPlus className="h-3 w-3" />
                      入抽背本
                    </button>
                  </div>
                  <div className="mt-1 font-medium text-zinc-800">
                    {wordLookup.result.journalMatch.meaning}
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-500">
                    搭配：{wordLookup.result.journalMatch.collocation}
                  </div>
                </div>
              )}

              {wordLookup.result.hongbaoshuMatch && (
                <div className="mt-2 rounded-xl border border-[#0F4C81]/15 bg-[#0F4C81]/[0.04] p-2.5 text-xs">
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
                      className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#0F4C81] shadow-2xs"
                    >
                      <BookmarkPlus className="h-3 w-3" />
                      收生词抽背
                    </button>
                  </div>
                  <div className="mt-1 text-zinc-700">
                    {wordLookup.result.hongbaoshuMatch.meaning}
                  </div>
                </div>
              )}

              {!wordLookup.result.journalMatch &&
                !wordLookup.result.hongbaoshuMatch && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-zinc-200/70 bg-zinc-50 p-2.5 text-xs text-zinc-600">
                    <span>红宝书未收录该词/专名，可一键问 AI 语境释义</span>
                    <button
                      type="button"
                      onClick={() =>
                        onAskAi({
                          personaId: 'english2',
                          prompt: `请结合下面这句话，帮我讲解单词 "${wordLookup.result.query}" 在考研英语二语境中的准确词义、词根记忆和搭配：\n${wordLookup.contextSentence}`,
                        })
                      }
                      className="shrink-0 rounded-full bg-[#0F4C81] px-2.5 py-1 text-[11px] font-semibold text-white"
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
      {/* Minimalist Editorial Stats Card */}
      <div className="apple-card rounded-2xl p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-medium text-zinc-400">
              外刊精读 · 583 词汇搭配 · 100 长难句
            </div>
            <div className="mt-0.5 text-base font-bold text-zinc-900">
              已精读 {doneCount} / {dataset.passages.length} 篇
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSubTab((t) => (t === 'list' ? 'toolbox' : 'list'))}
            className="shrink-0 rounded-full border border-black/[0.08] bg-zinc-50 px-3 py-1 text-[11px] font-semibold text-zinc-700"
          >
            {subTab === 'list' ? '句型与抽象词' : '返回 25 篇目录'}
          </button>
        </div>
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
          <div
            className="h-full rounded-full bg-[#0F4C81] transition-all"
            style={{
              width: `${Math.round((doneCount / Math.max(1, dataset.passages.length)) * 100)}%`,
            }}
          />
        </div>
      </div>

      {toastMsg && (
        <div className="rounded-xl bg-zinc-900 px-3 py-1.5 text-center text-xs text-white">
          {toastMsg}
        </div>
      )}

      {subTab === 'list' ? (
        <div className="space-y-2.5">
          {/* Search Bar */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索标题、话题、词汇或文中关键词..."
              className="w-full rounded-2xl border border-black/[0.07] bg-white py-2 pl-8 pr-3 text-xs text-zinc-800 outline-none focus:border-[#0F4C81]"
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
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  statusFilter === f.id
                    ? 'bg-zinc-900 text-white'
                    : 'bg-white text-zinc-600 ring-1 ring-black/[0.06]'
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
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                  examTypeFilter === et && et !== 'all'
                    ? 'bg-[#0F4C81] text-white'
                    : 'bg-zinc-100 text-zinc-600'
                }`}
              >
                {et === 'all' ? '不限题型' : et}
              </button>
            ))}
          </div>

          {/* Passage Cards */}
          <div className="space-y-2">
            {filteredPassages.length === 0 ? (
              <div className="apple-card rounded-2xl border-dashed py-10 text-center text-xs text-zinc-400">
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
                    className="apple-card flex w-full items-start justify-between gap-3 rounded-2xl p-3.5 text-left transition active:scale-[0.99]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-bold text-white tabular-nums">
                          {String(p.index).padStart(2, '0')}
                        </span>
                        <span className="rounded bg-[#0F4C81]/8 px-1.5 py-0.5 font-semibold text-[#0F4C81]">
                          {p.topic}
                        </span>
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-600">
                          {p.examType}
                        </span>
                        <span className="text-zinc-400">
                          {p.wordCount}词 · {p.difficulty}
                        </span>
                      </div>
                      <div className="mt-1.5 truncate font-serif text-sm font-bold text-zinc-900">
                        {p.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">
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
          <section className="apple-card space-y-2 rounded-2xl p-4">
            <div className="flex items-center gap-1.5 text-sm font-bold text-zinc-900">
              <Sparkles className="h-4 w-4 text-[#0F4C81]" />
              可直接复用的 12 组作文/翻译高分句型
            </div>
            <div className="space-y-2">
              {dataset.patterns.map((pat) => (
                <div
                  key={pat.index}
                  className="rounded-xl border border-black/[0.05] bg-[#F9F9F7] p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#0F4C81]">
                      {pat.index}. {pat.tag}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(pat.template);
                          showToast('已复制句型模板');
                        }}
                        className="rounded-full bg-white p-1 text-zinc-400 hover:text-[#0F4C81]"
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
                        className="rounded-full bg-[#0F4C81]/8 px-2 py-0.5 text-[10px] font-semibold text-[#0F4C81]"
                      >
                        + 抽背
                      </button>
                    </div>
                  </div>
                  <div className="mt-1 font-serif text-xs text-zinc-800">
                    {pat.template}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 12 Abstract Nouns */}
          <section className="apple-card space-y-2 rounded-2xl p-4">
            <div className="flex items-center gap-1.5 text-sm font-bold text-zinc-900">
              <BookOpen className="h-4 w-4 text-[#0F4C81]" />
              英二阅读高频抽象名词速记（12 词）
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {dataset.abstractNouns.map((n, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[#F6F6F3] px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-bold text-zinc-900">{n.word}</span>
                    <span className="mx-1.5 text-zinc-500">· {n.meaning}</span>
                  </div>
                  <span className="truncate text-[11px] italic text-[#0F4C81]">
                    {n.collocation}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* 20-Day Study Plan */}
          {dataset.studyPlan.length > 0 && (
            <section className="apple-card space-y-2 rounded-2xl p-4">
              <div className="text-sm font-bold text-zinc-900">
                20 天精读推进方案
              </div>
              <div className="space-y-1.5">
                {dataset.studyPlan.map((step, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-black/[0.05] bg-[#F9F9F7] px-3 py-2 text-xs"
                  >
                    <span className="font-bold text-[#0F4C81]">{step.days}：</span>
                    <span className="text-zinc-700">{step.task}</span>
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
