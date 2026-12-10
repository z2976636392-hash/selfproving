import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { isNativeSseAvailable, streamViaNativeSse } from './nativeSse';
import type {
  AiConfig,
  AiPersonaId,
  AppSettings,
  Chapter,
  ChatMessage,
  ExplainMode,
  MistakeItem,
  ReasoningEffort,
  Subject,
} from '../types/models';
import { computeSubjectMasteryPercent, getDaysUntilExam } from './stats';

export interface AiPersonaMeta {
  id: AiPersonaId;
  name: string;
  shortName: string;
  description: string;
  quickPrompts: string[];
  systemPrompt: string;
}

export const AI_PERSONAS: Record<AiPersonaId, AiPersonaMeta> = {
  math2: {
    id: 'math2',
    name: '数二解题导师',
    shortName: '数二',
    description: '高数 + 线代专项答疑、分步推导与二级结论总结',
    quickPrompts: [
      '总结考研数学二求未定式极限的优先解题顺序与易错点',
      '梳理线代实对称矩阵正交对角化的标准答题步骤',
      '数二曲率与旋转体体积高频公式汇总，并出 1 道中等难度练手题',
    ],
    systemPrompt: `你是一位资深考研数学二（高等数学 + 线性代数）辅导导师，正在辅导报考西安交通大学机械工程专硕的同学。
规则要求：
1. 严格遵循考研数学二考纲（不涉及空间解析几何、三重积分、曲线曲面积分、无穷级数、概率论）。
2. 所有数学公式务必使用标准 LaTeX 语法（行内严格用 $...$，独立公式严格用 $$...$$，禁止使用 \\(...\\) 或 \\[...\\]）。
3. 解答题目时先给【核心思路/考点定位】，再给【分步推导】，最后给【易错点与二级结论】，简洁清晰，适合手机端阅读。`,
  },
  english2: {
    id: 'english2',
    name: '英语二精讲与批改',
    shortName: '英二',
    description: '长难句拆解、阅读逻辑定位、大小作文评分与润色',
    quickPrompts: [
      '帮我整理英语二图表大作文（柱状图/折线图）高分三段式框架',
      '请给出一道英语二小作文（建议信）模拟题，我写完发你按考研标准打分',
      '总结考研英语二阅读理解中常见的 5 类干扰项特征',
    ],
    systemPrompt: `你是一位考研英语二阅卷风格教练，正在辅导报考西安交通大学机械工程专硕的同学。
规则要求：
1. 批改英语二作文时，明确区分小作文（满分 10 分）与图表大作文（满分 15 分），按考研评分档次给出预估分数、语法/用词问题清单、逐句升级润色及一篇高分参考范文。
2. 讲解长难句时先标出主干（主谓宾），再逐层拆解从句与非谓语修饰成分，并给出地道中文翻译。
3. 讲解词汇时注重考研英语二高频语境与熟词僻义。`,
  },
  mech: {
    id: 'mech',
    name: '机械设计基础助教',
    shortName: '机械',
    description: '西交大专硕专业课：机械原理 + 机械设计公式推导与受力分析',
    quickPrompts: [
      '系统讲一下平面机构自由度计算中“虚约束”的 5 种常见判断情形',
      '一步步教我怎么判断斜齿圆柱齿轮和圆锥齿轮的三个分力方向',
      '帮我总结滚动轴承（角接触球轴承）派生轴向力与寿命计算的标准步骤',
    ],
    systemPrompt: `你是一位熟悉西安交通大学机械工程专硕《机械设计基础》（涵盖机械原理与机械设计）考研命题风格的助教。
规则要求：
1. 重点覆盖：平面机构自由度、瞬心法、连杆与凸轮机构、齿轮啮合与轮系传动比、螺纹联接与螺栓组受力、带/链传动、齿轮/蜗杆受力方向判断、滚动轴承派生轴向力与寿命计算、轴系结构设计与改错。
2. 公式与符号严格使用标准 LaTeX（行内 $...$、独立 $$...$$，禁止使用 \\(...\\) 或 \\[...\\]，例如 $F = 3n - 2P_L - P_H$、$F_t, F_r, F_a$、$L_{10h}$）。
3. 讲解受力分析与轮系计算时，务必给出清晰的步骤编号和防错口诀，适合手机端快速复盘。`,
  },
  planner: {
    id: 'planner',
    name: '备考规划顾问',
    shortName: '规划',
    description: '结合你的本地科目进度、错题薄弱项与倒计时制定复习方案',
    quickPrompts: [
      '结合我目前的科目进度和待复习错题，帮我安排本周 7 天的复习重点',
      '我现在距离初试的时间，数学二、英语二和机械设计基础每天怎么分配时长最合理？',
      '针对我目前的薄弱章节，设计一份未来两周的阶段突破清单',
    ],
    systemPrompt: `你是报考西安交通大学机械工程专硕考生的专属学习规划顾问。
规则要求：
1. 充分利用系统提供的【考生实时本地备考数据】（倒计时天数、各科掌握进度、待复习错题数量及薄弱章节），给出具体、可执行、贴合当前阶段的建议。
2. 规划要务实不空泛，明确到每天/每周的科目时长比例、刷题与复盘节奏。`,
  },
  explain: {
    id: 'explain',
    name: 'AI 拍题讲解',
    shortName: '讲解',
    description: '拍照识题、打字提问、多轮追问与手写过程批改',
    quickPrompts: [
      '这道题的关键切入点是什么？帮我分步讲清楚',
      '先别给最终答案，只告诉我第一步该怎么构造思路',
      '帮我检查图片里的手写解题步骤，指出哪一步出错了',
    ],
    systemPrompt: `你是西安交通大学机械工程专硕（数学二、英语二、机械设计基础、政治）专属的一对一“AI 讲解老师”。
规则要求：
1. 当用户发来题目照片或文字时，先准确复述/确认题目核心条件（若图片局部模糊请主动指出）。
2. 所有数学与机械公式严格使用 LaTeX 语法（行内严格用 $...$，独立公式严格用 $$...$$，禁止使用 \\(...\\) 或 \\[...\\]）。
3. 讲解条理清晰、通俗易懂，并在结尾鼓励用户对没听懂的步骤继续追问。`,
  },
};

