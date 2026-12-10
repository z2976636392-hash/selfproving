import type {
  AiDraftPayload,
  AppSettings,
  Chapter,
  ChatMessage,
  ChatSession,
  ExplainDraftPayload,
  FocusSession,
  MistakeItem,
  Subject,
} from '../types/models';
import { AiExplainPage } from './AiExplainPage';
import { AiTutorPage } from './AiTutorPage';

export type AiWorkspaceMode = 'explain' | 'tutor';

interface AiWorkspacePageProps {
  mode: AiWorkspaceMode;
  onChangeMode: (mode: AiWorkspaceMode) => void;
  settings: AppSettings;
  subjects: Subject[];
  chapters: Chapter[];
  mistakes: MistakeItem[];
  focusSessions: FocusSession[];
  chatSessions: ChatSession[];
  chatMessages: ChatMessage[];
  pendingExplainDraft: ExplainDraftPayload | null;
  onConsumeExplainDraft: () => void;
  pendingTutorDraft: AiDraftPayload | null;
  onConsumeTutorDraft: () => void;
  onOpenAiSettings: () => void;
}

export function AiWorkspacePage({
  mode,
  onChangeMode,
  settings,
  subjects,
  chapters,
  mistakes,
  focusSessions,
  chatSessions,
  chatMessages,
  pendingExplainDraft,
  onConsumeExplainDraft,
  pendingTutorDraft,
  onConsumeTutorDraft,
  onOpenAiSettings,
}: AiWorkspacePageProps) {
  const modeSwitcher = (
    <div className="inline-flex rounded-xl bg-black/[0.06] p-0.5">
      <button
        type="button"
        onClick={() => onChangeMode('explain')}
        className={`rounded-[10px] px-2.5 py-1 text-[11px] font-semibold transition ${
          mode === 'explain'
            ? 'bg-white text-zinc-900 shadow-2xs'
            : 'text-zinc-500 hover:text-zinc-700'
        }`}
      >
        拍题讲解
      </button>
      <button
        type="button"
        onClick={() => onChangeMode('tutor')}
        className={`rounded-[10px] px-2.5 py-1 text-[11px] font-semibold transition ${
          mode === 'tutor'
            ? 'bg-white text-zinc-900 shadow-2xs'
            : 'text-zinc-500 hover:text-zinc-700'
        }`}
      >
        学科助教
      </button>
    </div>
  );

  if (mode === 'explain') {
    return (
      <AiExplainPage
        settings={settings}
        subjects={subjects}
        chapters={chapters}
        mistakes={mistakes}
        focusSessions={focusSessions}
        chatSessions={chatSessions}
        chatMessages={chatMessages}
        pendingDraft={pendingExplainDraft}
        onConsumeDraft={onConsumeExplainDraft}
        onOpenAiSettings={onOpenAiSettings}
        modeSwitcher={modeSwitcher}
      />
    );
  }

  return (
    <AiTutorPage
      settings={settings}
      subjects={subjects}
      chapters={chapters}
      mistakes={mistakes}
      focusSessions={focusSessions}
      chatSessions={chatSessions}
      chatMessages={chatMessages}
      pendingDraft={pendingTutorDraft}
      onConsumeDraft={onConsumeTutorDraft}
      onOpenAiSettings={onOpenAiSettings}
      modeSwitcher={modeSwitcher}
    />
  );
}
