import { useState } from 'react';
import { db } from '../db/database';
import { AiChatDrawer } from '../components/ai/AiChatDrawer';
import type {
  AiDraftPayload,
  AiPersonaId,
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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeExplainSessionId, setActiveExplainSessionId] = useState<string | null>(null);
  const [activeTutorSessionId, setActiveTutorSessionId] = useState<string | null>(null);
  const [tutorPersonaId, setTutorPersonaId] = useState<AiPersonaId>('math2');

  const activeSessionId =
    mode === 'explain' ? activeExplainSessionId : activeTutorSessionId;

  const handleNewChat = (targetMode?: AiWorkspaceMode, nextPersona?: AiPersonaId) => {
    const resolvedMode = targetMode ?? mode;
    if (resolvedMode !== mode) {
      onChangeMode(resolvedMode);
    }
    if (resolvedMode === 'explain') {
      setActiveExplainSessionId(null);
    } else {
      if (nextPersona && nextPersona !== 'explain') {
        setTutorPersonaId(nextPersona);
      }
      setActiveTutorSessionId(null);
    }
  };

  const handleSelectSession = (session: ChatSession) => {
    if (session.personaId === 'explain') {
      onChangeMode('explain');
      setActiveExplainSessionId(session.id);
    } else {
      onChangeMode('tutor');
      setTutorPersonaId(session.personaId);
      setActiveTutorSessionId(session.id);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    await db.transaction('rw', [db.chatSessions, db.chatMessages], async () => {
      await db.chatMessages.where('sessionId').equals(sessionId).delete();
      await db.chatSessions.delete(sessionId);
    });
    if (activeExplainSessionId === sessionId) setActiveExplainSessionId(null);
    if (activeTutorSessionId === sessionId) setActiveTutorSessionId(null);
  };

  return (
    <>
      {mode === 'explain' ? (
        <AiExplainPage
          settings={settings}
          subjects={subjects}
          chapters={chapters}
          mistakes={mistakes}
          focusSessions={focusSessions}
          chatSessions={chatSessions}
          chatMessages={chatMessages}
          activeSessionId={activeExplainSessionId}
          onSelectSessionId={setActiveExplainSessionId}
          pendingDraft={pendingExplainDraft}
          onConsumeDraft={onConsumeExplainDraft}
          onOpenDrawer={() => setDrawerOpen(true)}
          onToggleMode={() => onChangeMode('tutor')}
          onOpenAiSettings={onOpenAiSettings}
        />
      ) : (
        <AiTutorPage
          settings={settings}
          subjects={subjects}
          chapters={chapters}
          mistakes={mistakes}
          focusSessions={focusSessions}
          chatSessions={chatSessions}
          chatMessages={chatMessages}
          personaId={tutorPersonaId}
          onChangePersonaId={setTutorPersonaId}
          activeSessionId={activeTutorSessionId}
          onSelectSessionId={setActiveTutorSessionId}
          pendingDraft={pendingTutorDraft}
          onConsumeDraft={onConsumeTutorDraft}
          onOpenDrawer={() => setDrawerOpen(true)}
          onToggleMode={() => onChangeMode('explain')}
          onOpenAiSettings={onOpenAiSettings}
        />
      )}

      <AiChatDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        mode={mode}
        activeSessionId={activeSessionId}
        activeTutorPersona={tutorPersonaId}
        aiConfig={settings.aiConfig}
        chatSessions={chatSessions}
        chatMessages={chatMessages}
        onNewChat={handleNewChat}
        onSelectSession={handleSelectSession}
        onDeleteSession={(id) => void handleDeleteSession(id)}
        onOpenAiSettings={onOpenAiSettings}
      />
    </>
  );
}
