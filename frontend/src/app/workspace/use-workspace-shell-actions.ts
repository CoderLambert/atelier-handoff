/**
 * @file 封装工作区外壳的临时提示、抽屉开启、会话错误反馈与侧栏属性装配。
 * @implementation 将工作区通知统一派发至全局 hostToastStore（不再维护独立 bottom-right 浮层），同时拆出外壳级交互胶水以保持 workspace.tsx 聚焦布局编排。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { useCallback, useRef } from 'react';
import type { Project, Session } from '@shared/types';
import { translateError, useUiTranslation } from '@/i18n';
import { standaloneDraftKey } from '../drafts';
import { actions, useAppDispatch, type View } from '../store';
import type { SessionAction } from '../types';
import { pushWorkspaceNotice } from './workspace-notice';

export function useWorkspaceShellActions({
  project,
  projects,
  sessions,
  sessionsFailed,
  onRetrySessions,
  sessionId,
  view,
  onSessionAction,
  onOpenDraft,
  onOpenSession,
  onOpenProjects,
}: {
  project?: Project;
  projects?: readonly Project[];
  sessions?: readonly Session[];
  sessionsFailed: boolean;
  onRetrySessions: () => void;
  sessionId?: string;
  view: View;
  onSessionAction: (type: SessionAction, session: Session) => void;
  onOpenDraft: (projectId: string) => Promise<void>;
  onOpenSession: (id: string) => void;
  onOpenProjects: () => void;
}) {
  const { t } = useUiTranslation('workbench');
  const dispatch = useAppDispatch();
  const drawerTrigger = useRef<HTMLElement | null>(null);

  const setNotice = useCallback((message: string) => {
    pushWorkspaceNotice(message, 'error');
  }, []);

  const showSessionError = useCallback(
    (error: unknown) => {
      pushWorkspaceNotice(translateError(error, t('session.actionFailed')), 'error');
    },
    [t],
  );

  const openDrawer = useCallback(
    (next: 'navigation' | 'details') => {
      const active = document.activeElement;
      const menu = active?.closest('.session-actions-popover');
      drawerTrigger.current = menu
        ? document.querySelector<HTMLElement>(
            `.workspace-more-trigger[aria-controls="${CSS.escape(menu.id)}"]`,
          )
        : active instanceof HTMLElement
          ? active
          : null;
      dispatch(actions.setDrawer(next));
    },
    [dispatch],
  );

  const sideProps = {
    project,
    current: sessionId,
    view,
    projects,
    onSessionAction,
    onNewProject: (id: string) => void onOpenDraft(id).catch(showSessionError),
    onNewStandalone: () => void onOpenDraft(standaloneDraftKey).catch(showSessionError),
    sessions,
    sessionsFailed,
    onRetrySessions,
    onSession: onOpenSession,
    onNew: () =>
      project?.available && projects?.some(({ id }) => id === project.id)
        ? void onOpenDraft(project.id).catch(showSessionError)
        : onOpenProjects(),
    onProjects: () => {
      dispatch(actions.setDrawer(undefined));
      onOpenProjects();
    },
  };

  return {
    setNotice,
    drawerTrigger,
    showSessionError,
    openDrawer,
    sideProps,
  };
}
