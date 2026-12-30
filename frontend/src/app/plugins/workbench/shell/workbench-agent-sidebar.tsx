/**
 * @file WorkbenchShell 右侧 Agent 侧栏与底部统一状态栏组件。
 * @implementation 渲染可拖拽右侧 Agent 对话侧栏与底部 status-bar 槽位及面板快切按钮。
 * @updated 2026-12-26T06:58:00-08:00
 */
import {
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
} from 'react';
import { Bot, Maximize2, PanelBottom, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { LazyPluginSlotHost } from '@/app/plugins/slots/lazy-plugin-slot-host';
import {
  workbenchNavigationStore,
  type WorkbenchNavigationSnapshot,
} from '../workbench-navigation-store';
import { startWindowPointerResize } from './shell-helpers';
import { AppTooltip } from '@components/ui/tooltip';

export interface WorkbenchAgentSidebarProps {
  readonly navState: WorkbenchNavigationSnapshot;
  readonly sessionTitle: string;
  readonly aiStatusLabel?: string;
  readonly hasAgentSidebar: boolean;
  readonly agentSidebar?: ReactNode;
  readonly activeResizeCleanupRef: MutableRefObject<(() => void) | null>;
  readonly onReturnToChat: () => void;
}

export function WorkbenchAgentSidebar({
  navState,
  sessionTitle,
  aiStatusLabel,
  hasAgentSidebar,
  agentSidebar,
  activeResizeCleanupRef,
  onReturnToChat,
}: WorkbenchAgentSidebarProps) {
  const { t } = useUiTranslation('plugins');

  const handleAgentSidebarResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const startX = event.clientX;
      const startWidth = navState.agentSidebarWidthPx;
      startWindowPointerResize(activeResizeCleanupRef, event, (moveEvent) => {
        workbenchNavigationStore.setAgentSidebarWidth(startWidth + (startX - moveEvent.clientX));
      });
    },
    [activeResizeCleanupRef, navState.agentSidebarWidthPx],
  );

  if (!hasAgentSidebar || !navState.agentSidebarOpen) return null;

  return (
    <>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('workbench.resizeAgentSidebar')}
        className="wb-resize-v"
        onPointerDown={handleAgentSidebarResize}
      />
      <aside
        className="wb-agent-sidebar"
        data-workbench-agent-sidebar="true"
        aria-label={t('workbench.agentSidebarRegion')}
        style={{ width: `${navState.agentSidebarWidthPx}px` }}
      >
        <div className="wb-agent-sidebar-header">
          <div className="wb-agent-sidebar-title-wrap">
            <Bot className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="wb-agent-sidebar-badge">{t('workbench.agentSidebarRegion')}</span>
            <AppTooltip content={sessionTitle} side="bottom">
              <span className="wb-agent-sidebar-session">
                {sessionTitle || t('workbench.agentNewChat')}
              </span>
            </AppTooltip>
            {navState.backgroundAiState === 'streaming' ? (
              <AppTooltip content={aiStatusLabel} side="bottom">
                <span
                  className="wb-ai-dot"
                  data-ai-state="streaming"
                  role="status"
                  aria-label={aiStatusLabel}
                />
              </AppTooltip>
            ) : null}
          </div>
          <div className="wb-agent-sidebar-actions">
            <AppTooltip content={t('workbench.expandAgentChat')} side="bottom">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={t('workbench.expandAgentChat')}

                onClick={onReturnToChat}
              >
                <Maximize2 className="size-3.5" aria-hidden="true" />
              </Button>
            </AppTooltip>
            <AppTooltip content={t('workbench.closeAgentSidebar')} side="bottom">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={t('workbench.closeAgentSidebar')}

                onClick={() => workbenchNavigationStore.setAgentSidebarOpen(false)}
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            </AppTooltip>
          </div>
        </div>
        <div className="wb-agent-sidebar-body">{agentSidebar}</div>
      </aside>
    </>
  );
}

export interface WorkbenchStatusBarProps {
  readonly projectId: string | null;
  readonly hasBottomItems: boolean;
  readonly hasAgentSidebar: boolean;
}

export function WorkbenchStatusBar({
  projectId,
  hasBottomItems,
  hasAgentSidebar,
}: WorkbenchStatusBarProps) {
  const { t } = useUiTranslation('plugins');

  return (
    <footer className="wb-statusbar" aria-label={t('workbench.statusBarRegion')}>
      <div className="wb-statusbar-left">
        <LazyPluginSlotHost
          slotId="status-bar"
          projectId={projectId}
          className="wb-statusbar-slot"
        />
      </div>
      <div className="wb-statusbar-right">
        {hasBottomItems ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-5 px-1.5"
            onClick={() => workbenchNavigationStore.toggleBottomPanel()}
          >
            <PanelBottom className="size-3 shrink-0" aria-hidden="true" />
            <span>{t('workbench.bottomPanelRegion')}</span>
          </Button>
        ) : null}
        {hasAgentSidebar ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-5 px-1.5"
            onClick={() => workbenchNavigationStore.toggleAgentSidebar()}
          >
            <Bot className="size-3 shrink-0" aria-hidden="true" />
            <span>{t('workbench.agentSidebarRegion')}</span>
          </Button>
        ) : null}
      </div>
    </footer>
  );
}
