/**
 * @file 封装工作区输入框焦点跳转、Git 提交与代码引用写入与快捷键会话切换守卫。
 * @implementation 校验仓库与会话归属，使用 focusGeneration 取消过期异步聚焦，显式拦截 gitBusy/archived/creatingFork/submitting 状态，在还原面板布局后聚焦引用目标，保留输入框原有选区。
 * @updated 2027-01-01T01:07:00+08:00
 */
import { useRef } from 'react';
import type { Project } from '@shared/types';
import type { Bootstrap, Snapshot } from '@/api/types';
import type { QuoteGitCode } from '@features/git';
import {
  appendCommitQuote,
  appendFileQuote,
  defaultNewSessionDraft,
  lastSession,
  newSessionDraftId,
} from '../drafts';
import type { GitPanelRequest } from '../panels/git-board-request';
import { actions, useAppDispatch, useWorkspace, type View } from '../store';
import { composerSession } from './state';

export function useWorkspaceComposerFocus({
  bootstrap,
  snapshot,
  project,
  draftProject,
  gitBoard,
  gitBusy,
  nativeExecution,
  sessionId,
  messageId,
  view,
  tab,
  canDock,
  fullWindow,
  dockRight,
  collapseRight,
  selectTab,
  navigateToConversation,
  currentContentPath,
  openSession,
}: {
  bootstrap?: Bootstrap;
  snapshot?: Snapshot;
  project?: Project;
  draftProject?: Project;
  gitBoard?: GitPanelRequest;
  gitBusy: boolean;
  nativeExecution: boolean;
  sessionId?: string;
  messageId?: string;
  view: View;
  tab: 'conversation' | 'trace' | 'artifacts';
  canDock: boolean;
  fullWindow: boolean;
  dockRight: () => void;
  collapseRight: (restoreFocus?: boolean) => void;
  selectTab: (tab: 'conversation' | 'trace' | 'artifacts') => void;
  navigateToConversation: (targetId: string) => Promise<void>;
  currentContentPath: (targetId: string) => string;
  openSession: (id: string) => void;
}) {
  const dispatch = useAppDispatch();
  const focusGeneration = useRef(0);

  const canQuoteGit =
    view === 'chat' &&
    Boolean(gitBoard?.project && gitBoard.project.id === project?.id) &&
    (Boolean(draftProject) ||
      (snapshot?.session.id === sessionId && snapshot?.session.status === 'active'));

  const quoteGitCode: QuoteGitCode = (source, text) => {
    if (!canQuoteGit || !project || gitBusy) return 'unavailable';
    if ('commitOid' in source && source.projectId !== project.id) return 'unavailable';
    if (
      draftProject
        ? draftProject.id !== project.id
        : snapshot?.session.projectId !== project.id || snapshot?.session.creatingFork
    )
      return 'unavailable';
    const target = draftProject
      ? {
          id: `new:${newSessionDraftId(draftProject.id)}`,
          draft: defaultNewSessionDraft(nativeExecution),
        }
      : snapshot?.session;
    if (!target) return 'unavailable';
    const result =
      'commitOid' in source
        ? appendCommitQuote(target.id, target.draft, source.commitOid, text)
        : appendFileQuote(target.id, target.draft, source, text);
    if (result === 'added' || result === 'duplicate') {
      if (tab !== 'conversation') selectTab('conversation');
      if (fullWindow && canDock) dockRight();
      else if (!canDock && 'commitOid' in source) collapseRight(false);
      if ('commitOid' in source) {
        const generation = ++focusGeneration.current;
        window.requestAnimationFrame(() => {
          if (generation === focusGeneration.current) {
            dispatch(
              actions.requestComposerFocus({ sessionId: target.id, restoreSelection: true }),
            );
          }
        });
      } else if (canDock && tab === 'conversation') {
        dispatch(actions.requestComposerFocus({ sessionId: target.id }));
      }
    }
    return result;
  };

  const inputTarget = snapshot?.session ?? composerSession(bootstrap, sessionId, lastSession());
  const inputSubmitting = useWorkspace((state) =>
    Boolean(!draftProject && inputTarget && state.workspace.submitting[inputTarget.id]),
  );

  async function focusComposer() {
    if (draftProject && !gitBusy) {
      if (fullWindow) collapseRight(false);
      dispatch(
        actions.requestComposerFocus({ sessionId: `new:${newSessionDraftId(draftProject.id)}` }),
      );
      return;
    }
    if (
      !inputTarget ||
      inputTarget.status === 'archived' ||
      inputTarget.creatingFork ||
      inputSubmitting ||
      gitBusy
    )
      return;
    const targetId = inputTarget.id;
    const generation = ++focusGeneration.current;
    dispatch(actions.setDrawer(undefined));
    if (fullWindow) collapseRight(false);
    if (targetId !== sessionId || tab !== 'conversation' || messageId || view !== 'chat') {
      await navigateToConversation(targetId);
    }
    if (
      focusGeneration.current === generation &&
      currentContentPath(targetId) === `/sessions/${targetId}`
    ) {
      dispatch(actions.requestComposerFocus({ sessionId: targetId }));
    }
  }

  function openShortcutSession(id: string) {
    if (gitBusy) return;
    focusGeneration.current++;
    dispatch(actions.clearComposerFocus());
    if (fullWindow) collapseRight(false);
    openSession(id);
  }

  const canFocusComposer =
    Boolean(draftProject || (inputTarget?.status === 'active' && !inputTarget.creatingFork)) &&
    !inputSubmitting &&
    !gitBusy;

  return {
    canQuoteGit,
    quoteGitCode,
    canFocusComposer,
    focusComposer,
    openShortcutSession,
  };
}
