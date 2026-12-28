/**
 * @file 渲染宿主托管的全屏独立四区工作台（WorkbenchShell）。
 * @implementation 订阅导航/槽位/表面注册表并编排顶栏、左侧活动栏与侧栏、共享 ide-main 主区、底部面板、右侧 Agent 侧栏与统一状态栏子组件。
 * @updated 2026-12-26T06:58:00-08:00
 */
import { type ReactNode, useCallback, useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { hostToastStore } from '@components/ui/toast-store';
import { useUiTranslation } from '@/i18n';
import { useUpdatePluginPreference } from '@/use-query/plugins/use-update-plugin-preference';
import { scheduleCodeEditorMonacoIdlePreload } from '@components/code/code-editor';
import { trustedPluginRegistry } from '../host-sdk/slot-registry';
import { trustedPluginLoader } from '../host-sdk/trusted-loader';
import { pluginSurfaceRegistry } from '../surfaces/surface-store';
import {
  resolveActiveSlotKey,
  resolveSecondaryBottomSlotKey,
  workbenchNavigationStore,
} from './workbench-navigation-store';
import { encodeWorkbenchDomIdSegment } from './shell/shell-helpers';
import { WorkbenchAgentSidebar, WorkbenchStatusBar } from './shell/workbench-agent-sidebar';
import { WorkbenchBottomPanel } from './shell/workbench-bottom-panel';
import { WorkbenchHeader, type WorkbenchProjectOption } from './shell/workbench-header';
import { WorkbenchMainArea } from './shell/workbench-main-area';
import { WorkbenchSidebar } from './shell/workbench-sidebar';
import './workbench-shell.css';

export { encodeWorkbenchDomIdSegment };

export interface WorkbenchShellProps {
  readonly visible: boolean;
  readonly projectId: string | null;
  readonly projectName?: string;
  readonly projects?: readonly WorkbenchProjectOption[];
  readonly onSelectProject?: (projectId: string) => void;
  readonly onReturnToChat: () => void;
  readonly hasAgentSidebar?: boolean;
  readonly agentSidebar?: ReactNode;
}

export function WorkbenchShell({
  visible,
  projectId,
  projectName,
  projects,
  onSelectProject,
  onReturnToChat,
  hasAgentSidebar = false,
  agentSidebar,
}: WorkbenchShellProps) {
  const { t } = useUiTranslation('plugins');
  const idPrefix = useId();
  const updatePreference = useUpdatePluginPreference();
  const activeResizeCleanupRef = useRef<(() => void) | null>(null);

  const navState = useSyncExternalStore(
    workbenchNavigationStore.subscribe,
    workbenchNavigationStore.getSnapshot,
    workbenchNavigationStore.getSnapshot,
  );
  const sidebarItems = useSyncExternalStore(
    trustedPluginRegistry.subscribeSlots,
    () => trustedPluginRegistry.getSlotItems('ide-sidebar'),
    () => trustedPluginRegistry.getSlotItems('ide-sidebar'),
  );
  const mainSlotItems = useSyncExternalStore(
    trustedPluginRegistry.subscribeSlots,
    () => trustedPluginRegistry.getSlotItems('ide-main'),
    () => trustedPluginRegistry.getSlotItems('ide-main'),
  );
  const bottomItems = useSyncExternalStore(
    trustedPluginRegistry.subscribeSlots,
    () => trustedPluginRegistry.getSlotItems('ide-bottom-panel'),
    () => trustedPluginRegistry.getSlotItems('ide-bottom-panel'),
  );
  const headerActionItems = useSyncExternalStore(
    trustedPluginRegistry.subscribeSlots,
    () => trustedPluginRegistry.getSlotItems('ide-header-actions'),
    () => trustedPluginRegistry.getSlotItems('ide-header-actions'),
  );
  const mainSurfaceSnapshot = useSyncExternalStore(
    pluginSurfaceRegistry.subscribe,
    () => pluginSurfaceRegistry.getHostGroupSnapshot('ide-main'),
    () => pluginSurfaceRegistry.getHostGroupSnapshot('ide-main'),
  );
  useSyncExternalStore(
    pluginSurfaceRegistry.subscribeDefinitions,
    pluginSurfaceRegistry.getDefinitionVersion,
    pluginSurfaceRegistry.getDefinitionVersion,
  );

  // Trigger lazy activation for plugins subscribing to workbench slots when shell is visible.
  useEffect(() => {
    if (!visible) return;
    void trustedPluginLoader.activateByEvent('onSlot:ide-sidebar');
    void trustedPluginLoader.activateByEvent('onSlot:ide-main');
    void trustedPluginLoader.activateByEvent('onSlot:ide-bottom-panel');
    void trustedPluginLoader.activateByEvent('onSlot:ide-header-actions');
    return scheduleCodeEditorMonacoIdlePreload();
  }, [visible]);

  useEffect(
    () => () => {
      activeResizeCleanupRef.current?.();
      activeResizeCleanupRef.current = null;
    },
    [],
  );

  const activeSidebarKey = resolveActiveSlotKey(sidebarItems, navState.activeSidebarKey);
  const activeBottomKey = resolveActiveSlotKey(bottomItems, navState.activeBottomPanelKey);
  const secondaryBottomKey = resolveSecondaryBottomSlotKey(
    bottomItems,
    activeBottomKey,
    navState.secondaryBottomPanelKey,
  );
  const activeMainSlotKey = resolveActiveSlotKey(mainSlotItems, navState.activeMainSlotKey);

  useEffect(() => {
    if (navState.secondaryBottomPanelKey && bottomItems.length > 0 && !secondaryBottomKey) {
      workbenchNavigationStore.closeBottomSplit();
    }
  }, [navState.secondaryBottomPanelKey, bottomItems.length, secondaryBottomKey]);

  const handleDisablePlugin = useCallback(
    (pluginId: string) =>
      updatePreference.mutate(
        { pluginId, enabled: false, ...(projectId ? { projectId } : {}) },
        {
          onError: (err) => {
            console.warn('[workbench-shell] Failed to disable plugin:', pluginId, err);
            hostToastStore.show({
              message: t('error.toggleFailed'),
              detail: (err instanceof Error ? err.message : String(err ?? '')) || undefined,
              tone: 'error',
              sourcePluginId: 'atelier.workbench',
            });
          },
        },
      ),
    [projectId, t, updatePreference],
  );

  const sessionTitle = navState.originContext?.sessionTitle || t('workbench.untitledSession');
  const aiStatusLabel =
    navState.backgroundAiState === 'streaming'
      ? t('workbench.aiStreaming')
      : navState.backgroundAiState === 'ready'
        ? t('workbench.aiReady')
        : undefined;

  return (
    <div
      className="wb-shell"
      data-workbench-shell="true"
      data-workbench-visible={visible ? 'true' : 'false'}
      hidden={!visible}
      aria-hidden={!visible}
    >
      <WorkbenchHeader
        navState={navState}
        sessionTitle={sessionTitle}
        aiStatusLabel={aiStatusLabel}
        projectId={projectId}
        projectName={projectName}
        projects={projects}
        onSelectProject={onSelectProject}
        onReturnToChat={onReturnToChat}
        headerActionItems={headerActionItems}
        hasAgentSidebar={hasAgentSidebar}
        onDisablePlugin={handleDisablePlugin}
      />
      <div className="wb-body">
        <WorkbenchSidebar
          idPrefix={idPrefix}
          projectId={projectId}
          navState={navState}
          sidebarItems={sidebarItems}
          activeSidebarKey={activeSidebarKey}
          activeResizeCleanupRef={activeResizeCleanupRef}
          onDisablePlugin={handleDisablePlugin}
        />
        <div className="wb-workspace-column">
          <WorkbenchMainArea
            idPrefix={idPrefix}
            visible={visible}
            projectId={projectId}
            mainSurfaceSnapshot={mainSurfaceSnapshot}
            mainSlotItems={mainSlotItems}
            activeMainSlotKey={activeMainSlotKey}
            onDisablePlugin={handleDisablePlugin}
          />
          <WorkbenchBottomPanel
            idPrefix={idPrefix}
            projectId={projectId}
            navState={navState}
            bottomItems={bottomItems}
            activeBottomKey={activeBottomKey}
            secondaryBottomKey={secondaryBottomKey}
            activeResizeCleanupRef={activeResizeCleanupRef}
            onDisablePlugin={handleDisablePlugin}
          />
        </div>
        <WorkbenchAgentSidebar
          navState={navState}
          sessionTitle={sessionTitle}
          aiStatusLabel={aiStatusLabel}
          hasAgentSidebar={hasAgentSidebar}
          agentSidebar={agentSidebar}
          activeResizeCleanupRef={activeResizeCleanupRef}
          onReturnToChat={onReturnToChat}
        />
      </div>
      <WorkbenchStatusBar
        projectId={projectId}
        hasBottomItems={bottomItems.length > 0}
        hasAgentSidebar={hasAgentSidebar}
      />
    </div>
  );
}
