import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import JSZip from 'jszip';
import { MarkdownMath, normalizeMathMarkdown } from '../components/MarkdownMath';
import { hapticLight, hapticSelection, hapticSuccess } from '../utils/haptics';
import { syncStatusBarTheme } from '../utils/statusBar';
import { resolveThemeIsDark } from '../utils/theme';
import { buildSmoothAreaPath, buildSmoothBezierPath } from '../utils/chartPath';
import { isSpeechSynthesisSupported, speakWord } from '../utils/pronunciation';
import {
  clearToastListenersForTest,
  showGlobalToast,
  subscribeGlobalToast,
  type ToastPayload,
} from '../utils/toastBus';
import {
  getAmbientAudioState,
  setAmbientPreset,
  setAmbientVolume,
  startAmbientAudio,
  stopAmbientAudio,
} from '../utils/ambientAudio';
import {
  exportDatabaseBackup,
  importDatabaseBackup,
  initializeDatabase,
  KaoyanDatabase,
  validateBackupPayload,
} from '../db/database';
import {
  buildCompletionPayload,
  buildExplainSystemPrompt,
  buildOpenAiMessages,
  buildProgressContextSummary,
  createThinkTagParser,
  fetchAvailableModels,
  normalizeChatCompletionsUrl,
  normalizeModelsUrl,
  parseSseChunk,
  splitThinkTags,
  validateAiConfig,
} from '../utils/aiClient';
import {
  deleteAiEndpoint,
  getAiEndpointState,
  patchActiveAiEndpoint,
  switchActiveAiEndpoint,
  toggleFavoriteModel,
  upsertAiEndpoint,
} from '../utils/aiEndpoints';
import { effortToIndex, indexToEffort } from '../components/AiModelControls';
import { isNativeSseAvailable } from '../utils/nativeSse';
import { extractDocxText, parseUploadedFile } from '../utils/fileParser';
import { buildQuizOptions, loadHongbaoshuVocab } from '../utils/vocabLoader';
import {
  BUILTIN_MATH2_METHODS,
  MATH2_FORMULAS,
  MATH_FORMULA_CATEGORIES,
} from '../data/math2Data';
import {
  MECH_CARDS,
  MECH_DESIGN_CARDS,
  MECH_PRINCIPLE_CARDS,
} from '../data/mechData';
import { enqueueFlashcardForReview } from '../utils/reviewQueue';
import { applyMirrorUrl, compareVersions } from '../utils/otaUpdater';
import { loadEnglishJournals, lookupJournalWord } from '../utils/journalLoader';
import { formatConversationAsMarkdown, formatMistakesAsMarkdown } from '../utils/noteExport';
import {
  clearBackHandlersForTest,
  dispatchBackAction,
  registerBackHandler,
} from '../utils/backHandler';
import {
  computeElapsedSeconds,
  computeRemainingSeconds,
  formatStopwatchClock,
} from '../utils/pomodoroStorage';
import {
  compressOversizedStoredImages,
  computeStorageFootprint,
  pruneChatImages,
} from '../utils/storageCleaner';
import { calculateNextSrs, formatReviewDueText } from '../utils/srs';
import {
  computeStudyHeatmap,
  computeStudyStreak,
  computeSubjectMasteryPercent,
  formatBytes,
  getDaysUntilExam,
  getShiftedDateKey,
} from '../utils/stats';

describe('SRS 艾宾浩斯间隔重复调度', () => {
  const baseNow = 1_700_000_000_000;
  const initial = {
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: baseNow,
  };

  it('评分为 good 时按 1天 -> 3天 -> 递增节奏推进', () => {
    const step1 = calculateNextSrs(initial, 'good', baseNow);
    expect(step1.intervalDays).toBe(1);
    expect(step1.repetitions).toBe(1);

    const step2 = calculateNextSrs(step1, 'good', baseNow);
    expect(step2.intervalDays).toBe(3);
    expect(step2.repetitions).toBe(2);

    const step3 = calculateNextSrs(step2, 'good', baseNow);
    expect(step3.intervalDays).toBe(8);
    expect(step3.repetitions).toBe(3);
  });

  it('评分为 again 时重置进度并在 10 分钟后重背', () => {
    const step1 = calculateNextSrs(initial, 'easy', baseNow);
    expect(step1.intervalDays).toBe(4);

    const reset = calculateNextSrs(step1, 'again', baseNow);
    expect(reset.repetitions).toBe(0);
    expect(reset.intervalDays).toBe(0);
    expect(reset.nextReviewAt).toBe(baseNow + 10 * 60 * 1000);
    expect(formatReviewDueText(reset.nextReviewAt, baseNow)).toBe('10 分钟后');
  });
});

describe('Dexie 本地数据库初始化与 JSON 导入导出', () => {
  it('首次初始化注入西交大机械专硕考纲、2027-12-19 考期与留空 AI 配置', async () => {
    const testDb = new KaoyanDatabase(`test-seed-${Date.now()}`);
    await initializeDatabase(testDb);

    const settings = await testDb.settings.get('main');
    expect(settings?.targetSchool).toBe('西安交通大学');
    expect(settings?.targetMajor).toBe('机械工程（专硕）');
    expect(settings?.examDate).toBe('2027-12-19');
    expect(settings?.aiConfig.baseUrl).toBe('');
    expect(settings?.aiConfig.apiKey).toBe('');
    expect(settings?.aiConfig.model).toBe('');

    const subjects = await testDb.subjects.toArray();
    expect(subjects.map((s) => s.id).sort()).toEqual([
      'english2',
      'math2',
      'mech-design',
      'politics',
    ]);

    const chapters = await testDb.chapters.toArray();
    expect(chapters.some((c) => c.groupName === '高等数学')).toBe(true);
    expect(chapters.some((c) => c.groupName === '线性代数')).toBe(true);
    expect(chapters.some((c) => c.groupName === '机械原理')).toBe(true);
    expect(chapters.some((c) => c.groupName === '机械设计')).toBe(true);

    await testDb.delete();
  });

  it('支持完整 JSON 导出、可选去图导出与还原导入', async () => {
    const dbA = new KaoyanDatabase(`test-export-${Date.now()}`);
    const dbB = new KaoyanDatabase(`test-import-${Date.now()}`);
    await initializeDatabase(dbA);

    await dbA.mistakes.add({
      id: 'm-1',
      subjectId: 'mech-design',
      title: '斜齿轮轴向力方向判错',
      questionText: '右旋主动斜齿轮顺时针旋转',
      answerNote: '用右手定则判断主动轮轴向力',
      imageDataUrl: 'data:image/jpeg;base64,AAAA',
      errorReason: '概念不清',
      intervalDays: 1,
      easeFactor: 2.5,
      repetitions: 1,
      nextReviewAt: Date.now(),
      createdAt: Date.now(),
    });

    const fullBackup = await exportDatabaseBackup(dbA, { includeImages: true });
    expect(fullBackup.data.mistakes[0].imageDataUrl).toBe('data:image/jpeg;base64,AAAA');

    const liteBackup = await exportDatabaseBackup(dbA, { includeImages: false });
    expect(liteBackup.data.mistakes[0].imageDataUrl).toBeUndefined();

    const { counts } = await importDatabaseBackup(fullBackup, dbB);
    expect(counts.mistakes).toBe(1);
    const restored = await dbB.mistakes.get('m-1');
    expect(restored?.title).toBe('斜齿轮轴向力方向判错');
    expect(restored?.imageDataUrl).toBe('data:image/jpeg;base64,AAAA');

    expect(() => validateBackupPayload({ app: 'other' })).toThrow();

    await dbA.delete();
    await dbB.delete();
  });
});

