/**
 * @file 封装全屏工作台宿主边界、插件同步、Alt+\ 无损切换与顶栏入口上下文。
 * @implementation 统一承载 useTrustedHostPluginSync、useWorkbenchShellController 与懒加载 WorkbenchShell，将对话主界面以 hidden 方式无损保留在 DOM 中，避免 workspace.tsx 膨胀。
 * @updated 2026-12-22T16:08:00-08:00
 */
import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { Bootstrap, Snapshot } from '@/api/types';
import type { useWorkbenchPlugins } from '../use-plugins';
import { useTrustedHostPluginSync } from '../host-sdk/use-trusted-plugin-sync';
import { TooltipProvider } from '@components/ui/tooltip';
import { GlobalTitleTooltipBridge } from '@components/ui/global-title-tooltip';
import { useWorkbenchShellController } from './use-workbench-shell-controller';
import { workbenchNavigationStore } from './workbench-navigation-store';

const WorkbenchShell = lazy(() =>
  import('./workbench-shell').then((m) => ({ default: m.WorkbenchShell })),
);

const WorkbenchOpenContext = createContext<(() => void) | null>(null);

export function useOpenWorkbenchAction(): (() => void) | null {
  return useContext(WorkbenchOpenContext);
}

export function useIsWorkbenchAgentDocked(): boolean {
  return useSyncExternalStore(
    workbenchNavigationStore.subscribe,
    () => {
      const s = workbenchNavigationStore.getSnapshot();
      return s.mode === 'workbench' && s.agentSidebarOpen;
    },
    () => false,
  );
}

export type WorkbenchProjectSwitchTarget =
  | { readonly kind: 'session'; readonly sessionId: string }
  | { readonly kind: 'draft'; readonly projectId: string };

export interface WorkbenchProjectSummary {
  readonly id: string;
  readonly name: string;
  readonly path: string;
}

export function resolveWorkbenchProjectSwitchTarget(
  projectId: string,
  sessions: readonly {
    readonly id: string;
    readonly projectId: string | null;
    readonly status: string;
    readonly updatedAt: string;
  }[],
): WorkbenchProjectSwitchTarget {
  let latest: { readonly id: string; readonly updatedAt: string } | null = null;
  for (const session of sessions) {
    if (session.projectId !== projectId || session.status === 'archived') continue;
    if (!latest || session.updatedAt > latest.updatedAt) {
      latest = session;
    }
  }
  return latest ? { kind: 'session', sessionId: latest.id } : { kind: 'draft', projectId };
}

export interface WorkbenchHostFrameProps {
  readonly workbenchPlugins: ReturnType<typeof useWorkbenchPlugins>;
  readonly sessionId: string | null;
  readonly bootstrap?: Pick<Bootstrap, 'projects' | 'sessions' | 'workspaceLastSession'>;
  readonly snapshot?: Pick<Snapshot, 'session' | 'workspace'>;
  readonly projectId: string | null;
  readonly projectName?: string;
  readonly projectNavigation?: {
    readonly openSession: (sessionId: string) => void;
    readonly openDraft: (projectId: string) => void;
  };
  readonly returnPath: string;
  readonly isStreamingRun: boolean;
  readonly fallback: ReactNode;
  readonly onToggleChatTerminal?: () => void;
  readonly renderAgentSidebar?: () => ReactNode;
  readonly children: ReactNode;
}

export function WorkbenchHostFrame({
  workbenchPlugins,
  sessionId,
  bootstrap,
  snapshot,
  projectId,
  projectName,
  projectNavigation,
  returnPath,
  isStreamingRun,
  fallback,
  onToggleChatTerminal,
  renderAgentSidebar,
  children,
}: WorkbenchHostFrameProps) {
  useTrustedHostPluginSync({
    preferences: workbenchPlugins.preferences,
    installed: workbenchPlugins.installed,
    isPluginEnabled: workbenchPlugins.isPluginEnabled,
    activeProjectId: projectId,
    isStreamingRun,
  });

  const lastSessionMatchesProject =
    bootstrap?.workspaceLastSession &&
    bootstrap.sessions.some(
      (item) =>
        item.id === bootstrap.workspaceLastSession &&
        item.status !== 'archived' &&
        (!projectId || item.projectId === projectId),
    )
      ? bootstrap.workspaceLastSession
      : null;
  const fallbackSessionId =
    lastSessionMatchesProject ??
    bootstrap?.sessions.find(
      (item) => (!projectId || item.projectId === projectId) && item.status !== 'archived',
    )?.id ??
    null;

  const wbShell = useWorkbenchShellController({
    plugins: workbenchPlugins.plugins,
    environment: workbenchPlugins.environment,
    sessionId,
    fallbackSessionId,
    sessionTitle: snapshot?.session.title ?? '',
    projectId,
    workspaceId: snapshot?.workspace?.id ?? null,
    archived: snapshot?.session.status === 'archived',
    returnPath,
    isStreamingRun,
    onToggleChatTerminal,
  });

  return (
    <TooltipProvider delayDuration={250} skipDelayDuration={120}>
      <WorkbenchOpenContext.Provider value={wbShell.openWorkbench}>
        {wbShell.hasMountedWorkbench ? (
          <Suspense fallback={fallback}>
            <WorkbenchShell
              visible={wbShell.isWorkbenchMode}
              projectId={projectId}
              projectName={projectName}
              projects={bootstrap?.projects}
              onSelectProject={
                bootstrap && projectNavigation
                  ? (targetProjectId) => {
                      const target = resolveWorkbenchProjectSwitchTarget(
                        targetProjectId,
                        bootstrap.sessions,
                      );
                      if (target.kind === 'session')
                        projectNavigation.openSession(target.sessionId);
                      else projectNavigation.openDraft(target.projectId);
                    }
                  : undefined
              }
              onReturnToChat={wbShell.returnToChat}
              hasAgentSidebar={Boolean(renderAgentSidebar)}
              agentSidebar={
                wbShell.isWorkbenchMode && wbShell.isAgentSidebarOpen && renderAgentSidebar
                  ? renderAgentSidebar()
                  : undefined
              }
            />
          </Suspense>
        ) : null}
        <div className={wbShell.isWorkbenchMode ? 'hidden' : 'contents'}>{children}</div>
      </WorkbenchOpenContext.Provider>
      <GlobalTitleTooltipBridge />
    </TooltipProvider>
  );
}
