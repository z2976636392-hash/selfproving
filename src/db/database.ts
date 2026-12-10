import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  BackupPayload,
  Chapter,
  ChatMessage,
  ChatSession,
  EnglishJournalProgress,
  Flashcard,
  FocusSession,
  MathExamRecord,
  MathFormulaProgress,
  MathMethodItem,
  MechCardProgress,
  MistakeItem,
  StudyTask,
  Subject,
  VocabProgress,
} from '../types/models';
import {
  createDefaultSettings,
  createInitialChapters,
  createInitialFlashcards,
  createInitialTasks,
  INITIAL_SUBJECTS,
} from './seedData';

export class KaoyanDatabase extends Dexie {
  settings!: Table<AppSettings, 'main'>;
  subjects!: Table<Subject, string>;
  chapters!: Table<Chapter, string>;
  tasks!: Table<StudyTask, string>;
  focusSessions!: Table<FocusSession, string>;
  mistakes!: Table<MistakeItem, string>;
  flashcards!: Table<Flashcard, string>;
  chatSessions!: Table<ChatSession, string>;
  chatMessages!: Table<ChatMessage, string>;
  vocabProgress!: Table<VocabProgress, string>;
  mathFormulaProgress!: Table<MathFormulaProgress, string>;
  mathExamRecords!: Table<MathExamRecord, string>;
  mathMethods!: Table<MathMethodItem, string>;
  mechCardProgress!: Table<MechCardProgress, string>;
  englishJournalProgress!: Table<EnglishJournalProgress, string>;