describe('AI 客户端与统计工具', () => {
  it('未填写 AI 接口时给出明确中文提示，并能正确规范化接口 URL', () => {
    expect(
      validateAiConfig({
        baseUrl: '',
        apiKey: '',
        model: '',
        temperature: 0.4,
        includeProgressContext: true,
      }),
    ).toContain('Base URL');

    expect(normalizeChatCompletionsUrl('https://api.example.com/v1/')).toBe(
      'https://api.example.com/v1/chat/completions',
    );
    expect(normalizeChatCompletionsUrl('https://api1.feiyuapi.top')).toBe(
      'https://api1.feiyuapi.top/v1/chat/completions',
    );
    expect(normalizeChatCompletionsUrl('https://api.example.com/v1/chat/completions')).toBe(
      'https://api.example.com/v1/chat/completions',
    );
    expect(normalizeModelsUrl('https://api.example.com/v1/')).toBe(
      'https://api.example.com/v1/models',
    );
    expect(normalizeModelsUrl('https://api1.feiyuapi.top')).toBe(
      'https://api1.feiyuapi.top/v1/models',
    );
    expect(normalizeModelsUrl('https://api.example.com/v1/chat/completions')).toBe(
      'https://api.example.com/v1/models',
    );
  });

  it('能通过 /models 接口自动拉取、去重并排序可用模型列表', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { id: 'qwen-vl-max' },
            { id: 'deepseek-chat' },
            { id: 'deepseek-chat' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const models = await fetchAvailableModels('https://api.example.com/v1', 'sk-test-key');
    expect(models).toEqual(['deepseek-chat', 'qwen-vl-max']);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.example.com/v1/models',
      expect.objectContaining({ method: 'GET' }),
    );
    fetchSpy.mockRestore();
  });

  it('正确解析分片 SSE 流式数据（含思考过程）与思考强度请求参数', () => {
    const chunk1 =
      'data: {"choices":[{"delta":{"reasoning_content":"先看分母阶数"}}]}\n\n' +
      'data: {"choices":[{"delta":{"content":"高数"}}]}\n\n' +
      'data: {"choices":[{"delta":{"content":"极限"}}';
    const r1 = parseSseChunk(chunk1);
    expect(r1.reasoningDeltas).toEqual(['先看分母阶数']);
    expect(r1.deltas).toEqual(['高数']);
    expect(r1.done).toBe(false);

    const chunk2 = r1.rest + ']}\n\ndata: [DONE]\n\n';
    const r2 = parseSseChunk(chunk2);
    expect(r2.deltas).toEqual(['极限']);
    expect(r2.done).toBe(true);

    const autoPayload = buildCompletionPayload({
      model: 'gpt-4o-mini',
      messages: [],
      temperature: 0.4,
      stream: true,
      reasoningEffort: 'auto',
    });
    expect(autoPayload.reasoning_effort).toBeUndefined();

    const highPayload = buildCompletionPayload({
      model: 'o3-mini',
      messages: [],
      temperature: 0.4,
      stream: true,
      reasoningEffort: 'high',
    });
    expect(highPayload.reasoning_effort).toBe('high');

    const msgs = buildOpenAiMessages({
      personaId: 'mech',
      history: [
        {
          role: 'user',
          content: '帮我分析这道齿轮受力图',
          imageDataUrl: 'data:image/jpeg;base64,XYZ',
        },
      ],
      contextSummary: '【考生实时本地备考数据】测试',
    });
    expect(msgs[0].role).toBe('system');
    expect(Array.isArray(msgs[1].content)).toBe(true);
  });

  it('流式 <think>...</think> 跨 chunk 拆解与非流式剥离正确无泄露', () => {
    const parser = createThinkTagParser();
    const chunks = ['先看', '<th', 'ink>', '第一步推导', '</th', 'ink>', '\n最终答案 $x=1$'];
    let content = '';
    let reasoning = '';
    for (const c of chunks) {
      const res = parser.push(c);
      content += res.contentDelta;
      reasoning += res.reasoningDelta;
    }
    const tail = parser.flush();
    content += tail.contentDelta;
    reasoning += tail.reasoningDelta;

    expect(reasoning).toBe('第一步推导');
    expect(content).toBe('先看\n最终答案 $x=1$');

    const nonStream = splitThinkTags('<think>先分析条件\n再求导</think>\n\n结论为 $e^x$。');
    expect(nonStream.reasoning).toBe('先分析条件\n再求导');
    expect(nonStream.content).toBe('结论为 $e^x$。');
  });

  it('buildOpenAiMessages 对早期轮次图片与长文档进行上下文瘦身', () => {
    const longDocText = '甲'.repeat(800);
    const msgs = buildOpenAiMessages({
      personaId: 'explain',
      history: [
        {
          role: 'user',
          content: '第一道题',
          imageDataUrl: 'data:image/jpeg;base64,OLD_IMG',
          attachments: [
            {
              id: 'doc-1',
              kind: 'document',
              name: '早期讲义.pdf',
              mimeType: 'application/pdf',
              size: 1024,
              extractedText: longDocText,
            },
          ],
        },
        {
          role: 'assistant',
          content: '第一道题讲解完成',
        },
        {
          role: 'user',
          content: '第二道题',
          imageDataUrl: 'data:image/jpeg;base64,RECENT_IMG',
        },
        {
          role: 'assistant',
          content: '第二道题讲解完成',
        },
        {
          role: 'user',
          content: '第二步再讲细一点',
        },
      ],
    });

    // system(0), user1(1), assistant1(2), user2(3), assistant2(4), user3(5)
    expect(typeof msgs[1].content).toBe('string');
    expect(String(msgs[1].content)).toContain('[早期轮次图片已省略以加快响应]');
    expect(String(msgs[1].content)).toContain('早期文档正文已截断');
    expect(String(msgs[1].content)).not.toContain('OLD_IMG');
    expect(String(msgs[1].content).length).toBeLessThan(400);

    // 最近一轮含图消息保留完整 image_url
    expect(Array.isArray(msgs[3].content)).toBe(true);
    // 最新一条纯文本追问完整保留
    expect(msgs[5].content).toBe('第二步再讲细一点');
  });

  it('准确计算距离 2027-12-19 倒计时天数、章节掌握度与进度摘要', () => {
    const refDate = new Date(2026, 11, 9); // 2026-12-09
    expect(getDaysUntilExam('2027-12-19', refDate)).toBe(375);

    const pct = computeSubjectMasteryPercent(
      [
        {
          id: '1',
          subjectId: 'math2',
          groupName: '高数',
          title: '极限',
          keyPoints: [],
          mastery: 3,
          note: '',
          order: 1,
          updatedAt: 0,
        },
        {
          id: '2',
          subjectId: 'math2',
          groupName: '高数',
          title: '积分',
          keyPoints: [],
          mastery: 1,
          note: '',
          order: 2,
          updatedAt: 0,
        },
      ],
      'math2',
    );
    expect(pct).toBe(67);

    const summary = buildProgressContextSummary({
      settings: {
        id: 'main',
        targetSchool: '西安交通大学',
        targetMajor: '机械工程（专硕）',
        examDate: '2027-12-19',
        dailyGoalMinutes: 360,
        pomodoroMinutes: 45,
        motto: '',
        aiConfig: {
          baseUrl: '',
          apiKey: '',
          model: '',
          temperature: 0.4,
          includeProgressContext: true,
        },
      },
      subjects: [
        {
          id: 'math2',
          name: '数学二',
          shortName: '数二',
          subtitle: '',
          color: '#0F4C81',
          targetScore: 125,
          enabled: true,
          order: 1,
        },
      ],
      chapters: [],
      mistakes: [],
      todayFocusMinutes: 90,
      now: refDate,
    });
    expect(summary).toContain('375 天');
    expect(summary).toContain('西安交通大学');
  });
});

