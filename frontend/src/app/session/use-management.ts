/**
 * @file 封装工作台会话管理弹层与删除确认状态 Hook。
 * @implementation 协调会话重命名、移动与删除控制器状态，向工作台主视图暴露统一会话管理回调。
 * @updated 2026-12-03T23:32:00-06:00
 */
import { useCallback, useRef, useState } from 'react';
import type { Session } from '@shared/types';
import { useSessionDeletionNavigation } from '@/features/session-deletion/hooks/use-session-deletion-navigation';
import type { SessionActionRequest } from './management-controller';
import { actions, useAppDispatch } from '../store';
import type { SessionAction } from '../types';

export function useSessionManagement(nav: {
  getCurrentPath: () => string;
  replaceSession: (id?: string) => void;
}) {
  const dispatch = useAppDispatch();
  const [sessionAction, setSessionAction] = useState<SessionActionRequest>();
  const mainRef = useRef<HTMLElement>(null);
  const getDeletionFallbackFocus = useCallback(() => mainRef.current, []);
  const openSessionAction = useCallback(
    (type: SessionAction, session: Session) => {
      dispatch(actions.setDrawer(undefined));
      const active = document.activeElement;
      setSessionAction({ type, session, trigger: active instanceof HTMLElement ? active : null });
    },
    [dispatch],
  );
  const closeSessionAction = useCallback(() => setSessionAction(undefined), []);

  useSessionDeletionNavigation({
    getCurrentPath: nav.getCurrentPath,
    replaceSession: nav.replaceSession,
    closeTarget: (ids) =>
      setSessionAction((current) =>
        current && ids.includes(current.session.id) ? undefined : current,
      ),
  });

  return {
    mainRef,
    openSessionAction,
    sessionManagement: {
      sessionAction,
      onCloseSessionAction: closeSessionAction,
      getDeletionFallbackFocus,
    },
  };
}
