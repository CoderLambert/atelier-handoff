/**
 * @file 封装全屏工作台宿主边界、插件同步、Alt+\ 无损切换与顶栏入口上下文。
 * @implementation 统一承载 useTrustedHostPluginSync、useWorkbenchShellController 与懒加载 WorkbenchShell，将对话主界面以 hidden 方式无损保留在 DOM 中，避免 workspace.tsx 膨胀。
 * @updated 2026-12-20T23:12:00-08:00
 */
import { createContext, lazy, Suspense, useContext, type ReactNode } from 'react';
import type { Bootstrap, Snapshot } from '@/api/types';
import type { useWorkbenchPlugins } from '../use-plugins';
import { useTrustedHostPluginSync } from '../host-sdk/use-trusted-plugin-sync';
import { useWorkbenchShellController } from './use-workbench-shell-controller';

const WorkbenchShell = lazy(() =>
  import('./workbench-shell').then((m) => ({ default: m.WorkbenchShell })),
);

const WorkbenchOpenContext = createContext<(() => void) | null>(null);

export function useOpenWorkbenchAction(): (() => void) | null {
  return useContext(WorkbenchOpenContext);
}

export interface WorkbenchHostFrameProps {
  readonly workbenchPlugins: ReturnType<typeof useWorkbenchPlugins>;
  readonly sessionId: string | null;
  readonly bootstrap?: Pick<Bootstrap, 'sessions' | 'workspaceLastSession'>;
  readonly snapshot?: Pick<Snapshot, 'session' | 'workspace'>;
  readonly projectId: string | null;
  readonly projectName?: string;
  readonly returnPath: string;
  readonly isStreamingRun: boolean;
  readonly fallback: ReactNode;
  readonly children: ReactNode;
}

export function WorkbenchHostFrame({
  workbenchPlugins,
  sessionId,
  bootstrap,
  snapshot,
  projectId,
  projectName,
  returnPath,
  isStreamingRun,
  fallback,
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
  });

  return (
    <WorkbenchOpenContext.Provider value={wbShell.openWorkbench}>
      {wbShell.hasMountedWorkbench ? (
        <Suspense fallback={fallback}>
          <WorkbenchShell
            visible={wbShell.isWorkbenchMode}
            projectId={projectId}
            projectName={projectName}
            onReturnToChat={wbShell.returnToChat}
          />
        </Suspense>
      ) : null}
      <div className={wbShell.isWorkbenchMode ? 'hidden' : 'contents'}>{children}</div>
    </WorkbenchOpenContext.Provider>
  );
}
