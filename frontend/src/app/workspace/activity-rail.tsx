/**
 * @file 渲染工作台最左侧的窄图标切换栏（Activity Rail）与双视图静默保活容器。
 * @implementation 提供「项目会话」与「项目工单」同级互斥切换，在切换时通过 inert 静默保活后台视图并展示待介入角标。
 * @updated 2026-12-07T08:02:00-06:00
 */
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { KanbanSquare, MessageSquare } from 'lucide-react';
import type { Project } from '@shared/types';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { useRouter } from '@tanstack/react-router';
import './activity-rail.css';

import type { Snapshot } from '@/api/types';

const TicketsWorkspace = lazy(() => import('@features/tickets'));
const SessionChat = lazy(() => import('../session/chat'));

export type WorkspaceArea = 'sessions' | 'tickets';

export interface ActivityRailProps {
  active: WorkspaceArea;
  needsAttentionCount: number;
  onSelect: (area: WorkspaceArea) => void;
}

export function ActivityRail({ active, needsAttentionCount, onSelect }: ActivityRailProps) {
  const { t } = useUiTranslation('tickets');
  const attentionLabel =
    needsAttentionCount > 0 ? t('rail.attentionBadge', { count: needsAttentionCount }) : undefined;

  return (
    <aside className="activity-rail" aria-label={t('rail.ariaLabel')}>
      <div className="activity-rail-brand" aria-hidden="true">
        <span className="brand-symbol">
          <i />
          <i />
          <i />
        </span>
      </div>
      <nav className="activity-rail-nav">
        <button
          type="button"
          className={`activity-rail-btn${active === 'sessions' ? ' is-active' : ''}`}
          aria-label={t('rail.sessions')}
          aria-current={active === 'sessions' ? 'page' : undefined}
          title={t('rail.sessions')}
          onClick={() => onSelect('sessions')}
        >
          <MessageSquare size={18} strokeWidth={1.9} />
        </button>
        <button
          type="button"
          className={`activity-rail-btn${active === 'tickets' ? ' is-active' : ''}`}
          aria-label={
            attentionLabel ? `${t('rail.tickets')}（${attentionLabel}）` : t('rail.tickets')
          }
          aria-current={active === 'tickets' ? 'page' : undefined}
          title={attentionLabel ? `${t('rail.tickets')} · ${attentionLabel}` : t('rail.tickets')}
          onClick={() => onSelect('tickets')}
        >
          <KanbanSquare size={18} strokeWidth={1.9} />
          {needsAttentionCount > 0 ? (
            <span className="activity-rail-badge" aria-hidden="true">
              {needsAttentionCount > 99 ? '99+' : needsAttentionCount}
            </span>
          ) : null}
        </button>
      </nav>
    </aside>
  );
}

export function WorkspaceAreaShell({
  pathname,
  lastSessionId,
  projects,
  needsAttentionCount,
  defaultModel,
  nativeExecution,
  onSentSession,
  onOpenLink,
  onOpenGitWorktrees,
  loading,
  children,
}: {
  pathname: string;
  lastSessionId?: string | null;
  projects: readonly Project[];
  needsAttentionCount: number;
  defaultModel: string;
  nativeExecution: boolean;
  onSentSession: (id: string) => Promise<void>;
  onOpenLink?: (url: string, destination: 'internal' | 'external') => Promise<void>;
  onOpenGitWorktrees?: (projectId: string) => void;
  loading: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const isTicketsMode = pathname === '/tickets';
  const lastSessionsPathRef = useRef<string>(
    lastSessionId ? `/sessions/${lastSessionId}` : '/sessions',
  );
  const [ticketsMounted, setTicketsMounted] = useState(isTicketsMode);

  useEffect(() => {
    if (isTicketsMode) {
      setTicketsMounted(true);
      if (lastSessionsPathRef.current === '/sessions' && lastSessionId) {
        lastSessionsPathRef.current = `/sessions/${lastSessionId}`;
      }
    } else if (pathname && pathname !== '/') {
      lastSessionsPathRef.current = pathname;
    }
  }, [isTicketsMode, lastSessionId, pathname]);

  const handleSelectArea = (area: WorkspaceArea) => {
    if (area === 'tickets') {
      if (!isTicketsMode) void router.navigate({ to: '/tickets' });
      return;
    }
    if (isTicketsMode)
      void router.navigate({
        to: (lastSessionsPathRef.current || '/sessions') as '/sessions',
      });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (event.key === '1' && isTicketsMode) {
        event.preventDefault();
        void router.navigate({ to: (lastSessionsPathRef.current || '/sessions') as '/sessions' });
      } else if (event.key === '2' && !isTicketsMode) {
        event.preventDefault();
        void router.navigate({ to: '/tickets' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isTicketsMode, router]);

  return (
    <div className="workspace-root-grid">
      <ActivityRail
        active={isTicketsMode ? 'tickets' : 'sessions'}
        needsAttentionCount={needsAttentionCount}
        onSelect={handleSelectArea}
      />
      <div className="workspace-area-host">
        <div
          className={cn('workspace-area-pane', isTicketsMode && 'is-hidden')}
          inert={isTicketsMode ? true : undefined}
        >
          {children}
        </div>
        {ticketsMounted ? (
          <div
            className={cn('workspace-area-pane', !isTicketsMode && 'is-hidden')}
            inert={!isTicketsMode ? true : undefined}
          >
            <Suspense fallback={loading}>
              <TicketsWorkspace
                projects={projects}
                active={isTicketsMode}
                onOpenWorktreeSettings={() => void router.navigate({ to: '/settings/layout' })}
                onOpenGitWorktrees={
                  onOpenGitWorktrees
                    ? (projectId) => {
                        void router.navigate({
                          to: (lastSessionsPathRef.current || '/sessions') as '/sessions',
                        });
                        onOpenGitWorktrees(projectId);
                      }
                    : undefined
                }
                renderSessionChat={(snapshot: Snapshot, onError: (message: string) => void) => (
                  <Suspense fallback={loading}>
                    <SessionChat
                      key={snapshot.session.id}
                      snapshot={snapshot}
                      defaultModel={defaultModel}
                      nativeExecution={nativeExecution}
                      planCapability={false}
                      onOpenLink={onOpenLink}
                      onSent={onSentSession}
                      onError={onError}
                    />
                  </Suspense>
                )}
              />
            </Suspense>
          </div>
        ) : null}
      </div>
    </div>
  );
}
