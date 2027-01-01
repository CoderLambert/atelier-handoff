/**
 * @file Provides settings with an append-only action for the session that opened it.
 * @implementation Rechecks the active route, project, submission state and text cap before writing through the existing draft lane.
 * @updated 2027-01-01T03:16:59+08:00
 */
import { useCallback, type ReactNode } from 'react';
import { useRouter } from '@tanstack/react-router';
import type { Session } from '@shared/types';
import { composerTextLimit } from '@shared/sessions/message-quotes';
import { readDraft, updateDraft } from '@/app/drafts';
import { store } from '@/app/store';
import { applyWorkbenchComposerInsert } from './composer-insert';
import { settingsDraftContext } from './settings-draft-context';
export function SettingsDraftProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const append = useCallback(
    (session: Session, text: string) => {
      const location = router.state.location;
      const origin = location.state.workspaceSettingsOrigin;
      if (
        !location.pathname.startsWith('/settings') ||
        origin?.sessionId !== session.id ||
        origin.projectId !== session.projectId ||
        session.status === 'archived' ||
        session.creatingFork ||
        store.getState().workspace.submitting[session.id]
      )
        return false;
      const draft = readDraft(session.id, session.draft);
      if (draft.text.length + text.length + 2 > composerTextLimit) return false;
      const added = applyWorkbenchComposerInsert(
        draft,
        { text, mode: 'append' },
        composerTextLimit,
      );
      if (!added.changed) return false;
      updateDraft(
        session.id,
        { ...draft, text: added.text, composerReferences: added.composerReferences },
        session.draft,
        true,
      );
      return true;
    },
    [router],
  );
  return <settingsDraftContext.Provider value={append}>{children}</settingsDraftContext.Provider>;
}
