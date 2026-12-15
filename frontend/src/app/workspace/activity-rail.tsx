/**
 * @file 渲染工作台最左侧的唯一全局一级导航轨（Activity Rail）与双视图静默保活容器。
 * @implementation 消费 navigation-registry 声明式注册表，承载工作场景、工作台能力、全局搜索与设置入口，切换工单看板时通过 inert 静默保活后台视图并在跨视图跳转或唤起搜索时自动切出保活遮罩。
 * @updated 2026-12-14T22:52:00-08:00
 */
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Search, Settings } from 'lucide-react';
import type { Project } from '@shared/types';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { useRouter } from '@tanstack/react-router';
import {
  getEnabledSidebarNavItems,
  type PrimaryNavId,
  type SidebarNavItem,
} from '../navigation-registry';
import type { View } from '../store';
import './activity-rail.css';

import type { Snapshot } from '@/api/types';

const TicketsWorkspace = lazy(() => import('@features/tickets'));
const SessionChat = lazy(() => import('../session/chat'));

const workspaceNavItems = getEnabledSidebarNavItems('workspace');
const manageNavItems = getEnabledSidebarNavItems('manage');

export type WorkspaceArea = 'sessions' | 'tickets';

export interface ActivityRailProps {
  activeNav: PrimaryNavId;
  needsAttentionCount: number;
  onSelectNav: (id: PrimaryNavId) => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}

export function ActivityRail({
  activeNav,
  needsAttentionCount,
  onSelectNav,
  onOpenSearch,
  onOpenSettings,
}: ActivityRailProps) {
  const { t } = useUiTranslation('tickets');
  const { t: nav } = useUiTranslation('navigation');
  const attentionLabel =
    needsAttentionCount > 0 ? t('rail.attentionBadge', { count: needsAttentionCount }) : undefined;

  const renderNavItem = (item: SidebarNavItem) => {
    const Icon = item.Icon;
    const isActive = activeNav === item.id;
    const baseLabel = nav(item.labelKey);
    const isTickets = item.id === 'tickets';
    const ariaLabel = isTickets && attentionLabel ? `${baseLabel}（${attentionLabel}）` : baseLabel;
    const title = isTickets && attentionLabel ? `${baseLabel} · ${attentionLabel}` : baseLabel;

    return (
      <button
        key={item.id}
        type="button"
        className={cn('activity-rail-btn', isActive && 'is-active')}
        aria-label={ariaLabel}
        aria-current={isActive ? 'page' : undefined}
        title={title}
        onClick={() => onSelectNav(item.id)}
      >
        <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
        {isTickets && needsAttentionCount > 0 ? (
          <span className="activity-rail-badge" aria-hidden="true">
            {needsAttentionCount > 99 ? '99+' : needsAttentionCount}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <aside className="activity-rail" aria-label={t('rail.ariaLabel')}>
      <div className="activity-rail-brand" aria-hidden="true">
        <span className="brand-symbol">
          <i />
          <i />
          <i />
        </span>
      </div>
      <nav className="activity-rail-nav" aria-label={nav('sidebar.mainNavigation')}>
        <div
          className="activity-rail-group"
          role="group"
          aria-label={nav('sidebar.workspaceNavigation')}
        >
          {workspaceNavItems.map(renderNavItem)}
        </div>
        {manageNavItems.length > 0 ? (
          <>
            <div className="activity-rail-sep" aria-hidden="true" />
            <div
              className="activity-rail-group"
              role="group"
              aria-label={nav('sidebar.manageNavigation')}
            >
              {manageNavItems.map(renderNavItem)}
            </div>
          </>
        ) : null}
      </nav>
      <div className="activity-rail-spacer" />
      <div className="activity-rail-footer">
        <button
          type="button"
          className="activity-rail-btn"
          aria-label={nav('sidebar.search')}
          title={nav('sidebar.search')}
          onClick={onOpenSearch}
        >
          <Search size={18} strokeWidth={1.9} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={cn('activity-rail-btn', activeNav === 'settings' && 'is-active')}
          aria-label={nav('sidebar.settings')}
          aria-current={activeNav === 'settings' ? 'page' : undefined}
          title={nav('sidebar.settings')}
          onClick={onOpenSettings}
        >
          <Settings size={18} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}

export function WorkspaceAreaShell({
  pathname,
  activeView,
  lastSessionId,
  activeProjectId,
  projects,
  needsAttentionCount,
  defaultModel,
  nativeExecution,
  onSelectView,
  onOpenSearch,
  onSentSession,
  onOpenLink,
  onOpenGitWorktrees,
  loading,
  children,
}: {
  pathname: string;
  activeView: View;
  lastSessionId?: string | null;
  activeProjectId?: string;
  projects: readonly Project[];
  needsAttentionCount: number;
  defaultModel: string;
  nativeExecution: boolean;
  onSelectView: (view: View) => void;
  onOpenSearch: () => void;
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
    }
    if (!isTicketsMode && (pathname.startsWith('/sessions') || pathname.startsWith('/drafts'))) {
      lastSessionsPathRef.current = pathname;
    } else if (lastSessionsPathRef.current === '/sessions' && lastSessionId) {
      lastSessionsPathRef.current = `/sessions/${lastSessionId}`;
    }
  }, [isTicketsMode, lastSessionId, pathname]);

  const navigateToSessions = () => {
    void router.navigate({
      to: (lastSessionsPathRef.current || '/sessions') as '/sessions',
    });
  };

  const handleSelectNav = (id: PrimaryNavId) => {
    if (id === 'tickets') {
      if (!isTicketsMode) void router.navigate({ to: '/tickets' });
      return;
    }
    if (id === 'chat') {
      if (isTicketsMode || activeView !== 'chat') {
        const target = lastSessionsPathRef.current;
        if (isTicketsMode || (target && target !== '/sessions')) {
          navigateToSessions();
        } else {
          onSelectView('chat');
        }
      }
      return;
    }
    onSelectView(id);
  };

  const handleOpenSearch = () => {
    if (isTicketsMode) {
      navigateToSessions();
    }
    onOpenSearch();
  };

  const handleOpenSettings = () => {
    onSelectView('settings');
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) {
        return;
      }
      if (event.code === 'Digit1' && (isTicketsMode || activeView !== 'chat')) {
        event.preventDefault();
        const targetPath = lastSessionsPathRef.current;
        if (isTicketsMode || (targetPath && targetPath !== '/sessions')) {
          void router.navigate({ to: (targetPath || '/sessions') as '/sessions' });
        } else {
          onSelectView('chat');
        }
      } else if (event.code === 'Digit2' && !isTicketsMode) {
        event.preventDefault();
        void router.navigate({ to: '/tickets' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, isTicketsMode, onSelectView, router]);

  return (
    <div className="workspace-root-grid">
      <ActivityRail
        activeNav={isTicketsMode ? 'tickets' : activeView}
        needsAttentionCount={needsAttentionCount}
        onSelectNav={handleSelectNav}
        onOpenSearch={handleOpenSearch}
        onOpenSettings={handleOpenSettings}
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
                activeProjectId={activeProjectId}
                active={isTicketsMode}
                onOpenWorktreeSettings={() => void router.navigate({ to: '/settings/layout' })}
                onOpenGitWorktrees={
                  onOpenGitWorktrees
                    ? (projectId) => {
                        navigateToSessions();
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
