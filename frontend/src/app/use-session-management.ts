import { useCallback, useRef, useState } from 'react';
import type { Session } from '@shared/types';
import { useSessionDeletionNavigation } from '@/features/session-deletion/hooks/use-session-deletion-navigation';
import type { SessionActionRequest } from './session-management-controller';
import { actions, useAppDispatch } from './store';
import type { SessionAction } from './types';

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