describe('AI 讲解文件解析与多附件消息拼装', () => {
  it('能正确解析 TXT/Markdown 与 Word (.docx) 文档，并拒绝不支持格式', async () => {
    const txtFile = new File(['极限与泰勒展开笔记内容'], 'math-notes.md', {
      type: 'text/markdown',
    });
    const parsedTxt = await parseUploadedFile(txtFile);
    expect(parsedTxt.kind).toBe('document');
    expect(parsedTxt.extractedText).toContain('极限与泰勒展开笔记内容');

    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>西交大802机械设计基础真题</w:t></w:r></w:p><w:p><w:r><w:t>求齿轮传动比</w:t></w:r></w:p></w:body></w:document>',
    );
    const docxBuffer = await zip.generateAsync({ type: 'arraybuffer' });
    const docxText = await extractDocxText(docxBuffer);
    expect(docxText).toBe('西交大802机械设计基础真题\n求齿轮传动比');

    const badFile = new File(['binary'], 'archive.exe', {
      type: 'application/octet-stream',
    });
    await expect(parseUploadedFile(badFile)).rejects.toThrow('暂不支持');
  });

  it('同时携带文档附件与图片时，正确生成多模态讲解消息和系统提示词', () => {
    const sysPrompt = buildExplainSystemPrompt({
      subjectLabel: '机械设计基础',
      mode: 'hint',
    });
    expect(sysPrompt).toContain('启发提示');
    expect(sysPrompt).toContain('机械设计基础');

    const msgs = buildOpenAiMessages({
      personaId: 'explain',
      customSystemPrompt: sysPrompt,
      history: [
        {
          role: 'user',
          content: '请帮我讲一下文件里的第一题',
          attachments: [
            {
              id: 'a1',
              name: '802真题.pdf',
              mimeType: 'application/pdf',
              size: 10240,
              kind: 'document',
              pageCount: 2,
              extractedText: '计算图示平面机构的自由度',
            },
            {
              id: 'a2',
              name: 'question.jpg',
              mimeType: 'image/jpeg',
              size: 4096,
              kind: 'image',
              dataUrl: 'data:image/jpeg;base64,IMG123',
            },
          ],
        },
      ],
    });

    expect(msgs[0].content).toContain('启发提示');
    expect(Array.isArray(msgs[1].content)).toBe(true);
    const parts = msgs[1].content as Array<{ type: string; text?: string }>;
    expect(parts[0].text).toContain('【附件文档：802真题.pdf（共 2 页）】');
    expect(parts[0].text).toContain('计算图示平面机构的自由度');
    expect(parts[1].type).toBe('image_url');
  });
});

describe('2027 考研英语红宝书 6551 词库与测验工具', () => {
  it('完整无损加载全部 6551 词与 59 单元，含 4 个分册与校订词条', async () => {
    const dataset = await loadHongbaoshuVocab();
    expect(dataset.total).toBe(6551);
    expect(dataset.units.length).toBe(59);

    const byBook = Object.fromEntries(dataset.books.map((b) => [b.id, b.count]));
    expect(byBook).toEqual({
      core: 1856,
      basic: 2500,
      simple: 1180,
      extra: 1015,
    });

    expect(dataset.words[0].word).toBe('radiate');
    expect(dataset.words.some((w) => w.word === 'air-conditioning')).toBe(true);
    expect(dataset.words.some((w) => w.word === 'over-the-counter')).toBe(true);

    const quiz = buildQuizOptions(dataset.words[0], dataset.words, 4);
    expect(quiz.length).toBe(4);
    expect(quiz.some((q) => q.id === dataset.words[0].id)).toBe(true);
    expect(new Set(quiz.map((q) => q.word.toLowerCase())).size).toBe(4);
  });
});

