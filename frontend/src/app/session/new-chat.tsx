/**
 * @file 在项目草稿页复用会话输入区。
 * @implementation 普通首发成功后清理临时数据。显式创建另一引擎会话时只导航，保留项目草稿。
 * @updated 2027-01-01T09:44:43+08:00
 */
import { useCallback, useMemo, useState } from 'react';
import { translateError, getTranslator } from '@/i18n';
import type { Project } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { useWorkspaceCache } from '@/use-query/workspace/use-workspace-cache';
import { useStartDraftSession, clearStagedAttachments } from '@features/chat';
import {
  defaultNewSessionDraft,
  emptyDraft,
  finishNewSessionDraft,
  newSessionDraftId,
  standaloneDraftKey,
} from '../drafts';
import SessionChat from './chat';

export default function NewSessionChat({
  project,
  defaultModel,
  nativeExecution,
  onSent,
  onError,
  onBindProject,
}: {
  project: Project | null;
  defaultModel: string;
  nativeExecution: boolean;
  onSent: (projectId: string, id: string) => Promise<void>;
  onError: (message: string) => void;
  onBindProject?: () => void;
}) {
  const draftKey = project?.id ?? standaloneDraftKey;
  const [draftId] = useState(() => newSessionDraftId(draftKey));
  const localId = `new:${draftId}`;
  const cache = useWorkspaceCache();
  const sendDraft = useStartDraftSession(project ? project.id : null, draftId);
  const snapshot = useMemo<Snapshot>(
    () => ({
      project,
      session: {
        id: localId,
        projectId: project ? project.id : null,
        title: '',
        status: 'active',
        sdkSessionId: null,
        createdAt: '',
        updatedAt: '',
        draft: project ? defaultNewSessionDraft(nativeExecution) : emptyDraft('readonly'),
      },
      messages: [],
      runs: [],
      tools: [],
      permissions: [],
      artifacts: [],
      attachments: [],
      events: [],
      cursor: 0,
    }),
    [localId, nativeExecution, project],
  );
  const finish = useCallback(async () => {
    clearStagedAttachments(localId);
    await finishNewSessionDraft(draftKey, draftId);
    cache.invalidateSessionLists();
    await onSent(draftKey, draftId);
  }, [cache, draftId, draftKey, localId, onSent]);

  return (
    <SessionChat
      snapshot={snapshot}
      defaultModel={defaultModel}
      nativeExecution={nativeExecution}
      sendDraft={sendDraft}
      onOpenSession={(id) =>
        void onSent(draftKey, id).catch((error: unknown) =>
          onError(translateError(error, getTranslator('interop')('createError'))),
        )
      }
      onSent={finish}
      onError={onError}
      onBindProject={!project ? onBindProject : undefined}
    />
  );
}
