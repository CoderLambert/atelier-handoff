/**
 * @file 封装桌面浏览器的状态订阅与统一面板动作绑定。
 * @implementation 订阅桌面状态，按项目选择布局，观察浏览器尺寸以维护波次分页和放大状态。
 * @updated 2027-01-02T13:10:26+08:00
 */
import { useEffect, useState, type RefObject } from 'react';
import type { ActiveWaveTaskSummary } from '@shared/branch-orchestration';
import { useWavePrefillTabs } from '@/use-query/branch-orchestration/use-branch-launch-cloud';
import type { DesktopBrowserState } from '@shared/desktop/browser';
import { subscribeDesktopBrowserState } from '@/desktop-rpc/browser';
import {
  readProjectGridLayout,
  resolveWaveGridTabs,
  resolveLiveGridPresentation,
  writeProjectGridLayout,
  type GridLayoutMode,
} from './multi-slot-control-bar';
import {
  isBrowserActionReady,
  usePanelActionHandlers,
} from '../quick-actions/panel-action-runtime';

export function useDesktopBrowser(projectId: string | undefined) {
  const [state, setState] = useState<DesktopBrowserState>();
  useEffect(() => {
    const bridge = window.atelierDesktop;
    if (!bridge || !projectId) return;
    const cleanup = subscribeDesktopBrowserState((current) => {
      if (current.projectId === projectId) setState(current);
    });
    void bridge.command(projectId, 'state').catch(() => {});
    return cleanup;
  }, [projectId]);
  return state?.projectId === projectId ? state : undefined;
}

export function useDesktopBrowserPanelActions(options: {
  projectId: string;
  hasBridge: boolean;
  hasState: boolean;
  pending: boolean;
  transferring: boolean;
  canReload: boolean;
  onNewTab: () => void;
  onReload: () => void;
}) {
  return usePanelActionHandlers('atelier.browser', {
    projectId: options.projectId,
    ready: isBrowserActionReady({
      hasBridge: options.hasBridge,
      hasState: options.hasState,
      pending: options.pending,
      transferring: options.transferring,
    }),
    handlers: {
      'new-tab': options.onNewTab,
      reload: () => {
        if (options.canReload) options.onReload();
      },
    },
  });
}

export function useDesktopBrowserGridLayout(
  projectId: string,
  allTabs: DesktopBrowserState['tabs'],
  activeTabId: string | undefined,
  tasksByTabId: Readonly<Record<string, ActiveWaveTaskSummary>>,
  slot: RefObject<HTMLDivElement | null>,
) {
  const [gridLayoutsByProject, setGridLayoutsByProject] = useState<Record<string, GridLayoutMode>>(
    {},
  );
  const [maximizedTabId, setMaximizedTabId] = useState<string | null>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const launches = useWavePrefillTabs(projectId);
  const { tabs, waveTabs, staging, hasWave, layoutKey } = resolveWaveGridTabs(
    projectId,
    allTabs,
    activeTabId,
    tasksByTabId,
    launches,
  );
  const gridLayout = readProjectGridLayout(gridLayoutsByProject, layoutKey, hasWave);
  const effectiveGridLayout =
    tabs.length < 2 || (gridLayout === 'wave' && !hasWave) ? '1x1' : gridLayout;
  const presentation = resolveLiveGridPresentation(
    effectiveGridLayout === 'wave' ? waveTabs : tabs,
    activeTabId,
    effectiveGridLayout,
    maximizedTabId === activeTabId ? maximizedTabId : null,
    viewport,
  );

  useEffect(() => {
    const element = slot.current;
    if (!element || effectiveGridLayout !== 'wave') return;
    const observer = new ResizeObserver(() => {
      setViewport({ width: element.clientWidth, height: element.clientHeight });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [slot, effectiveGridLayout]);

  useEffect(() => {
    if (!presentation.maximizedTabId) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // The expanded browser itself is a dialog. Only other dialogs own Escape.
      const panel = slot.current?.closest('.workspace-browser-panel');
      if (
        [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some(
          (dialog) => dialog !== panel,
        )
      )
        return;
      setMaximizedTabId(null);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [presentation.maximizedTabId, slot]);

  return {
    staging,
    hasWave,
    effectiveGridLayout,
    gridPresentation: presentation,
    setGridLayout(next: GridLayoutMode) {
      setMaximizedTabId(null);
      setGridLayoutsByProject((current) => writeProjectGridLayout(current, layoutKey, next));
    },
    clearMaximized() {
      setMaximizedTabId(null);
    },
    toggleMaximize(tabId: string): boolean {
      if (presentation.maximizedTabId === tabId) {
        setMaximizedTabId(null);
        return false;
      }
      setMaximizedTabId(tabId);
      return true;
    },
  };
}