describe('数学二公式结论库、套路库与模考记录存储', () => {
  it('完整导入速查大全全部 45 张公式概念卡（覆盖 8 章），且初始抽背本保持 0 积压', async () => {
    expect(MATH2_FORMULAS.length).toBe(45);
    for (const cat of MATH_FORMULA_CATEGORIES) {
      expect(MATH2_FORMULAS.some((f) => f.category === cat)).toBe(true);
    }
    expect(BUILTIN_MATH2_METHODS.some((m) => m.groupName === '高等数学')).toBe(true);
    expect(BUILTIN_MATH2_METHODS.some((m) => m.groupName === '线性代数')).toBe(true);

    // Fresh DB starts with 0 flashcards (on-demand review deck)
    const testDb = new KaoyanDatabase(`test-h2-cards-${Date.now()}`);
    await initializeDatabase(testDb);
    const initialFlashcards = await testDb.flashcards.toArray();
    expect(initialFlashcards.length).toBe(0);
    await testDb.delete();
  });

  it('支持模考成绩、公式掌握度与自定义套路随 JSON 备份完整导出与恢复', async () => {
    const dbA = new KaoyanDatabase(`test-math-a-${Date.now()}`);
    const dbB = new KaoyanDatabase(`test-math-b-${Date.now()}`);
    await initializeDatabase(dbA);

    await dbA.mathFormulaProgress.put({
      formulaId: MATH2_FORMULAS[0].id,
      mastery: 2,
      starred: true,
      reviewCount: 3,
      updatedAt: Date.now(),
    });
    await dbA.mathExamRecords.add({
      id: 'exam-2024',
      paperTitle: '2024 考研数学二真题',
      category: '真题',
      dateKey: '2026-12-09',
      choiceScore: 45,
      fillScore: 25,
      essayScore: 58,
      totalScore: 128,
      durationMinutes: 165,
      weakTags: ['中值定理证明'],
      note: '线代全对，中值定理扣 6 分',
      createdAt: Date.now(),
    });
    await dbA.mathMethods.add({
      id: 'mm-custom-1',
      groupName: '高等数学',
      trigger: '见到含变限积分的极限',
      steps: '优先等价替换分母后洛必达一次',
      isBuiltin: false,
      createdAt: Date.now(),
    });

    const backup = await exportDatabaseBackup(dbA);
    expect(backup.version).toBe(4);
    expect(backup.data.mathExamRecords?.length).toBe(1);

    await importDatabaseBackup(backup, dbB);
    const restoredExam = await dbB.mathExamRecords.get('exam-2024');
    expect(restoredExam?.totalScore).toBe(128);
    const restoredFormula = await dbB.mathFormulaProgress.get(MATH2_FORMULAS[0].id);
    expect(restoredFormula?.mastery).toBe(2);
    const restoredMethod = await dbB.mathMethods.get('mm-custom-1');
    expect(restoredMethod?.trigger).toContain('变限积分');

    await dbA.delete();
    await dbB.delete();
  });
});