  constructor(name = 'SiyuanKaoyanDB') {
    super(name);
    this.version(1).stores({
      settings: 'id',
      subjects: 'id, order, enabled',
      chapters: 'id, subjectId, groupName, mastery, order',
      tasks: 'id, subjectId, dateKey, completed, createdAt',
      focusSessions: 'id, subjectId, dateKey, completedAt',
      mistakes: 'id, subjectId, chapterId, errorReason, nextReviewAt, createdAt',
      flashcards: 'id, subjectId, category, nextReviewAt, createdAt',
      chatSessions: 'id, personaId, updatedAt',
      chatMessages: 'id, sessionId, createdAt',
    });
    this.version(2).stores({
      settings: 'id',
      subjects: 'id, order, enabled',
      chapters: 'id, subjectId, groupName, mastery, order',
      tasks: 'id, subjectId, dateKey, completed, createdAt',
      focusSessions: 'id, subjectId, dateKey, completedAt',
      mistakes: 'id, subjectId, chapterId, errorReason, nextReviewAt, createdAt',
      flashcards: 'id, subjectId, category, nextReviewAt, createdAt',
      chatSessions: 'id, personaId, updatedAt',
      chatMessages: 'id, sessionId, createdAt',
      vocabProgress: 'wordId, book, unit, status, starred, nextReviewAt, lastDateKey',
    });
    this.version(3).stores({
      settings: 'id',
      subjects: 'id, order, enabled',
      chapters: 'id, subjectId, groupName, mastery, order',
      tasks: 'id, subjectId, dateKey, completed, createdAt',
      focusSessions: 'id, subjectId, dateKey, completedAt',
      mistakes: 'id, subjectId, chapterId, errorReason, nextReviewAt, createdAt',
      flashcards: 'id, subjectId, category, nextReviewAt, createdAt',
      chatSessions: 'id, personaId, updatedAt',
      chatMessages: 'id, sessionId, createdAt',
      vocabProgress: 'wordId, book, unit, status, starred, nextReviewAt, lastDateKey',
      mathFormulaProgress: 'formulaId, mastery, starred, updatedAt',
      mathExamRecords: 'id, category, dateKey, createdAt',
      mathMethods: 'id, groupName, createdAt',
    });
    this.version(4).stores({
      settings: 'id',
      subjects: 'id, order, enabled',
      chapters: 'id, subjectId, groupName, mastery, order',
      tasks: 'id, subjectId, dateKey, completed, createdAt',
      focusSessions: 'id, subjectId, dateKey, completedAt',
      mistakes: 'id, subjectId, chapterId, errorReason, nextReviewAt, createdAt',
      flashcards: 'id, subjectId, category, nextReviewAt, createdAt',
      chatSessions: 'id, personaId, updatedAt',
      chatMessages: 'id, sessionId, createdAt',
      vocabProgress: 'wordId, book, unit, status, starred, nextReviewAt, lastDateKey',
      mathFormulaProgress: 'formulaId, mastery, starred, updatedAt',
      mathExamRecords: 'id, category, dateKey, createdAt',
      mathMethods: 'id, groupName, createdAt',
      mechCardProgress: 'cardId, book, mastery, starred, updatedAt',
    });
    this.version(5)
      .stores({
        settings: 'id',
        subjects: 'id, order, enabled',
        chapters: 'id, subjectId, groupName, mastery, order',
        tasks: 'id, subjectId, dateKey, completed, createdAt',
        focusSessions: 'id, subjectId, dateKey, completedAt',
        mistakes: 'id, subjectId, chapterId, errorReason, nextReviewAt, createdAt',
        flashcards: 'id, subjectId, category, nextReviewAt, createdAt',
        chatSessions: 'id, personaId, updatedAt',
        chatMessages: 'id, sessionId, createdAt',
        vocabProgress: 'wordId, book, unit, status, starred, nextReviewAt, lastDateKey',
        mathFormulaProgress: 'formulaId, mastery, starred, updatedAt',
        mathExamRecords: 'id, category, dateKey, createdAt',
        mathMethods: 'id, groupName, createdAt',
        mechCardProgress: 'cardId, book, mastery, starred, updatedAt',
      })
      .upgrade(async (tx) => {
        // One-time cleanup: remove untouched legacy auto-seeded cards so on-demand review starts clean
        const legacyPrefixes = ['fc-en-', 'fc-m2-', 'fc-mech-', 'fc-mf-h2-'];
        const allCards = await tx.table<Flashcard, string>('flashcards').toArray();
        const toDelete = allCards
          .filter(
            (c) =>
              c.repetitions === 0 &&
              !c.lastReviewedAt &&
              legacyPrefixes.some((p) => c.id.startsWith(p)),
          )
          .map((c) => c.id);
        if (toDelete.length > 0) {
          await tx.table<Flashcard, string>('flashcards').bulkDelete(toDelete);
        }
      });
    this.version(6).stores({
      settings: 'id',
      subjects: 'id, order, enabled',
      chapters: 'id, subjectId, groupName, mastery, order',
      tasks: 'id, subjectId, dateKey, completed, createdAt',
      focusSessions: 'id, subjectId, dateKey, completedAt',
      mistakes: 'id, subjectId, chapterId, errorReason, nextReviewAt, createdAt',
      flashcards: 'id, subjectId, category, nextReviewAt, createdAt',
      chatSessions: 'id, personaId, updatedAt',
      chatMessages: 'id, sessionId, createdAt',
      vocabProgress: 'wordId, book, unit, status, starred, nextReviewAt, lastDateKey',
      mathFormulaProgress: 'formulaId, mastery, starred, updatedAt',
      mathExamRecords: 'id, category, dateKey, createdAt',
      mathMethods: 'id, groupName, createdAt',
      mechCardProgress: 'cardId, book, mastery, starred, updatedAt',
      englishJournalProgress: 'passageId, status, starred, updatedAt',
    });
  }
}

export const db = new KaoyanDatabase();

let initPromise: Promise<void> | null = null;

