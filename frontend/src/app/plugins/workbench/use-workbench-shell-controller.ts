/**
 * @file 协调工作区与全屏 WorkbenchShell 的双向导航、安装态文档查看器与内置插件槽位同步与全局快捷键绑定。
 * @implementation 将内置 atelier.terminal 槽位桥接、终端会话上下文同步、后台 AI 运行态与会话标题同步以及 Alt+\ 快捷键收敛为单一轻量 Hook，保持 workspace.tsx 行数精简。
 * @updated 2027-01-01T13:00:00+08:00
 */
import { useCallback, useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import type { PluginEnvironmentSnapshot } from '@shared/plugins';
import { useUiTranslation } from '@/i18n';
import { builtinTerminalSlotContext } from '../builtin-terminal-adapter';
import { syncOrcaEditorViewers } from '../external/orca-editor/registrations';
import { syncBuiltinPluginSlots } from '../registry';
import type { ResolvedWorkbenchPlugin } from '../types';
import { useWorkbenchKeymap } from './use-workbench-keymap';
import { workbenchNavigationStore } from './workbench-navigation-store';

export interface UseWorkbenchShellControllerInput {
  readonly plugins: readonly ResolvedWorkbenchPlugin[];
  readonly environment: PluginEnvironmentSnapshot;
  readonly sessionId: string | null;
  readonly fallbackSessionId?: string | null;
  readonly sessionTitle: string;
  readonly projectId: string | null;
  readonly workspaceId: string | null;
  readonly archived: boolean;
  readonly returnPath: string;
  readonly isStreamingRun: boolean;
  readonly onToggleChatTerminal?: () => void;
}

export interface WorkbenchShellControllerState {
  readonly isWorkbenchMode: boolean;
  readonly hasMountedWorkbench: boolean;
  readonly isAgentSidebarOpen: boolean;
  readonly openWorkbench: () => void;
  readonly returnToChat: () => void;
}

export function useWorkbenchShellController(
  input: UseWorkbenchShellControllerInput,
): WorkbenchShellControllerState {
  const { t } = useUiTranslation('plugins');
  const terminalTabLabel = t('workbench.terminalTabLabel');
  const navState = useSyncExternalStore(
    workbenchNavigationStore.subscribe,
    workbenchNavigationStore.getSnapshot,
    workbenchNavigationStore.getSnapshot,
  );

  useLayoutEffect(
    () => syncOrcaEditorViewers(input.plugins, input.projectId),
    [input.plugins, input.projectId],
  );

  const effectiveTerminalSessionId = input.sessionId ?? input.fallbackSessionId ?? null;
  useEffect(() => {
    builtinTerminalSlotContext.update({
      sessionId: effectiveTerminalSessionId,
      projectId: input.projectId,
      workspaceId: input.workspaceId,
      archived: input.archived,
    });
  }, [effectiveTerminalSessionId, input.projectId, input.workspaceId, input.archived]);

  useEffect(
    () =>
      syncBuiltinPluginSlots({
        plugins: input.plugins,
        environment: input.environment,
        terminalTabLabel,
      }),
    [input.plugins, input.environment, terminalTabLabel],
  );

  useEffect(() => {
    workbenchNavigationStore.syncOriginSessionStatus(input.isStreamingRun);
  }, [input.isStreamingRun]);

  useEffect(() => {
    workbenchNavigationStore.syncOriginSessionTitle(input.sessionId, input.sessionTitle);
  }, [input.sessionId, input.sessionTitle]);

  const buildOrigin = useCallback(
    () => ({
      sessionId: input.sessionId,
      projectId: input.projectId,
      sessionTitle: input.sessionTitle,
      returnPath: input.returnPath,
    }),
    [input.sessionId, input.projectId, input.sessionTitle, input.returnPath],
  );

  const openWorkbench = useCallback(() => {
    workbenchNavigationStore.enterWorkbench(buildOrigin(), {
      isStreaming: input.isStreamingRun,
    });
  }, [buildOrigin, input.isStreamingRun]);

  const returnToChat = useCallback(() => {
    workbenchNavigationStore.returnToChat();
  }, []);

  const toggleWorkbench = useCallback(() => {
    workbenchNavigationStore.toggleWorkbench(buildOrigin(), {
      isStreaming: input.isStreamingRun,
    });
  }, [buildOrigin, input.isStreamingRun]);

  const toggleSidebar = useCallback(() => {
    workbenchNavigationStore.toggleSidebar();
  }, []);

  const onToggleChatTerminal = input.onToggleChatTerminal;
  const toggleBottomPanel = useCallback(() => {
    if (workbenchNavigationStore.getSnapshot().mode === 'workbench') {
      workbenchNavigationStore.toggleBottomPanel();
    } else {
      onToggleChatTerminal?.();
    }
  }, [onToggleChatTerminal]);

  const toggleAgentSidebar = useCallback(() => {
    workbenchNavigationStore.toggleAgentSidebar();
  }, []);

  useWorkbenchKeymap({
    mode: navState.mode,
    onToggleWorkbench: toggleWorkbench,
    onToggleSidebar: toggleSidebar,
    onToggleBottomPanel: toggleBottomPanel,
    onToggleAgentSidebar: toggleAgentSidebar,
  });

  return {
    isWorkbenchMode: navState.mode === 'workbench',
    hasMountedWorkbench: navState.hasMountedWorkbench,
    isAgentSidebarOpen: navState.agentSidebarOpen,
    openWorkbench,
    returnToChat,
  };
}