describe('机械原理与机械设计 65 张知识点记忆卡 & 按需入队抽背', () => {
  it('完整导入机械原理 26 卡与机械设计 39 卡，并支持按需加入抽背本不重复', async () => {
    expect(MECH_PRINCIPLE_CARDS.length).toBe(26);
    expect(MECH_DESIGN_CARDS.length).toBe(39);
    expect(MECH_CARDS.length).toBe(65);
    expect(MECH_PRINCIPLE_CARDS.some((c) => c.title.includes('自由度'))).toBe(true);
    expect(MECH_DESIGN_CARDS.some((c) => c.title.includes('螺栓组'))).toBe(true);

    const r1 = await enqueueFlashcardForReview({
      id: 'review-mech-p-3',
      subjectId: 'mech-design',
      category: '机械原理',
      front: '2.2 平面机构自由度计算',
      back: '$$F=3n-2P_L-P_H$$',
    });
    expect(r1).toBe('added');

    const r2 = await enqueueFlashcardForReview(
      {
        id: 'review-mech-p-3',
        subjectId: 'mech-design',
        category: '机械原理',
        front: '2.2 平面机构自由度计算',
        back: '$$F=3n-2P_L-P_H$$',
      },
      { resetDueNow: true },
    );
    expect(r2).toBe('updated');
  });

  it('热更新版本号比对与国内 GitHub 镜像 URL 拼接正确', () => {
    expect(compareVersions('1.0.10', '1.0.2')).toBe(1);
    expect(compareVersions('1.0.2', '1.0.2')).toBe(0);
    expect(compareVersions('1.0.1', '1.0.2')).toBe(-1);

    const mirrored = applyMirrorUrl(
      'https://github.com/z2976636392-hash/selfproving/releases/download/ota-latest/dist.zip',
      {
        manifestUrl: '',
        autoCheck: true,
        useChinaMirror: true,
        mirrorPrefix: 'https://gh-proxy.com/',
      },
    );
    expect(mirrored).toBe(
      'https://gh-proxy.com/https://github.com/z2976636392-hash/selfproving/releases/download/ota-latest/dist.zip',
    );
  });

  it('机械原理/机械设计 65 卡与数二 45 卡全部通过 MarkdownMath 无错渲染且块公式正确升格为 katex-display', () => {
    const stripKatexSpans = (html: string): string => {
      let out = '';
      let i = 0;
      while (i < html.length) {
        if (
          html.startsWith('<span class="katex"', i) ||
          html.startsWith('<span class="katex-display"', i)
        ) {
          const isDisplay = html.startsWith('<span class="katex-display"', i);
          let depth = 0;
          let j = i;
          while (j < html.length) {
            if (html.startsWith('<span', j)) {
              depth++;
              j += 5;
            } else if (html.startsWith('</span>', j)) {
              depth--;
              j += 7;
              if (depth === 0) break;
            } else {
              j++;
            }
          }
          out += isDisplay ? ' [DISPLAY] ' : ' [INLINE] ';
          i = j;
        } else {
          out += html[i++];
        }
      }
      return out;
    };

    // normalizeMathMarkdown keeps fenced code blocks untouched
    const withCode = '```tex\n$$a+b$$\n```\n\n$$c+d$$';
    const norm = normalizeMathMarkdown(withCode);
    expect(norm).toContain('```tex\n$$a+b$$\n```');
    expect(norm).toContain('$$\nc+d\n$$');

    for (const card of MECH_CARDS) {
      const html = renderToStaticMarkup(
        React.createElement(MarkdownMath, { content: card.content }),
      );
      expect(html, `KaTeX error in ${card.id}`).not.toContain('katex-error');
      expect(html, `Literal <br> in ${card.id}`).not.toContain('&lt;br');
      expect(html, `Unintended <pre> in ${card.id}`).not.toContain('<pre>');

      const stripped = stripKatexSpans(html);
      const plainText = stripped.replace(/<[^>]+>/g, '');
      expect(plainText, `Unparsed $ in ${card.id}`).not.toContain('$');
      expect(plainText, `Unparsed ** in ${card.id}`).not.toContain('**');

      const expectedDisplay = (card.content.match(/\$\$[\s\S]*?\$\$/g) || []).length;
      const actualDisplay = (stripped.match(/\[DISPLAY\]/g) || []).length;
      expect(actualDisplay, `Display math mismatch in ${card.id}`).toBe(expectedDisplay);
    }

    for (const formula of MATH2_FORMULAS) {
      const html = renderToStaticMarkup(
        React.createElement(MarkdownMath, { content: formula.formula }),
      );
      expect(html, `KaTeX error in ${formula.id}`).not.toContain('katex-error');

      const stripped = stripKatexSpans(html);
      const plainText = stripped.replace(/<[^>]+>/g, '');
      expect(plainText, `Unparsed $ in ${formula.id}`).not.toContain('$');

      const expectedDisplay = (formula.formula.match(/\$\$[\s\S]*?\$\$/g) || []).length;
      const actualDisplay = (stripped.match(/\[DISPLAY\]/g) || []).length;
      expect(actualDisplay, `Display math mismatch in ${formula.id}`).toBe(expectedDisplay);
    }
  });

  it('AI 助教输出的 \\(...\\)、行内/多行 \\[...\\]、粗体包公式与裸 aligned 环境全部无错渲染', () => {
    const aiReply = [
      '【分步推导】',
      '设 \\[ I=\\int \\frac{x\\ln\\left(x+\\sqrt{1+x^2}\\right)}{\\sqrt{1+x^2}}\\,dx. \\]',
      '令 \\[ u=\\ln\\left(x+\\sqrt{1+x^2}\\right), \\qquad dv=\\frac{x}{\\sqrt{1+x^2}}dx. \\]',
      '由分部积分公式 \\[ \\int u\\,dv=uv-\\int v\\,du, \\] 得 \\[ I=\\sqrt{1+x^2}\\ln\\left(x+\\sqrt{1+x^2}\\right)-\\int \\sqrt{1+x^2}\\cdot \\frac{dx}{\\sqrt{1+x^2}}. \\]',
      '**所以 \\[ \\boxed{ \\int \\frac{x\\ln\\left(x+\\sqrt{1+x^2}\\right)}{\\sqrt{1+x^2}}\\,dx = \\sqrt{1+x^2}\\ln\\left(x+\\sqrt{1+x^2}\\right)-x+C } \\]** 其中 \\(C\\) 为任意常数。',
      '',
      '1. 分部积分的关键选择：\\[ dv=\\frac{x}{\\sqrt{1+x^2}}dx \\] 因为 \\[ \\int \\frac{x}{\\sqrt{1+x^2}}dx=\\sqrt{1+x^2}+C. \\]',
      '2. 对数函数求导：\\(\\left[\\ln(x+\\sqrt{1+x^2})\\right]\' = \\frac{1}{\\sqrt{1+x^2}}\\)。',
      '',
      '\\begin{aligned} a &= b + c \\\\ d &= e + f \\end{aligned}',
      '',
      '```tex',
      '\\[ keep_in_code_block \\] and \\(x\\)',
      '```',
    ].join('\n');

    const html = renderToStaticMarkup(
      React.createElement(MarkdownMath, { content: aiReply }),
    );
    expect(html).not.toContain('katex-error');
    // Code block must stay intact
    expect(html).toContain('\\[ keep_in_code_block \\]');
    // Remove code block and KaTeX spans to verify zero raw LaTeX leakage in prose
    const withoutCode = html.replace(/<pre>[\s\S]*?<\/pre>/g, '');
    const withoutKatex = withoutCode
      .replace(/<span class="katex-display">[\s\S]*?<\/span><\/span><\/span>/g, '')
      .replace(/<span class="katex">[\s\S]*?<\/span><\/span>/g, '');
    expect(withoutKatex).not.toContain('\\frac');
    expect(withoutKatex).not.toContain('\\sqrt');
    expect(withoutKatex).not.toContain('\\boxed');
    expect(withoutKatex).not.toContain('(C)');
    expect(withoutKatex).not.toContain('**');
    // Must render both display equations and inline equations
    expect((html.match(/class="katex-display"/g) || []).length).toBeGreaterThanOrEqual(8);
    expect((html.match(/class="katex"/g) || []).length).toBeGreaterThanOrEqual(10);
  });
});

describe('多 API 端口共存、独立模型缓存与自由切换', () => {
  it('旧版单端口配置自动无损迁移，并支持新增多端口、独立模型缓存、切换与删除', () => {
    const legacyConfig = {
      baseUrl: 'https://api1.feiyuapi.top',
      apiKey: 'sk-feiyu-1',
      model: 'gpt-6.2-sol',
      temperature: 0.4,
      includeProgressContext: true,
      reasoningEffort: 'low' as const,
      availableModels: ['gpt-6.2-sol', 'gemini-2.5-pro'],
    };

    const migrated = getAiEndpointState(legacyConfig);
    expect(migrated.endpoints.length).toBe(1);
    expect(migrated.activeEndpoint?.name).toBe('api1.feiyuapi.top');
    expect(migrated.activeEndpoint?.model).toBe('gpt-6.2-sol');

    // Add second endpoint
    const added = upsertAiEndpoint(legacyConfig, {
      name: 'DeepSeek 官方',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-ds-2',
      model: 'deepseek-reasoner',
      availableModels: ['deepseek-chat', 'deepseek-reasoner'],
    });
    expect(added.nextConfig.endpoints?.length).toBe(2);
    expect(added.nextConfig.baseUrl).toBe('https://api.deepseek.com/v1');
    expect(added.nextConfig.model).toBe('deepseek-reasoner');
    expect(added.nextConfig.availableModels).toEqual([
      'deepseek-chat',
      'deepseek-reasoner',
    ]);

    // Switch back to first endpoint -> restores first endpoint's URL, Key, model & model list
    const firstId = added.nextConfig.endpoints![0].id;
    const switchedBack = switchActiveAiEndpoint(added.nextConfig, firstId);
    expect(switchedBack.baseUrl).toBe('https://api1.feiyuapi.top');
    expect(switchedBack.apiKey).toBe('sk-feiyu-1');
    expect(switchedBack.model).toBe('gpt-6.2-sol');
    expect(switchedBack.availableModels).toEqual(['gpt-6.2-sol', 'gemini-2.5-pro']);

    // Patching model on active endpoint does not clobber the other endpoint
    const patched = patchActiveAiEndpoint(switchedBack, {
      model: 'gemini-2.5-pro',
      reasoningEffort: 'high',
    });
    expect(patched.model).toBe('gemini-2.5-pro');
    expect(patched.reasoningEffort).toBe('high');
    expect(patched.endpoints?.[1].model).toBe('deepseek-reasoner');

    // Deleting active endpoint falls back cleanly to remaining endpoint
    const afterDelete = deleteAiEndpoint(patched, firstId);
    expect(afterDelete.endpoints?.length).toBe(1);
    expect(afterDelete.baseUrl).toBe('https://api.deepseek.com/v1');
    expect(afterDelete.model).toBe('deepseek-reasoner');
  });
});