export function buildExplainSystemPrompt(params: {
  subjectLabel: string;
  mode: ExplainMode;
}): string {
  const modeRule =
    params.mode === 'hint'
      ? '当前模式为【启发提示】：请先只给出考点定位、关键公式和第一步切入思路，不要直接给出完整答案，引导学生自己思考并追问。'
      : params.mode === 'practice'
        ? '当前模式为【讲透+举一反三】：先按步骤完整讲透本题，并在最后额外附 1 道同考点、中等难度的变式练习题（先隐藏解析，等学生追问再公布）。'
        : '当前模式为【分步详讲】：请按「1. 考点定位 → 2. 核心思路 → 3. 分步详细推导 → 4. 易错点提醒」四段清晰讲解。';

  return `${AI_PERSONAS.explain.systemPrompt}
当前讲解学科：${params.subjectLabel}。
${modeRule}`;
}

function hasOnlyOrigin(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.pathname === '' || parsed.pathname === '/';
  } catch {
    return false;
  }
}

export function normalizeChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  if (trimmed.endsWith('/models')) {
    return trimmed.replace(/\/models$/, '/chat/completions');
  }
  if (hasOnlyOrigin(trimmed)) {
    return `${trimmed}/v1/chat/completions`;
  }
  return `${trimmed}/chat/completions`;
}

export function normalizeModelsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.endsWith('/models')) return trimmed;
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed.replace(/\/chat\/completions$/, '/models');
  }
  if (hasOnlyOrigin(trimmed)) {
    return `${trimmed}/v1/models`;
  }
  return `${trimmed}/models`;
}

