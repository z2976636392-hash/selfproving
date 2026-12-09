import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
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
  fetchAvailableModels,
  normalizeChatCompletionsUrl,
  normalizeModelsUrl,
  parseSseChunk,
  validateAiConfig,
} from '../utils/aiClient';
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
import { calculateNextSrs, formatReviewDueText } from '../utils/srs';
import { computeSubjectMasteryPercent, getDaysUntilExam } from '../utils/stats';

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
});