describe('专注热力图、防锁屏计时、笔记导出、流式增强与图片瘦身', () => {
  it('准确计算连续打卡天数、12 周热力图强度与防锁屏剩余秒数', () => {
    const refNow = new Date(2026, 11, 10, 12, 0, 0); // 2026-12-10
    const d0 = getShiftedDateKey(0, refNow);
    const d1 = getShiftedDateKey(-1, refNow);
    const d2 = getShiftedDateKey(-2, refNow);
    const d5 = getShiftedDateKey(-5, refNow);

    const sessions = [
      { id: 'f1', subjectId: 'math2', durationMinutes: 90, dateKey: d0, completedAt: 1 },
      { id: 'f2', subjectId: 'english2', durationMinutes: 160, dateKey: d1, completedAt: 2 },
      { id: 'f3', subjectId: 'mech-design', durationMinutes: 45, dateKey: d2, completedAt: 3 },
      { id: 'f4', subjectId: 'math2', durationMinutes: 30, dateKey: d5, completedAt: 4 },
    ];

    const streak = computeStudyStreak(sessions, refNow);
    expect(streak.currentStreak).toBe(3);
    expect(streak.longestStreak).toBe(3);
    expect(streak.activeDays).toBe(4);
    expect(streak.totalMinutes).toBe(325);

    const heatmap = computeStudyHeatmap(sessions, 12, refNow);
    expect(heatmap.length).toBe(12);
    expect(heatmap.every((col) => col.length === 7)).toBe(true);
    const allCells = heatmap.flat();
    expect(allCells.find((c) => c.dateKey === d1)?.level).toBe(3); // 160m -> level 3

    // Timestamp-based countdown across 15 minutes of screen lock
    const startTs = 1_700_000_000_000;
    const state = {
      isRunning: true,
      endAt: startTs + 45 * 60 * 1000,
      pausedRemainingSeconds: 45 * 60,
    };
    expect(computeRemainingSeconds(state, startTs + 15 * 60 * 1000)).toBe(30 * 60);
    expect(computeRemainingSeconds(state, startTs + 46 * 60 * 1000)).toBe(0);

    // Timestamp-based count-up stopwatch across pause & screen lock
    expect(
      computeElapsedSeconds(
        { isRunning: false, startedAt: null, accumulatedSeconds: 125 },
        startTs + 60_000,
      ),
    ).toBe(125);
    expect(
      computeElapsedSeconds(
        { isRunning: true, startedAt: startTs, accumulatedSeconds: 125 },
        startTs + 15 * 60 * 1000,
      ),
    ).toBe(125 + 15 * 60);
    expect(formatStopwatchClock(0)).toBe('00:00');
    expect(formatStopwatchClock(125)).toBe('02:05');
    expect(formatStopwatchClock(3665)).toBe('01:01:05');
  });

  it('SSE 流式解析兼容数组 content 分片与 message 回退格式，并能导出标准 Markdown 笔记', () => {
    const sse = [
      'data: {"choices":[{"delta":{"content":[{"text":"分步"},{"text":"推导"}]}}]}',
      'data: {"choices":[{"message":{"content":"结论：$F=ma$"}}]}',
      'data: [DONE]',
      '',
    ].join('\n');
    const parsed = parseSseChunk(sse);
    expect(parsed.deltas).toEqual(['分步推导', '结论：$F=ma$']);
    expect(parsed.done).toBe(true);

    const md = formatConversationAsMarkdown({
      title: '定积分换元技巧',
      sectionLabel: 'AI 讲解 · 数学二',
      messages: [
        {
          id: 'm1',
          sessionId: 's1',
          role: 'user',
          content: '为什么这里令 $x = \\tan t$？',
          createdAt: 1_700_000_000_000,
        },
        {
          id: 'm2',
          sessionId: 's1',
          role: 'assistant',
          content: '因为 $1+\\tan^2 t = \\sec^2 t$。',
          createdAt: 1_700_000_005_000,
        },
      ],
    });
    expect(md).toContain('# 定积分换元技巧');
    expect(md).toContain('## 1. 我的提问');
    expect(md).toContain('1+\\tan^2 t = \\sec^2 t');

    const mMd = formatMistakesAsMarkdown({
      mistakes: [
        {
          id: 'mk1',
          subjectId: 'math2',
          title: '漏加积分常数 C',
          questionText: '$$\\int dx = x$$',
          answerNote: '不定积分必须加 $+C$',
          errorReason: '计算失误',
          intervalDays: 1,
          easeFactor: 2.5,
          repetitions: 1,
          nextReviewAt: 1,
          createdAt: 1,
        },
      ],
      subjects: [
        {
          id: 'math2',
          name: '数学二',
          shortName: '数二',
          subtitle: '',
          color: '#0F4C81',
          targetScore: 125,
          enabled: true,
          order: 1,
        },
      ],
      filterLabel: '数二 · 计算失误',
    });
    expect(mMd).toContain('漏加积分常数 C');
    expect(mMd).toContain('计算失误');
  });

  it('精准统计存储占用、清理 30 天前对话图（保留错题图与文字）并支持大图瘦身压缩', async () => {
    const testDb = new KaoyanDatabase(`test-cleaner-${Date.now()}`);
    await initializeDatabase(testDb);

    const now = 1_700_000_000_000;
    const oldTs = now - 40 * 24 * 60 * 60 * 1000;
    const bigUrl = 'data:image/jpeg;base64,' + 'A'.repeat(2000);
    const oldChatUrl = 'data:image/jpeg;base64,' + 'B'.repeat(1500);
    const recentChatUrl = 'data:image/jpeg;base64,' + 'C'.repeat(600);

    await testDb.mistakes.add({
      id: 'mk-img-1',
      subjectId: 'mech-design',
      title: '斜齿轮受力图',
      questionText: '右旋主动轮',
      answerNote: '右手定则',
      imageDataUrl: bigUrl,
      errorReason: '概念不清',
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
      nextReviewAt: now,
      createdAt: oldTs,
    });

    await testDb.chatMessages.bulkAdd([
      {
        id: 'cm-old',
        sessionId: 's1',
        role: 'user',
        content: '40天前的问答题',
        imageDataUrl: oldChatUrl,
        createdAt: oldTs,
      },
      {
        id: 'cm-new',
        sessionId: 's1',
        role: 'user',
        content: '今天的问答题',
        attachments: [
          {
            id: 'att1',
            name: 'today.jpg',
            mimeType: 'image/jpeg',
            size: 600,
            kind: 'image',
            dataUrl: recentChatUrl,
          },
        ],
        createdAt: now - 3600 * 1000,
      },
    ]);

    const mistakes = await testDb.mistakes.toArray();
    const chatMsgs = await testDb.chatMessages.toArray();
    const fp = computeStorageFootprint({
      mistakes,
      chatMessages: chatMsgs,
      now,
      olderThanDays: 30,
      oversizedThresholdBytes: 1000,
    });
    expect(fp.mistakeImageCount).toBe(1);
    expect(fp.chatImageCount).toBe(2);
    expect(fp.oldChatImageCount).toBe(1);
    expect(fp.oversizedImageCount).toBe(2);
    expect(formatBytes(fp.totalBytes)).toContain('KB');

    // Prune >30d chat images: clears oldChatUrl, preserves recentChatUrl, text & mistake image
    const pruned = await pruneChatImages(testDb, { olderThanDays: 30, now });
    expect(pruned.updatedMessages).toBe(1);
    expect(pruned.freedBytes).toBeGreaterThan(1400);

    const oldAfter = await testDb.chatMessages.get('cm-old');
    expect(oldAfter?.imageDataUrl).toBeUndefined();
    expect(oldAfter?.content).toBe('40天前的问答题');
    const newAfter = await testDb.chatMessages.get('cm-new');
    expect(newAfter?.attachments?.[0].dataUrl).toBe(recentChatUrl);
    const mistakeAfter = await testDb.mistakes.get('mk-img-1');
    expect(mistakeAfter?.imageDataUrl).toBe(bigUrl);

    // Compress oversized images (> 1000B)
    const compressed = await compressOversizedStoredImages(
      testDb,
      async () => 'data:image/jpeg;base64,SMALL',
      { thresholdBytes: 1000 },
    );
    expect(compressed.compressedCount).toBe(1);
    expect(compressed.savedBytes).toBeGreaterThan(1900);
    const mistakeCompressed = await testDb.mistakes.get('mk-img-1');
    expect(mistakeCompressed?.imageDataUrl).toBe('data:image/jpeg;base64,SMALL');

    await testDb.delete();
  });

  it('完整无损加载 25 篇英语二外刊、583 词汇搭配、100 长难句，并支持红宝书词形还原点词与备份恢复', async () => {
    const jData = await loadEnglishJournals();
    expect(jData.passages.length).toBe(25);
    expect(jData.patterns.length).toBe(12);
    expect(jData.abstractNouns.length).toBe(12);
    expect(jData.studyPlan.length).toBe(5);

    const totalVocab = jData.passages.reduce((s, p) => s + p.vocab.length, 0);
    const totalSentences = jData.passages.reduce((s, p) => s + p.sentences.length, 0);
    expect(totalVocab).toBe(583);
    expect(totalSentences).toBe(100);
    expect(jData.passages[0].title).toBe('The Four-Day Week Experiment');
    expect(jData.passages[24].title).toBe('The Psychology of Free Shipping');

    // Stemming + Hongbaoshu lookup test
    const vocabDataset = await loadHongbaoshuVocab();
    const hbMap = new Map(vocabDataset.words.map((w) => [w.word.toLowerCase(), w]));
    const lookup1 = lookupJournalWord('cancelled,', jData.passages[1].vocab, hbMap);
    expect(lookup1.query).toBe('cancelled');
    expect(lookup1.hongbaoshuMatch?.word.toLowerCase()).toBe('cancel');

    const lookup2 = lookupJournalWord('generalise.', jData.passages[0].vocab, hbMap);
    expect(lookup2.journalMatch?.term).toContain('generalise');

    // Backup & restore preserves englishJournalProgress
    const dbA = new KaoyanDatabase(`test-ej-a-${Date.now()}`);
    const dbB = new KaoyanDatabase(`test-ej-b-${Date.now()}`);
    await initializeDatabase(dbA);
    await dbA.englishJournalProgress.put({
      passageId: 'ej-01',
      status: 'done',
      starred: true,
      note: 'less A than B 可用于图画作文结尾',
      updatedAt: Date.now(),
    });
    const backup = await exportDatabaseBackup(dbA);
    expect(backup.data.englishJournalProgress?.length).toBe(1);
    await importDatabaseBackup(backup, dbB);
    const restored = await dbB.englishJournalProgress.get('ej-01');
    expect(restored?.status).toBe('done');
    expect(restored?.starred).toBe(true);
    await dbA.delete();
    await dbB.delete();
  });
});