export async function initializeDatabase(database: KaoyanDatabase = db): Promise<void> {
  const settingsCount = await database.settings.count();
  const subjectsCount = await database.subjects.count();

  if (settingsCount === 0 && subjectsCount === 0) {
    const now = Date.now();
    await database.transaction(
      'rw',
      [
        database.settings,
        database.subjects,
        database.chapters,
        database.flashcards,
        database.tasks,
      ],
      async () => {
        await database.settings.put(createDefaultSettings());
        await database.subjects.bulkPut(INITIAL_SUBJECTS);
        await database.chapters.bulkPut(createInitialChapters(now));
        await database.flashcards.bulkPut(createInitialFlashcards());
        await database.tasks.bulkPut(createInitialTasks(now));
      },
    );
  } else if (settingsCount === 0) {
    await database.settings.put(createDefaultSettings());
  }
}

export function ensureDatabaseReady(): Promise<void> {
  if (!initPromise) {
    initPromise = initializeDatabase(db).catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export async function exportDatabaseBackup(
  database: KaoyanDatabase = db,
  options: { includeImages?: boolean } = {},
): Promise<BackupPayload> {
  const includeImages = options.includeImages ?? true;
  const [
    settings,
    subjects,
    chapters,
    tasks,
    focusSessions,
    mistakesRaw,
    flashcards,
    chatSessions,
    chatMessagesRaw,
    vocabProgress,
    mathFormulaProgress,
    mathExamRecords,
    mathMethods,
    mechCardProgress,
    englishJournalProgress,
  ] = await Promise.all([
    database.settings.toArray(),
    database.subjects.toArray(),
    database.chapters.toArray(),
    database.tasks.toArray(),
    database.focusSessions.toArray(),
    database.mistakes.toArray(),
    database.flashcards.toArray(),
    database.chatSessions.toArray(),
    database.chatMessages.toArray(),
    database.vocabProgress.toArray(),
    database.mathFormulaProgress.toArray(),
    database.mathExamRecords.toArray(),
    database.mathMethods.toArray(),
    database.mechCardProgress.toArray(),
    database.englishJournalProgress.toArray(),
  ]);

  const mistakes = includeImages
    ? mistakesRaw
    : mistakesRaw.map(({ imageDataUrl: _ignored, ...rest }) => rest);

  const chatMessages = includeImages
    ? chatMessagesRaw
    : chatMessagesRaw.map(({ imageDataUrl: _ignored, attachments, ...rest }) => ({
        ...rest,
        attachments: attachments?.map((att) =>
          att.kind === 'image' ? { ...att, dataUrl: undefined } : att,
        ),
      }));

  return {
    version: 4,
    exportedAt: Date.now(),
    app: 'siyuan-kaoyan',
    data: {
      settings,
      subjects,
      chapters,
      tasks,
      focusSessions,
      mistakes,
      flashcards,
      chatSessions,
      chatMessages,
      vocabProgress,
      mathFormulaProgress,
      mathExamRecords,
      mathMethods,
      mechCardProgress,
      englishJournalProgress,
    },
  };
}

export function validateBackupPayload(raw: unknown): BackupPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('备份文件格式无效：不是合法的 JSON 对象');
  }
  const obj = raw as Partial<BackupPayload>;
  if (obj.app !== 'siyuan-kaoyan' || typeof obj.version !== 'number' || !obj.data) {
    throw new Error('备份文件校验失败：非思源研伴导出的备份数据');
  }
  const requiredArrays: Array<keyof BackupPayload['data']> = [
    'settings',
    'subjects',
    'chapters',
    'tasks',
    'focusSessions',
    'mistakes',
    'flashcards',
    'chatSessions',
    'chatMessages',
  ];
  for (const key of requiredArrays) {
    if (!Array.isArray(obj.data[key])) {
      throw new Error(`备份文件缺少有效字段：${key}`);
    }
  }
  return obj as BackupPayload;
}

