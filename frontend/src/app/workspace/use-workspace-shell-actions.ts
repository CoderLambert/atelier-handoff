/**
 * @file 封装工作区外壳的临时提示、抽屉开启、会话错误反馈与侧栏属性装配。
 * @implementation 从 workspace.tsx 拆出外壳级交互胶水，保持主外壳文件聚焦布局与视图编排。
 * @updated 2026-12-27T02:40:00-06:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Project, Session } from '@shared/types';
import { translateError, useUiTranslation } from '@/i18n';
import { standaloneDraftKey } from '../drafts';
import { actions, useAppDispatch, type View } from '../store';
import type { SessionAction } from '../types';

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
  const [notice, setNotice] = useState('');
  const drawerTrigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const showSessionError = useCallback(
    (error: unknown) => {
      setNotice(translateError(error, t('session.actionFailed')));
    },
    [t],
  );

  const openDrawer = useCallback(
    (next: 'navigation' | 'details') => {
      drawerTrigger.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
    notice,
    setNotice,
    drawerTrigger,
    showSessionError,
    openDrawer,
    sideProps,
  };
}