describe('安卓系统返回键 LIFO 拦截栈', () => {
  it('按后进先出顺序消费返回事件，支持透传与注销清理', () => {
    clearBackHandlersForTest();
    const trace: string[] = [];

    const offPage = registerBackHandler(() => {
      trace.push('page');
    });
    const offModal = registerBackHandler(() => {
      trace.push('modal');
    });

    expect(dispatchBackAction()).toBe(true);
    expect(trace).toEqual(['modal']);

    offModal();
    expect(dispatchBackAction()).toBe(true);
    expect(trace).toEqual(['modal', 'page']);

    offPage();
    expect(dispatchBackAction()).toBe(false);

    const offParent = registerBackHandler(() => {
      trace.push('parent');
    });
    const offPass = registerBackHandler(() => false);
    expect(dispatchBackAction()).toBe(true);
    expect(trace).toEqual(['modal', 'page', 'parent']);
    offPass();
    offParent();
    clearBackHandlersForTest();
  });
});

describe('触感反馈与状态栏安全降级', () => {
  it('在非原生或旧底座环境中触感反馈静默降级不抛错', async () => {
    await expect(hapticLight()).resolves.toBeUndefined();
    await expect(hapticSelection()).resolves.toBeUndefined();
    await expect(hapticSuccess()).resolves.toBeUndefined();
  });

  it('状态栏主题同步能安全更新页面 theme-color 并在非原生环境静默返回', async () => {
    const meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute('content', '#0F4C81');
    document.head.appendChild(meta);

    await expect(syncStatusBarTheme('dark')).resolves.toBeUndefined();
    expect(meta.getAttribute('content')).toBe('#141413');

    await expect(syncStatusBarTheme('light')).resolves.toBeUndefined();
    expect(meta.getAttribute('content')).toBe('#F6F6F3');

    meta.remove();
  });
});

