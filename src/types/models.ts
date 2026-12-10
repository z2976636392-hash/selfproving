export type SubjectId = string;

export type MasteryLevel = 0 | 1 | 2 | 3;

export const MASTERY_LABELS: Record<MasteryLevel, string> = {
  0: '未开始',
  1: '一轮基础',
  2: '二轮强化',
  3: '已掌握',
};

export type ErrorReason =
  | '概念不清'
  | '计算失误'
  | '思路卡壳'
  | '公式遗忘'
  | '审题偏差';

export const ERROR_REASONS: ErrorReason[] = [
  '概念不清',
  '计算失误',
  '思路卡壳',
  '公式遗忘',
  '审题偏差',
];

export type AiPersonaId = 'math2' | 'english2' | 'mech' | 'planner' | 'explain';

export type ExplainMode = 'step-by-step' | 'hint' | 'practice';

export interface Subject {
  id: SubjectId;
  name: string;
  shortName: string;
  subtitle: string;
  color: string;
  targetScore: number;
  enabled: boolean;
  order: number;
  isBuiltin?: boolean;
}

export interface Chapter {
  id: string;
  subjectId: SubjectId;
  groupName: string;
  title: string;
  keyPoints: string[];
  mastery: MasteryLevel;
  note: string;
  order: number;
  updatedAt: number;
}

export interface StudyTask {
  id: string;
  subjectId: SubjectId;
  title: string;
  dateKey: string; // YYYY-MM-DD
  estimatedMinutes: number;
  completed: boolean;
  completedAt?: number;
  createdAt: number;
}

export interface FocusSession {
  id: string;
  subjectId: SubjectId;
  taskTitle?: string;
  durationMinutes: number;
  dateKey: string; // YYYY-MM-DD
  completedAt: number;
}

export interface SrsFields {
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  nextReviewAt: number;
  lastReviewedAt?: number;
}

export interface MistakeItem extends SrsFields {
  id: string;
  subjectId: SubjectId;
  chapterId?: string;
  title: string;
  questionText: string;
  answerNote: string;
  imageDataUrl?: string;
  errorReason: ErrorReason;
  createdAt: number;
}

export interface Flashcard extends SrsFields {
  id: string;
  subjectId: SubjectId;
  category: string;
  front: string;
  back: string;
  example?: string;
  createdAt: number;
}

export interface ChatSession {
  id: string;
  title: string;
  personaId: AiPersonaId;
  createdAt: number;
  updatedAt: number;
}

export interface FileAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'document';
  dataUrl?: string;
  extractedText?: string;
  pageCount?: number;
  truncated?: boolean;
}

export type ReasoningEffort = 'auto' | 'low' | 'medium' | 'high';

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  imageDataUrl?: string;
  attachments?: FileAttachment[];
  createdAt: number;
}

export interface AiEndpointProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  availableModels?: string[];
  favoriteModels?: string[];
  reasoningEffort?: ReasoningEffort;
  temperature?: number;
}

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  includeProgressContext: boolean;
  reasoningEffort?: ReasoningEffort;
  availableModels?: string[];
  favoriteModels?: string[];
  endpoints?: AiEndpointProfile[];
  activeEndpointId?: string;
}

export interface OtaConfig {
  manifestUrl: string;
  autoCheck: boolean;
  useChinaMirror: boolean;
  mirrorPrefix: string;
}

export type ThemeMode = 'light' | 'dark' | 'system';

export interface AppSettings {
  id: 'main';
  targetSchool: string;
  targetMajor: string;
  examDate: string; // YYYY-MM-DD
  dailyGoalMinutes: number;
  pomodoroMinutes: number;
  motto: string;
  themeMode?: ThemeMode;
  aiConfig: AiConfig;
  otaConfig?: OtaConfig;
}

export type VocabBookId = 'core' | 'basic' | 'simple' | 'extra';

export interface VocabUnitMeta {
  key: string;
  book: VocabBookId;
  bookName: string;
  unit: string;
  label: string;
  count: number;
}

export interface VocabEntry {
  id: string;
  book: VocabBookId;
  unit: string;
  word: string;
  meaning: string;
}