export async function importDatabaseBackup(
  raw: unknown,
  database: KaoyanDatabase = db,
): Promise<{ counts: Record<string, number> }> {
  const payload = validateBackupPayload(raw);

  await database.transaction(
    'rw',
    [
      database.settings,
      database.subjects,
      database.chapters,
      database.tasks,
      database.focusSessions,
      database.mistakes,
      database.flashcards,
      database.chatSessions,
      database.chatMessages,
      database.vocabProgress,
      database.mathFormulaProgress,
      database.mathExamRecords,
      database.mathMethods,
      database.mechCardProgress,
      database.englishJournalProgress,
    ],
    async () => {
      await Promise.all([
        database.settings.clear(),
        database.subjects.clear(),
        database.chapters.clear(),
        database.tasks.clear(),
        database.focusSessions.clear(),
        database.mistakes.clear(),
        database.flashcards.clear(),
        database.chatSessions.clear(),
        database.chatMessages.clear(),
        database.vocabProgress.clear(),
        database.mathFormulaProgress.clear(),
        database.mathExamRecords.clear(),
        database.mathMethods.clear(),
        database.mechCardProgress.clear(),
        database.englishJournalProgress.clear(),
      ]);

      const { data } = payload;
      await Promise.all([
        database.settings.bulkPut(
          data.settings.length > 0 ? data.settings : [createDefaultSettings()],
        ),
        database.subjects.bulkPut(data.subjects),
        database.chapters.bulkPut(data.chapters),
        database.tasks.bulkPut(data.tasks),
        database.focusSessions.bulkPut(data.focusSessions),
        database.mistakes.bulkPut(data.mistakes),
        database.flashcards.bulkPut(data.flashcards),
        database.chatSessions.bulkPut(data.chatSessions),
        database.chatMessages.bulkPut(data.chatMessages),
        database.vocabProgress.bulkPut(Array.isArray(data.vocabProgress) ? data.vocabProgress : []),
        database.mathFormulaProgress.bulkPut(
          Array.isArray(data.mathFormulaProgress) ? data.mathFormulaProgress : [],
        ),
        database.mathExamRecords.bulkPut(
          Array.isArray(data.mathExamRecords) ? data.mathExamRecords : [],
        ),
        database.mathMethods.bulkPut(Array.isArray(data.mathMethods) ? data.mathMethods : []),
        database.mechCardProgress.bulkPut(
          Array.isArray(data.mechCardProgress) ? data.mechCardProgress : [],
        ),
        database.englishJournalProgress.bulkPut(
          Array.isArray(data.englishJournalProgress) ? data.englishJournalProgress : [],
        ),
      ]);
    },
  );

  return {
    counts: {
      subjects: payload.data.subjects.length,
      chapters: payload.data.chapters.length,
      tasks: payload.data.tasks.length,
      focusSessions: payload.data.focusSessions.length,
      mistakes: payload.data.mistakes.length,
      flashcards: payload.data.flashcards.length,
      chatSessions: payload.data.chatSessions.length,
      vocabProgress: Array.isArray(payload.data.vocabProgress)
        ? payload.data.vocabProgress.length
        : 0,
      mathExamRecords: Array.isArray(payload.data.mathExamRecords)
        ? payload.data.mathExamRecords.length
        : 0,
    },
  };
}

export async function resetDatabaseToDefaults(database: KaoyanDatabase = db): Promise<void> {
  await database.transaction(
    'rw',
    [
      database.settings,
      database.subjects,
      database.chapters,
      database.tasks,
      database.focusSessions,
      database.mistakes,
      database.flashcards,
      database.chatSessions,
      database.chatMessages,
      database.vocabProgress,
      database.mathFormulaProgress,
      database.mathExamRecords,
      database.mathMethods,
      database.mechCardProgress,
      database.englishJournalProgress,
    ],
    async () => {
      await Promise.all([
        database.settings.clear(),
        database.subjects.clear(),
        database.chapters.clear(),
        database.tasks.clear(),
        database.focusSessions.clear(),
        database.mistakes.clear(),
        database.flashcards.clear(),
        database.chatSessions.clear(),
        database.chatMessages.clear(),
        database.vocabProgress.clear(),
        database.mathFormulaProgress.clear(),
        database.mathExamRecords.clear(),
        database.mathMethods.clear(),
        database.mechCardProgress.clear(),
        database.englishJournalProgress.clear(),
      ]);
    },
  );
  await initializeDatabase(database);
}