function extractModelIdsFromPayload(json: unknown): string[] {
  const obj = json as { data?: unknown; models?: unknown } | null;
  const rawList: unknown[] = Array.isArray(obj?.data)
    ? obj.data
    : Array.isArray(obj?.models)
      ? obj.models
      : Array.isArray(json)
        ? json
        : [];

  const ids = new Set<string>();
  for (const item of rawList) {
    if (typeof item === 'string' && item.trim()) {
      ids.add(item.trim());
    } else if (item && typeof item === 'object') {
      const entry = item as { id?: unknown; name?: unknown };
      const rawId =
        typeof entry.id === 'string'
          ? entry.id
          : typeof entry.name === 'string'
            ? entry.name.replace(/^models\//, '')
            : '';
      if (rawId.trim()) {
        ids.add(rawId.trim());
      }
    }
  }
  return Array.from(ids).sort((a, b) => a.localeCompare(b));
}

export async function fetchAvailableModels(
  baseUrl: string,
  apiKey: string,
): Promise<string[]> {
  const endpoint = normalizeModelsUrl(baseUrl);
  if (!endpoint) {
    throw new Error('请先填写接口地址（Base URL）再获取模型列表');
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }

  let json: unknown;

  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.get({ url: endpoint, headers });
      if (res.status < 200 || res.status >= 300) {
        const msg =
          typeof res.data === 'string'
            ? res.data.slice(0, 160)
            : JSON.stringify(res.data ?? '').slice(0, 160);
        throw new Error(`拉取模型失败（HTTP ${res.status}）：${msg}`);
      }
      json = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('拉取模型失败')) {
        throw err;
      }
      throw new Error(
        `获取模型列表失败：${(err as Error)?.message || '请检查网络与接口地址（也可手动输入模型 ID）'}`,
      );
    }
  } else {
    let response: Response;
    try {
      response = await fetch(endpoint, { method: 'GET', headers });
    } catch {
      throw new Error(
        '获取模型列表失败：请检查网络、接口地址（如末尾是否需要 /v1），或确认该服务商允许跨域访问',
      );
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(
        `拉取模型失败（HTTP ${response.status}）：${errText.slice(0, 160) || response.statusText}`,
      );
    }
    json = await response.json();
  }

  const result = extractModelIdsFromPayload(json);
  if (result.length === 0) {
    throw new Error('接口连接成功，但未返回可用模型列表，请手动填写模型 ID');
  }
  return result;
}