export interface VocabProgress extends SrsFields {
  wordId: string;
  book: VocabBookId;
  unit: string;
  status: 'learning' | 'mastered';
  starred: boolean;
  reviewCount: number;
  lastDateKey: string;
}

export type MathFormulaCategory =
  | '函数极限连续'
  | '一元微分学'
  | '一元积分学'
  | '多元微分学'
  | '二重积分'
  | '常微分方程'
  | '线性代数'
  | '结论与易错';

export interface MathFormulaEntry {
  id: string;
  category: MathFormulaCategory;
  title: string;
  prompt: string;
  formula: string;
  tip?: string;
}

export interface MathFormulaProgress {
  formulaId: string;
  mastery: 0 | 1 | 2; // 0: 没记住, 1: 模糊, 2: 熟练
  starred: boolean;
  reviewCount: number;
  updatedAt: number;
}

export interface MathExamRecord {
  id: string;
  paperTitle: string;
  category: '真题' | '模拟卷';
  dateKey: string;
  choiceScore: number; // 选择题满分 50
  fillScore: number;   // 填空题满分 30
  essayScore: number;  // 解答题满分 70
  totalScore: number;  // 总分 150
  durationMinutes: number;
  weakTags: string[];
  note: string;
  createdAt: number;
}

export interface MathMethodItem {
  id: string;
  groupName: '高等数学' | '线性代数';
  trigger: string;   // 看到什么题干特征
  steps: string;     // 切入思路与套路步骤（支持 Markdown + LaTeX）
  pitfall?: string;  // 易错提醒
  isBuiltin?: boolean;
  createdAt: number;
}

export type MechBookId = 'principle' | 'design';

export interface MechCardEntry {
  id: string;
  book: MechBookId;
  bookName: '机械原理' | '机械设计';
  chapter: string;
  title: string;
  prompt: string;
  content: string;
}

export interface MechCardProgress {
  cardId: string;
  book: MechBookId;
  mastery: 0 | 1 | 2;
  starred: boolean;
  reviewCount: number;
  updatedAt: number;
}

export interface BackupPayload {
  version: number;
  exportedAt: number;
  app: 'siyuan-kaoyan';
  data: {
    settings: AppSettings[];
    subjects: Subject[];
    chapters: Chapter[];
    tasks: StudyTask[];
    focusSessions: FocusSession[];
    mistakes: MistakeItem[];
    flashcards: Flashcard[];
    chatSessions: ChatSession[];
    chatMessages: ChatMessage[];
    vocabProgress?: VocabProgress[];
    mathFormulaProgress?: MathFormulaProgress[];
    mathExamRecords?: MathExamRecord[];
    mathMethods?: MathMethodItem[];
    mechCardProgress?: MechCardProgress[];
    englishJournalProgress?: EnglishJournalProgress[];
  };
}

export type JournalReadStatus = 'unread' | 'reading' | 'done';

export interface JournalVocabItem {
  term: string;
  pos: string;
  meaning: string;
  collocation: string;
}

export interface JournalSentenceNote {
  label: string;
  text: string;
}

export interface JournalSentenceItem {
  index: number;
  sentence: string;
  notes: JournalSentenceNote[];
  translation: string;
}

export interface JournalTipItem {
  label: string;
  text: string;
}

export interface JournalPassage {
  id: string;
  index: number;
  title: string;
  topic: string;
  wordCount: number;
  difficulty: string;
  style: string;
  examType: string;
  paragraphs: string[];
  vocab: JournalVocabItem[];
  derivatives: string;
  sentences: JournalSentenceItem[];
  tips: JournalTipItem[];
}

export interface JournalDataset {
  passages: JournalPassage[];
  patterns: Array<{ index: number; tag: string; template: string }>;
  abstractNouns: Array<{ word: string; meaning: string; collocation: string }>;
  studyPlan: Array<{ days: string; task: string }>;
}

export interface EnglishJournalProgress {
  passageId: string;
  status: JournalReadStatus;
  starred: boolean;
  note: string;
  updatedAt: number;
}

export interface AiDraftPayload {
  personaId: AiPersonaId;
  prompt: string;
  imageDataUrl?: string;
}

export interface ExplainDraftPayload {
  subjectId?: string;
  mode?: ExplainMode;
  prompt: string;
  imageDataUrl?: string;
  mistakeId?: string;
}