describe('常用模型收藏置顶、思考强度滑块映射与 NativeSse 安全降级', () => {
  it('常用模型收藏置顶按端口独立持久化并支持一键取消', () => {
    const base = {
      baseUrl: 'https://api1.feiyuapi.top',
      apiKey: 'sk-1',
      model: 'gemini-2.5-pro',
      temperature: 0.4,
      includeProgressContext: true,
      availableModels: ['gemini-2.5-pro', 'deepseek-r1', 'gpt-4o'],
    };

    const withFav1 = toggleFavoriteModel(base, 'deepseek-r1');
    expect(withFav1.favoriteModels).toEqual(['deepseek-r1']);
    const withFav2 = toggleFavoriteModel(withFav1, 'gpt-4o');
    expect(withFav2.favoriteModels).toEqual(['gpt-4o', 'deepseek-r1']);

    // Add second endpoint and verify favoriteModels stays isolated per endpoint
    const added = upsertAiEndpoint(withFav2, {
      name: '备用端口',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-2',
      model: 'claude-3-7-sonnet',
    });
    expect(added.nextConfig.favoriteModels).toEqual([]);

    const firstId = added.nextConfig.endpoints![0].id;
    const back = switchActiveAiEndpoint(added.nextConfig, firstId);
    expect(back.favoriteModels).toEqual(['gpt-4o', 'deepseek-r1']);

    // Toggle off an existing favorite model
    const removed = toggleFavoriteModel(back, 'deepseek-r1');
    expect(removed.favoriteModels).toEqual(['gpt-4o']);
  });

  it('思考强度索引与档位双向映射准确且边界安全', () => {
    expect(effortToIndex('auto')).toBe(0);
    expect(effortToIndex('low')).toBe(1);
    expect(effortToIndex('medium')).toBe(2);
    expect(effortToIndex('high')).toBe(3);
    expect(effortToIndex(undefined)).toBe(0);

    expect(indexToEffort(0)).toBe('auto');
    expect(indexToEffort(1)).toBe('low');
    expect(indexToEffort(2)).toBe('medium');
    expect(indexToEffort(3)).toBe('high');
    // Clamping out-of-range indices
    expect(indexToEffort(-1)).toBe('auto');
    expect(indexToEffort(99)).toBe('high');
  });

  it('isNativeSseAvailable 在非原生环境安全返回 false 不抛错', () => {
    expect(isNativeSseAvailable()).toBe(false);
  });
});

describe('Apple Design Award 级质感升级（主题、曲线路径、发音降级）', () => {
  it('resolveThemeIsDark 正确解析 light / dark / system 及向后兼容 undefined', () => {
    expect(resolveThemeIsDark(undefined, false)).toBe(false);
    expect(resolveThemeIsDark(undefined, true)).toBe(false);
    expect(resolveThemeIsDark('light', true)).toBe(false);
    expect(resolveThemeIsDark('dark', false)).toBe(true);
    expect(resolveThemeIsDark('system', false)).toBe(false);
    expect(resolveThemeIsDark('system', true)).toBe(true);
  });

  it('buildSmoothBezierPath 与 buildSmoothAreaPath 正确生成三次贝塞尔与闭合面积路径', () => {
    expect(buildSmoothBezierPath([])).toBe('');
    expect(buildSmoothBezierPath([{ x: 10, y: 20 }])).toBe('M 10 20');
    expect(buildSmoothAreaPath([{ x: 10, y: 20 }], 100)).toBe('');

    const pts = [
      { x: 24, y: 80 },
      { x: 120, y: 50 },
      { x: 216, y: 65 },
      { x: 296, y: 30 },
    ];
    const line = buildSmoothBezierPath(pts);
    expect(line.startsWith('M 24 80 C ')).toBe(true);
    expect(line.split(' C ').length).toBe(4);
    expect(line.endsWith('296 30')).toBe(true);

    const area = buildSmoothAreaPath(pts, 110);
    expect(area.startsWith('M 24 80 C ')).toBe(true);
    expect(area.endsWith('L 296 110 L 24 110 Z')).toBe(true);
  });

  it('speakWord 在无 speechSynthesis 环境下安全降级且不抛错', () => {
    expect(isSpeechSynthesisSupported()).toBe(false);
    const res = speakWord('resilience', 'en-GB');
    expect(res).toEqual({
      supported: false,
      spoken: false,
      word: 'resilience',
      accent: 'en-GB',
    });
  });
});

describe('最终工艺收官升级（toastBus 与 ambientAudio 安全降级）', () => {
  it('toastBus 支持订阅、发布、空消息忽略与取消订阅', () => {
    clearToastListenersForTest();
    const received: ToastPayload[] = [];
    const unsub = subscribeGlobalToast((payload) => {
      received.push(payload);
    });

    showGlobalToast('   ');
    expect(received.length).toBe(0);

    showGlobalToast('代码已复制', 'success');
    showGlobalToast('网络波动', 'error');
    expect(received.length).toBe(2);
    expect(received[0].message).toBe('代码已复制');
    expect(received[0].tone).toBe('success');
    expect(received[1].message).toBe('网络波动');
    expect(received[1].tone).toBe('error');

    unsub();
    showGlobalToast('取消后不应收到', 'info');
    expect(received.length).toBe(2);
    clearToastListenersForTest();
  });

  it('ambientAudio 在无 AudioContext 环境下安全降级并正确维护状态', () => {
    const initial = getAmbientAudioState();
    expect(initial.supported).toBe(false);
    expect(initial.preset).toBe('off');
    expect(initial.isPlaying).toBe(false);

    const s1 = startAmbientAudio('rain');
    expect(s1.supported).toBe(false);
    expect(s1.preset).toBe('rain');
    expect(s1.isPlaying).toBe(false);

    const s2 = setAmbientPreset('library');
    expect(s2.preset).toBe('library');
    expect(s2.isPlaying).toBe(false);

    const s3 = setAmbientVolume(0.75);
    expect(s3.volume).toBe(0.75);

    const s4 = setAmbientVolume(2);
    expect(s4.volume).toBe(1);

    const s5 = stopAmbientAudio();
    expect(s5.preset).toBe('off');
    expect(s5.isPlaying).toBe(false);
  });
});