export function buildProgressContextSummary(params: {
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  mistakes: MistakeItem[];
  todayFocusMinutes: number;
  now?: Date;
}): string {
  const { settings, subjects, chapters, mistakes, todayFocusMinutes, now = new Date() } = params;
  const daysLeft = getDaysUntilExam(settings.examDate, now);
  const enabledSubjects = subjects.filter((s) => s.enabled).sort((a, b) => a.order - b.order);

  const subjectLines = enabledSubjects.map((s) => {
    const pct = computeSubjectMasteryPercent(chapters, s.id);
    const dueMistakes = mistakes.filter(
      (m) => m.subjectId === s.id && m.nextReviewAt <= now.getTime(),
    ).length;
    const totalMistakes = mistakes.filter((m) => m.subjectId === s.id).length;
    return `- ${s.name}（目标 ${s.targetScore} 分）：考纲掌握度 ${pct}%，错题共 ${totalMistakes} 道（待复习 ${dueMistakes} 道）`;
  });

  const weakChapters = chapters
    .filter((c) => c.mastery <= 1 && enabledSubjects.some((s) => s.id === c.subjectId))
    .slice(0, 8)
    .map((c) => `${c.groupName}-${c.title}`);

  return [
    `【考生实时本地备考数据】`,
    `- 目标院校与专业：${settings.targetSchool} · ${settings.targetMajor}`,
    `- 初试日期：${settings.examDate}（距离初试还有 ${daysLeft} 天）`,
    `- 今日已专注：${todayFocusMinutes} 分钟 / 目标 ${settings.dailyGoalMinutes} 分钟`,
    `- 各科进度：`,
    ...subjectLines,
    weakChapters.length > 0 ? `- 近期优先突破章节示例：${weakChapters.join('、')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function extractTextField(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) {
    return raw
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const obj = part as { text?: unknown; content?: unknown };
          if (typeof obj.text === 'string') return obj.text;
          if (typeof obj.content === 'string') return obj.content;
        }
        return '';
      })
      .join('');
  }
  return '';
}

export type AiStreamStage =
  | 'connecting'
  | 'thinking'
  | 'answering'
  | 'fallback_non_stream';

const THINK_OPEN_TAG = '<think>';
const THINK_CLOSE_TAG = '</think>';

function findTrailingTagPrefixLength(text: string, tag: string): number {
  const lowerText = text.toLowerCase();
  const maxCheck = Math.min(text.length, tag.length - 1);
  for (let len = maxCheck; len >= 1; len--) {
    if (lowerText.endsWith(tag.slice(0, len))) {
      return len;
    }
  }
  return 0;
}

export function createThinkTagParser(): {
  push: (chunk: string) => { contentDelta: string; reasoningDelta: string };
  flush: () => { contentDelta: string; reasoningDelta: string };
} {
  let inThink = false;
  let pending = '';

  const push = (chunk: string) => {
    if (!chunk) {
      return { contentDelta: '', reasoningDelta: '' };
    }
    let buf = pending + chunk;
    pending = '';
    let contentDelta = '';
    let reasoningDelta = '';

    while (buf.length > 0) {
      const lower = buf.toLowerCase();
      if (!inThink) {
        const openIdx = lower.indexOf(THINK_OPEN_TAG);
        if (openIdx !== -1) {
          contentDelta += buf.slice(0, openIdx);
          buf = buf.slice(openIdx + THINK_OPEN_TAG.length);
          inThink = true;
          continue;
        }
        const prefixLen = findTrailingTagPrefixLength(buf, THINK_OPEN_TAG);
        if (prefixLen > 0) {
          contentDelta += buf.slice(0, buf.length - prefixLen);
          pending = buf.slice(buf.length - prefixLen);
        } else {
          contentDelta += buf;
        }
        buf = '';
      } else {
        const closeIdx = lower.indexOf(THINK_CLOSE_TAG);
        if (closeIdx !== -1) {
          reasoningDelta += buf.slice(0, closeIdx);
          buf = buf.slice(closeIdx + THINK_CLOSE_TAG.length);
          inThink = false;
          continue;
        }
        const prefixLen = findTrailingTagPrefixLength(buf, THINK_CLOSE_TAG);
        if (prefixLen > 0) {
          reasoningDelta += buf.slice(0, buf.length - prefixLen);
          pending = buf.slice(buf.length - prefixLen);
        } else {
          reasoningDelta += buf;
        }
        buf = '';
      }
    }

    return { contentDelta, reasoningDelta };
  };

  const flush = () => {
    if (!pending) {
      return { contentDelta: '', reasoningDelta: '' };
    }
    const rest = pending;
    pending = '';
    return inThink
      ? { contentDelta: '', reasoningDelta: rest }
      : { contentDelta: rest, reasoningDelta: '' };
  };

  return { push, flush };
}

export function splitThinkTags(rawText: string): {
  content: string;
  reasoning: string;
} {
  if (!rawText) {
    return { content: '', reasoning: '' };
  }
  const parser = createThinkTagParser();
  const pushed = parser.push(rawText);
  const flushed = parser.flush();
  return {
    content: (pushed.contentDelta + flushed.contentDelta).replace(/^\s*\n/, (m) =>
      pushed.reasoningDelta || flushed.reasoningDelta ? '' : m,
    ),
    reasoning: (pushed.reasoningDelta + flushed.reasoningDelta).trim(),
  };
}

export function parseSseChunk(buffer: string): {
  deltas: string[];
  reasoningDeltas: string[];
  rest: string;
  done: boolean;
} {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const rest = lines.pop() ?? '';
  const deltas: string[] = [];
  const reasoningDeltas: string[] = [];
  let done = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || !line.startsWith('data:')) continue;
    const dataStr = line.slice(5).trim();
    if (dataStr === '[DONE]') {
      done = true;
      continue;
    }
    try {
      const parsed = JSON.parse(dataStr);
      const choice = parsed?.choices?.[0];
      const delta = choice?.delta;
      const msg = choice?.message;
      const content =
        extractTextField(delta?.content) ||
        extractTextField(delta?.text) ||
        extractTextField(msg?.content) ||
        extractTextField(choice?.text);
      const reasoning =
        extractTextField(delta?.reasoning_content) ||
        extractTextField(delta?.reasoning) ||
        extractTextField(msg?.reasoning_content) ||
        extractTextField(msg?.reasoning);
      if (reasoning.length > 0) {
        reasoningDeltas.push(reasoning);
      }
      if (content.length > 0) {
        deltas.push(content);
      }
    } catch {
      // Ignore partial or non-JSON SSE keepalive comments
    }
  }

  return { deltas, reasoningDeltas, rest, done };
}

export function buildCompletionPayload(params: {
  model: string;
  messages: unknown[];
  temperature: number;
  stream: boolean;
  reasoningEffort?: ReasoningEffort;
}): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model: params.model.trim(),
    messages: params.messages,
    temperature: params.temperature,
    stream: params.stream,
  };
  if (params.reasoningEffort && params.reasoningEffort !== 'auto') {
    payload.reasoning_effort = params.reasoningEffort;
  }
  return payload;
}

export function buildOpenAiMessages(params: {
  personaId: AiPersonaId;
  history: Pick<ChatMessage, 'role' | 'content' | 'imageDataUrl' | 'attachments'>[];
  contextSummary?: string;
  customSystemPrompt?: string;
}): Array<{
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
      >;
}> {
  const persona = AI_PERSONAS[params.personaId];
  const basePrompt = params.customSystemPrompt || persona.systemPrompt;
  const systemText = params.contextSummary
    ? `${basePrompt}\n\n${params.contextSummary}`
    : basePrompt;

  const recentHistory = params.history.slice(-14);
  let latestUserIndex = -1;
  let latestMediaUserIndex = -1;

  for (let i = 0; i < recentHistory.length; i++) {
    const m = recentHistory[i];
    if (m.role !== 'user') continue;
    latestUserIndex = i;
    const hasImage =
      Boolean(m.imageDataUrl) ||
      (m.attachments ?? []).some((a) => a.kind === 'image' && Boolean(a.dataUrl));
    const hasDoc = (m.attachments ?? []).some(
      (a) => a.kind === 'document' && Boolean(a.extractedText),
    );
    if (hasImage || hasDoc) {
      latestMediaUserIndex = i;
    }
  }

  const formattedHistory = recentHistory.map((msg, index) => {
    if (msg.role === 'user') {
      const keepFullMedia =
        index === latestUserIndex || index === latestMediaUserIndex;
      const docAttachments = (msg.attachments ?? []).filter(
        (a) => a.kind === 'document' && a.extractedText,
      );
      const imageUrls: string[] = [];
      if (msg.imageDataUrl) {
        imageUrls.push(msg.imageDataUrl);
      }
      for (const att of msg.attachments ?? []) {
        if (att.kind === 'image' && att.dataUrl && !imageUrls.includes(att.dataUrl)) {
          imageUrls.push(att.dataUrl);
        }
      }

      const docSections = docAttachments.map((doc) => {
        const text = doc.extractedText ?? '';
        if (!keepFullMedia && text.length > 600) {
          return `【附件文档：${doc.name}${doc.pageCount ? `（共 ${doc.pageCount} 页）` : ''}】\n${text.slice(0, 240)}...\n[早期文档正文已截断，仅保留前 240 字摘要以加快响应]`;
        }
        return `【附件文档：${doc.name}${doc.pageCount ? `（共 ${doc.pageCount} 页）` : ''}】\n${text}`;
      });

      const omittedImageNote =
        !keepFullMedia && imageUrls.length > 0
          ? '[早期轮次图片已省略以加快响应]'
          : '';

      const combinedText = [msg.content, omittedImageNote, ...docSections]
        .filter(Boolean)
        .join('\n\n');

      if (keepFullMedia && imageUrls.length > 0) {
        return {
          role: 'user' as const,
          content: [
            {
              type: 'text' as const,
              text: combinedText || '请帮我讲解图片里的题目。',
            },
            ...imageUrls.map((url) => ({
              type: 'image_url' as const,
              image_url: { url },
            })),
          ],
        };
      }

      return {
        role: 'user' as const,
        content: combinedText,
      };
    }

    return {
      role: msg.role,
      content: msg.content,
    };
  });

  return [{ role: 'system', content: systemText }, ...formattedHistory];
}

export function validateAiConfig(config: AiConfig): string | null {
  if (!config.baseUrl.trim()) {
    return '尚未配置 AI 接口地址（Base URL），请先前往「我的 → AI 助教接口配置」填写。';
  }
  if (!config.apiKey.trim()) {
    return '尚未配置 API Key，请先前往「我的 → AI 助教接口配置」填写。';
  }
  if (!config.model.trim()) {
    return '尚未填写模型名称（Model），请先前往「我的 → AI 助教接口配置」填写。';
  }
  return null;
}

export async function streamChatCompletion(params: {
  config: AiConfig;
  personaId: AiPersonaId;
  history: Pick<ChatMessage, 'role' | 'content' | 'imageDataUrl' | 'attachments'>[];
  contextSummary?: string;
  customSystemPrompt?: string;
  modelOverride?: string;
  reasoningEffortOverride?: ReasoningEffort;
  signal?: AbortSignal;
  onDelta: (chunk: string, accumulated: string) => void;
  onReasoningDelta?: (chunk: string, accumulatedReasoning: string) => void;
  onStageChange?: (stage: AiStreamStage) => void;
}): Promise<{ content: string; reasoning: string }> {
  const activeModel = (params.modelOverride ?? params.config.model).trim();
  const activeEffort: ReasoningEffort =
    params.reasoningEffortOverride ?? params.config.reasoningEffort ?? 'auto';
  const effectiveConfig: AiConfig = {
    ...params.config,
    model: activeModel,
    reasoningEffort: activeEffort,
  };

  const validationError = validateAiConfig(effectiveConfig);
  if (validationError) {
    throw new Error(validationError);
  }

  let currentStage: AiStreamStage | null = null;
  const emitStage = (next: AiStreamStage) => {
    if (currentStage !== next) {
      currentStage = next;
      params.onStageChange?.(next);
    }
  };

  const emitNonStreamResult = (rawText: string, apiReasoning: string) => {
    const split = splitThinkTags(rawText);
    const fullReasoning = [apiReasoning.trim(), split.reasoning]
      .filter(Boolean)
      .join('\n');
    const fullText = split.content;
    if (fullReasoning) {
      emitStage('thinking');
      params.onReasoningDelta?.(fullReasoning, fullReasoning);
    }
    if (fullText) {
      if (fullText.trim()) {
        emitStage('answering');
      }
      params.onDelta(fullText, fullText);
    }
    return { content: fullText, reasoning: fullReasoning };
  };

  const endpoint = normalizeChatCompletionsUrl(effectiveConfig.baseUrl);
  const messages = buildOpenAiMessages({
    personaId: params.personaId,
    history: params.history,
    contextSummary: params.contextSummary,
    customSystemPrompt: params.customSystemPrompt,
  });

  const streamPayload = buildCompletionPayload({
    model: effectiveConfig.model,
    messages,
    temperature: effectiveConfig.temperature,
    stream: true,
    reasoningEffort: activeEffort,
  });

  const requestHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${effectiveConfig.apiKey.trim()}`,
  };
  const requestBody = JSON.stringify(streamPayload);

  const thinkParser = createThinkTagParser();
  let buffer = '';
  let accumulated = '';
  let accumulatedReasoning = '';

  const pushReasoning = (delta: string) => {
    if (!delta) return;
    accumulatedReasoning += delta;
    if (accumulated.trim().length === 0) {
      emitStage('thinking');
    }
    params.onReasoningDelta?.(delta, accumulatedReasoning);
  };

  const pushContent = (delta: string) => {
    if (!delta) return;
    // Strip leading blank newline right after </think> when answer starts
    const normalizedDelta =
      accumulated.length === 0 && accumulatedReasoning.length > 0
        ? delta.replace(/^\s*\n/, '')
        : delta;
    if (!normalizedDelta) return;
    accumulated += normalizedDelta;
    if (accumulated.trim().length > 0) {
      emitStage('answering');
    }
    params.onDelta(normalizedDelta, accumulated);
  };

  const processParsedSse = (parsed: ReturnType<typeof parseSseChunk>) => {
    for (const rDelta of parsed.reasoningDeltas) {
      pushReasoning(rDelta);
    }
    for (const delta of parsed.deltas) {
      const { contentDelta, reasoningDelta } = thinkParser.push(delta);
      pushReasoning(reasoningDelta);
      pushContent(contentDelta);
    }
  };

  const feedSseText = (text: string): boolean => {
    buffer += text;
    const parsed = parseSseChunk(buffer);
    buffer = parsed.rest;
    processParsedSse(parsed);
    return parsed.done;
  };

  const finalizeSseStream = (): { content: string; reasoning: string } => {
    // Flush final line when stream closes without a trailing newline, or recover non-SSE JSON body
    if (buffer.trim()) {
      if (buffer.trimStart().startsWith('data:')) {
        const flushedSse = parseSseChunk(`${buffer}\n`);
        processParsedSse(flushedSse);
      } else if (!accumulated) {
        try {
          const json = JSON.parse(buffer.trim());
          const messageObj = json?.choices?.[0]?.message;
          const rawText = extractTextField(messageObj?.content);
          const apiReasoning =
            extractTextField(messageObj?.reasoning_content) ||
            extractTextField(messageObj?.reasoning);
          return emitNonStreamResult(rawText, apiReasoning);
        } catch {
          // Ignore non-JSON trailing noise
        }
      }
    }

    const tail = thinkParser.flush();
    pushReasoning(tail.reasoningDelta);
    pushContent(tail.contentDelta);

    return { content: accumulated, reasoning: accumulatedReasoning };
  };

  emitStage('connecting');

  // Prefer native zero-dependency Android SSE plugin to bypass WebView CORS with true streaming
  if (isNativeSseAvailable()) {
    await streamViaNativeSse({
      url: endpoint,
      headers: requestHeaders,
      body: requestBody,
      signal: params.signal,
      onChunk: (chunk) => {
        feedSseText(chunk);
      },
    });
    return finalizeSseStream();
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: requestHeaders,
      body: requestBody,
      signal: params.signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw err;
    }
    // Native Android fallback: bypass WebView CORS via CapacitorHttp on older APK shells
    if (Capacitor.isNativePlatform()) {
      emitStage('fallback_non_stream');
      const nativePayload = buildCompletionPayload({
        model: effectiveConfig.model,
        messages,
        temperature: effectiveConfig.temperature,
        stream: false,
        reasoningEffort: activeEffort,
      });
      const nativeRes = await CapacitorHttp.post({
        url: endpoint,
        headers: requestHeaders,
        data: nativePayload,
      });
      if (nativeRes.status < 200 || nativeRes.status >= 300) {
        const msg =
          typeof nativeRes.data === 'string'
            ? nativeRes.data.slice(0, 200)
            : JSON.stringify(nativeRes.data ?? '').slice(0, 200);
        throw new Error(`接口返回错误（HTTP ${nativeRes.status}）：${msg}`);
      }
      const parsed =
        typeof nativeRes.data === 'string' ? JSON.parse(nativeRes.data) : nativeRes.data;
      const messageObj = parsed?.choices?.[0]?.message;
      const rawText = extractTextField(messageObj?.content);
      const apiReasoning =
        extractTextField(messageObj?.reasoning_content) ||
        extractTextField(messageObj?.reasoning);
      return emitNonStreamResult(rawText, apiReasoning);
    }
    throw new Error(
      '请求接口失败：请检查网络连接、Base URL 拼写，或确认该接口在当前环境下允许跨域访问（CORS）。',
    );
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `接口返回错误（HTTP ${response.status}）：${errText.slice(0, 220) || response.statusText}`,
    );
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json') || !response.body) {
    emitStage('fallback_non_stream');
    const json = await response.json();
    const messageObj = json?.choices?.[0]?.message;
    const rawText = extractTextField(messageObj?.content);
    const apiReasoning =
      extractTextField(messageObj?.reasoning_content) ||
      extractTextField(messageObj?.reasoning);
    return emitNonStreamResult(rawText, apiReasoning);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      break;
    }
    const streamDone = feedSseText(decoder.decode(value, { stream: true }));
    if (streamDone) break;
  }

  return finalizeSseStream();
}

export async function testAiConnection(config: AiConfig): Promise<string> {
  const validationError = validateAiConfig(config);
  if (validationError) {
    throw new Error(validationError);
  }
  const endpoint = normalizeChatCompletionsUrl(config.baseUrl);
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.apiKey.trim()}`,
  };
  const bodyObj = {
    model: config.model.trim(),
    messages: [{ role: 'user', content: '请只回复：连接成功' }],
    max_tokens: 20,
    stream: false,
  };

  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.post({
      url: endpoint,
      headers,
      data: bodyObj,
    });
    if (res.status < 200 || res.status >= 300) {
      const msg =
        typeof res.data === 'string'
          ? res.data.slice(0, 180)
          : JSON.stringify(res.data ?? '').slice(0, 180);
      throw new Error(`HTTP ${res.status}：${msg}`);
    }
    const json = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
    const reply = json?.choices?.[0]?.message?.content?.trim();
    return reply || '连接成功';
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(bodyObj),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`HTTP ${response.status}：${errText.slice(0, 180) || response.statusText}`);
  }

  const json = await response.json();
  const reply = json?.choices?.[0]?.message?.content?.trim();
  return reply || '连接成功';
}
