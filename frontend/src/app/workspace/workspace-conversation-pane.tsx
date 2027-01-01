/**
 * @file 渲染会话对话主体、新会话草稿与空状态回退视图。
 * @implementation 按项目与会话隔离正式对话的交互状态；新会话编辑区按项目草稿键挂载。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { lazy, Suspense, type ReactNode, type RefObject } from 'react';
import type { Project } from '@shared/types';
import type { Snapshot } from '@/api/types';
import type { OpenPlanPreview } from '@features/chat';
import { standaloneDraftKey } from '../drafts';
import { WorkspaceEmptyFallback } from './workspace-empty-fallback';

const NewSessionChat = lazy(() => import('../session/new-chat'));
const CodexSideConversation = lazy(() => import('./codex-side-conversation'));
const SessionChat = lazy(() => import('../session/chat'));

export interface WorkspaceConversationPaneProps {
  loading: ReactNode;
  snapshot?: Snapshot;
  defaultModel: string;
  nativeExecution: boolean;
  planCapability: boolean;
  onOpenLink?: (url: string, destination: 'internal' | 'external') => Promise<void>;
  focusMessageId?: string;
  onSent: (sessionId: string) => Promise<void>;
  onError: (notice: string) => void;
  sideChatToggle?: {
    pressed: boolean;
    triggerRef: RefObject<HTMLButtonElement | null>;
    disabled: boolean;
    onToggle: () => void;
  };
  onStartSideChat?: (messageId: string) => void;
  onOpenPlan?: OpenPlanPreview;
  onTrace: (runId: string) => void;
  onOpenSchedule?: (taskId?: string) => void;
  onOpenSession: (id: string) => void;
  onOpenVoiceSettings: () => void;
  getLocationPath: () => string;
  draftProject?: Project;
  standaloneDraft: boolean;
  onDraftSent: (projectId: string, id: string) => Promise<void>;
  onBindProject: () => void;
  sessionIsError: boolean;
  sessionError: unknown;
  sessionIsLoading: boolean;
  onRetrySession: () => void;
}

export function WorkspaceConversationPane({
  loading,
  snapshot,
  defaultModel,
  nativeExecution,
  planCapability,
  onOpenLink,
  focusMessageId,
  onSent,
  onError,
  sideChatToggle,
  onStartSideChat,
  onOpenPlan,
  onTrace,
  onOpenSchedule,
  onOpenSession,
  onOpenVoiceSettings,
  getLocationPath,
  draftProject,
  standaloneDraft,
  onDraftSent,
  onBindProject,
  sessionIsError,
  sessionError,
  sessionIsLoading,
  onRetrySession,
}: WorkspaceConversationPaneProps) {
  const Conversation =
    snapshot?.session.engine === 'codex' && !snapshot.session.draft.codexOrigin?.pane
      ? CodexSideConversation
      : SessionChat;
  return (
    <Suspense fallback={loading}>
      {snapshot ? (
        <Conversation
          key={JSON.stringify([snapshot.session.projectId, snapshot.session.id])}
          snapshot={snapshot}
          defaultModel={defaultModel}
          nativeExecution={nativeExecution}
          planCapability={planCapability}
          onOpenLink={onOpenLink}
          focusMessageId={focusMessageId}
          onSent={onSent}
          onError={onError}
          sideChatToggle={sideChatToggle}
          onStartSideChat={onStartSideChat}
          onOpenPlan={onOpenPlan}
          onTrace={onTrace}
          onOpenSchedule={onOpenSchedule}
          onOpenSession={onOpenSession}
          onOpenVoiceSettings={onOpenVoiceSettings}
          getLocationPath={getLocationPath}
        />
      ) : null}
      {!snapshot && (draftProject || standaloneDraft) ? (
        <NewSessionChat
          key={standaloneDraft ? standaloneDraftKey : draftProject?.id}
          project={standaloneDraft ? null : (draftProject ?? null)}
          defaultModel={defaultModel}
          nativeExecution={nativeExecution}
          onSent={onDraftSent}
          onError={onError}
          onBindProject={onBindProject}
        />
      ) : null}
      {!snapshot && !draftProject && !standaloneDraft ? (
        <WorkspaceEmptyFallback
          isError={sessionIsError}
          error={sessionError}
          isLoading={sessionIsLoading}
          loading={loading}
          onRetry={onRetrySession}
          onBindProject={onBindProject}
        />
      ) : null}
    </Suspense>
  );
}
