/**
 * @file 渲染宿主托管的全屏独立四区工作台（WorkbenchShell）。
 * @implementation 统一编排顶部「← 返回对话」上下文胶囊、左侧活动栏 + ide-sidebar、右侧共享 ide-main 无滚动条多标签区、底部 ide-bottom-panel（支持 keepAlive 保活与最大化）与底部统一状态栏；各插件视图均独立包裹 PluginErrorBoundary。
 * @updated 2026-12-26T00:30:00-06:00
 */
import {
  type ComponentType,
  type ReactNode,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  ArrowLeft,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  FolderOpen,
  Maximize2,
  Minimize2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  X,
} from 'lucide-react';
import type { PluginSlotRenderProps, PluginSurfaceRenderProps } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { hostToastStore } from '@components/ui/toast-store';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { useUiTranslation } from '@/i18n';
import { useUpdatePluginPreference } from '@/use-query/plugins/use-update-plugin-preference';
import { resolvePluginIcon } from '../icons';
import { trustedPluginRegistry, type RegisteredPluginSlotItem } from '../host-sdk/slot-registry';
import { trustedPluginLoader } from '../host-sdk/trusted-loader';
import { LazyPluginSlotHost } from '../slots/lazy-plugin-slot-host';
import { PluginErrorBoundary } from '../slots/plugin-error-boundary';
import {
  disambiguateSurfaceTabs,
  pluginSurfaceRegistry,
  type PluginSurfaceTab,
} from '../surfaces/surface-store';
import {
  buildSlotItemKey,
  resolveActiveSlotKey,
  resolveSecondaryBottomSlotKey,
  workbenchNavigationStore,
} from './workbench-navigation-store';
import './workbench-shell.css';

export interface WorkbenchShellProps {
  readonly visible: boolean;
  readonly projectId: string | null;
  readonly projectName?: string;
  readonly projects?: readonly {
    readonly id: string;
    readonly name: string;
    readonly path: string;
  }[];
  readonly onSelectProject?: (projectId: string) => void;
  readonly onReturnToChat: () => void;
  readonly hasAgentSidebar?: boolean;
  readonly agentSidebar?: ReactNode;
}

const resolveSlotLabel = (item: RegisteredPluginSlotItem): string =>
  item.label ?? item.title ?? item.id;
function readSlotBadge(item: RegisteredPluginSlotItem): string | null {
  if (!item.badge) return null;
  try {
    const v = item.badge();
    return v === null || v === undefined || v === '' ? null : String(v);
  } catch {
    return null;
  }
}

function moveRovingIndex(
  current: number,
  length: number,
  key: string,
  orientation: 'horizontal' | 'vertical',
): number | null {
  if (length <= 0) return null;
  const prevKey = orientation === 'vertical' ? 'ArrowUp' : 'ArrowLeft';
  const nextKey = orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight';
  if (key === nextKey) return (current + 1) % length;
  if (key === prevKey) return (current - 1 + length) % length;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  return null;
}

export const encodeWorkbenchDomIdSegment = (raw: string): string => encodeURIComponent(raw);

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
  const encId = encodeWorkbenchDomIdSegment;
  const bindMapRef =
    (map: Map<string, HTMLButtonElement>, key: string) => (el: HTMLButtonElement | null) =>
      el ? void map.set(key, el) : void map.delete(key);

  const updatePreference = useUpdatePluginPreference();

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
  }, [visible]);

  const activeSidebarKey = resolveActiveSlotKey(sidebarItems, navState.activeSidebarKey);
  const activeBottomKey = resolveActiveSlotKey(bottomItems, navState.activeBottomPanelKey);
  const secondaryBottomKey = resolveSecondaryBottomSlotKey(
    bottomItems,
    activeBottomKey,
    navState.secondaryBottomPanelKey,
  );
  const bottomItemKeys = bottomItems.map((item) => buildSlotItemKey(item.pluginId, item.id));
  const activeMainSlotKey = resolveActiveSlotKey(mainSlotItems, navState.activeMainSlotKey);

  const activeSidebarItem = sidebarItems.find(
    (item) => buildSlotItemKey(item.pluginId, item.id) === activeSidebarKey,
  );
  const disambiguatedMainTabs = disambiguateSurfaceTabs(mainSurfaceSnapshot.tabs);
  const hasSurfaceTabs = disambiguatedMainTabs.length > 0;
  const mainTabCount = hasSurfaceTabs ? disambiguatedMainTabs.length : mainSlotItems.length;
  const showMainTabBar = mainTabCount > 1;

  const tabStripRef = useRef<HTMLDivElement | null>(null);
  const activeResizeCleanupRef = useRef<(() => void) | null>(null);
  const [tabOverflow, setTabOverflow] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  useEffect(
    () => () => {
      activeResizeCleanupRef.current?.();
      activeResizeCleanupRef.current = null;
    },
    [],
  );
  const activityRefs = useRef(new Map<string, HTMLButtonElement>());
  const bottomTabRefs = useRef(new Map<string, HTMLButtonElement>());
  const secondaryBottomTabRefs = useRef(new Map<string, HTMLButtonElement>());
  const bottomContentRef = useRef<HTMLDivElement | null>(null);
  const mainTabRefs = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    if (navState.secondaryBottomPanelKey && bottomItems.length > 0 && !secondaryBottomKey)
      workbenchNavigationStore.closeBottomSplit();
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

  const handleSidebarResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      activeResizeCleanupRef.current?.();
      const startX = event.clientX;
      const startWidth = navState.sidebarWidthPx;
      const onMove = (moveEvent: PointerEvent) => {
        workbenchNavigationStore.setSidebarWidth(startWidth + (moveEvent.clientX - startX));
      };
      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', cleanup);
        window.removeEventListener('pointercancel', cleanup);
        if (activeResizeCleanupRef.current === cleanup) {
          activeResizeCleanupRef.current = null;
        }
      };
      activeResizeCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', cleanup);
      window.addEventListener('pointercancel', cleanup);
    },
    [navState.sidebarWidthPx],
  );

  const handleAgentSidebarResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      activeResizeCleanupRef.current?.();
      const startX = event.clientX;
      const startWidth = navState.agentSidebarWidthPx;
      const onMove = (moveEvent: PointerEvent) => {
        workbenchNavigationStore.setAgentSidebarWidth(startWidth + (startX - moveEvent.clientX));
      };
      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', cleanup);
        window.removeEventListener('pointercancel', cleanup);
        if (activeResizeCleanupRef.current === cleanup) {
          activeResizeCleanupRef.current = null;
        }
      };
      activeResizeCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', cleanup);
      window.addEventListener('pointercancel', cleanup);
    },
    [navState.agentSidebarWidthPx],
  );

  const handleBottomResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      activeResizeCleanupRef.current?.();
      const startY = event.clientY;
      const startHeight = navState.bottomPanelHeightPx;
      const onMove = (moveEvent: PointerEvent) => {
        workbenchNavigationStore.setBottomPanelHeight(startHeight + (startY - moveEvent.clientY));
      };
      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', cleanup);
        window.removeEventListener('pointercancel', cleanup);
        if (activeResizeCleanupRef.current === cleanup) {
          activeResizeCleanupRef.current = null;
        }
      };
      activeResizeCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', cleanup);
      window.addEventListener('pointercancel', cleanup);
    },
    [navState.bottomPanelHeightPx],
  );

  const syncTabOverflow = useCallback(() => {
    const el = tabStripRef.current;
    if (!el) {
      setTabOverflow((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      return;
    }
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setTabOverflow((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    const el = tabStripRef.current;
    syncTabOverflow();
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncTabOverflow);
    observer.observe(el);
    return () => observer.disconnect();
  }, [syncTabOverflow, mainSurfaceSnapshot.tabs.length, mainSlotItems.length, visible]);

  const handleTabStripWheel = useCallback((event: ReactWheelEvent<HTMLDivElement>) => {
    const el = tabStripRef.current;
    if (!el || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    el.scrollLeft += event.deltaY;
  }, []);

  const nudgeTabStrip = useCallback((deltaPx: number) => {
    const el = tabStripRef.current;
    if (!el) return;
    el.scrollBy({ left: deltaPx, behavior: 'smooth' });
  }, []);

  const handleActivityKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const idx = sidebarItems.findIndex(
        (item) => buildSlotItemKey(item.pluginId, item.id) === activeSidebarKey,
      );
      const nextIdx = moveRovingIndex(Math.max(idx, 0), sidebarItems.length, event.key, 'vertical');
      if (nextIdx === null) return;
      const nextItem = sidebarItems[nextIdx];
      if (!nextItem) return;
      event.preventDefault();
      const nextKey = buildSlotItemKey(nextItem.pluginId, nextItem.id);
      workbenchNavigationStore.setActiveSidebarKey(nextKey);
      activityRefs.current.get(nextKey)?.focus();
    },
    [sidebarItems, activeSidebarKey],
  );

  const handleBottomTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const idx = bottomItems.findIndex(
        (item) => buildSlotItemKey(item.pluginId, item.id) === activeBottomKey,
      );
      const nextIdx = moveRovingIndex(
        Math.max(idx, 0),
        bottomItems.length,
        event.key,
        'horizontal',
      );
      if (nextIdx === null) return;
      const nextItem = bottomItems[nextIdx];
      if (!nextItem) return;
      event.preventDefault();
      const nextKey = buildSlotItemKey(nextItem.pluginId, nextItem.id);
      workbenchNavigationStore.setActiveBottomPanelKey(nextKey);
      bottomTabRefs.current.get(nextKey)?.focus();
    },
    [bottomItems, activeBottomKey],
  );

  const secondaryBottomCandidates = bottomItems.filter(
    (item) => buildSlotItemKey(item.pluginId, item.id) !== activeBottomKey,
  );

  const handleSecondaryBottomTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const idx = secondaryBottomCandidates.findIndex(
        (item) => buildSlotItemKey(item.pluginId, item.id) === secondaryBottomKey,
      );
      const nextIdx = moveRovingIndex(
        Math.max(idx, 0),
        secondaryBottomCandidates.length,
        event.key,
        'horizontal',
      );
      if (nextIdx === null) return;
      const nextItem = secondaryBottomCandidates[nextIdx];
      if (!nextItem) return;
      event.preventDefault();
      const nextKey = buildSlotItemKey(nextItem.pluginId, nextItem.id);
      workbenchNavigationStore.setSecondaryBottomPanelKey(nextKey);
      secondaryBottomTabRefs.current.get(nextKey)?.focus();
    },
    [secondaryBottomCandidates, secondaryBottomKey],
  );

  const handleBottomSplitResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const container = bottomContentRef.current;
    if (!container) return;
    event.preventDefault();
    activeResizeCleanupRef.current?.();
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    const onMove = (moveEvent: PointerEvent) => {
      const pct = ((moveEvent.clientX - rect.left) / rect.width) * 100;
      workbenchNavigationStore.setBottomSplitRatio(pct);
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      if (activeResizeCleanupRef.current === cleanup) {
        activeResizeCleanupRef.current = null;
      }
    };
    activeResizeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  }, []);

  const handleMainTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (hasSurfaceTabs) {
        const tabs = mainSurfaceSnapshot.tabs;
        const idx = tabs.findIndex((tab) => tab.key === mainSurfaceSnapshot.activeTabKey);
        const nextIdx = moveRovingIndex(Math.max(idx, 0), tabs.length, event.key, 'horizontal');
        if (nextIdx === null) return;
        const nextTab = tabs[nextIdx];
        if (!nextTab) return;
        event.preventDefault();
        pluginSurfaceRegistry.focusTab(nextTab.key);
        mainTabRefs.current.get(nextTab.key)?.focus();
        return;
      }
      const idx = mainSlotItems.findIndex(
        (item) => buildSlotItemKey(item.pluginId, item.id) === activeMainSlotKey,
      );
      const nextIdx = moveRovingIndex(
        Math.max(idx, 0),
        mainSlotItems.length,
        event.key,
        'horizontal',
      );
      if (nextIdx === null) return;
      const nextItem = mainSlotItems[nextIdx];
      if (!nextItem) return;
      event.preventDefault();
      const nextKey = buildSlotItemKey(nextItem.pluginId, nextItem.id);
      workbenchNavigationStore.setActiveMainSlotKey(nextKey);
      mainTabRefs.current.get(nextKey)?.focus();
    },
    [
      hasSurfaceTabs,
      mainSurfaceSnapshot.tabs,
      mainSurfaceSnapshot.activeTabKey,
      mainSlotItems,
      activeMainSlotKey,
    ],
  );

  const sessionTitle = navState.originContext?.sessionTitle || t('workbench.untitledSession');
  const aiStatusLabel =
    navState.backgroundAiState === 'streaming'
      ? t('workbench.aiStreaming')
      : navState.backgroundAiState === 'ready'
        ? t('workbench.aiReady')
        : undefined;

  const renderSurfacePane = (tab: PluginSurfaceTab) => {
    const def = pluginSurfaceRegistry.getDefinition(tab.pluginId, tab.surfaceId);
    const isActive = tab.key === mainSurfaceSnapshot.activeTabKey;
    if (!def) return null;
    const SurfaceComponent = def.render as ComponentType<PluginSurfaceRenderProps>;
    return (
      <div
        key={tab.key}
        role="tabpanel"
        id={`${idPrefix}-main-panel-${encId(tab.key)}`}
        aria-labelledby={showMainTabBar ? `${idPrefix}-main-tab-${encId(tab.key)}` : undefined}
        aria-label={!showMainTabBar ? tab.title : undefined}
        hidden={!isActive}
        data-plugin-id={tab.pluginId}
        data-plugin-surface={tab.surfaceId}
        className="wb-slot-pane"
      >
        <PluginErrorBoundary
          pluginId={tab.pluginId}
          compact={false}
          onDisablePlugin={handleDisablePlugin}
        >
          <SurfaceComponent
            pluginId={tab.pluginId}
            surfaceId={tab.surfaceId}
            resourceKey={tab.resourceKey}
            title={tab.title}
            params={tab.params}
            projectId={projectId}
            refreshSeq={tab.refreshSeq}
            close={() => pluginSurfaceRegistry.closeTab(tab.key)}
          />
        </PluginErrorBoundary>
      </div>
    );
  };

  const renderSlotItems = (
    items: readonly RegisteredPluginSlotItem[],
    slotId: 'ide-sidebar' | 'ide-main' | 'ide-bottom-panel',
    activeKey: string | null,
    panelPrefix: string,
  ) =>
    items.map((item) => {
      const key = buildSlotItemKey(item.pluginId, item.id);
      const isActive = key === activeKey;
      if (!isActive && !item.keepAlive) return null;
      const Contribution = item.render as ComponentType<PluginSlotRenderProps>;
      const mountKey = item.projectScoped ? `${key}:${projectId ?? 'global'}` : key;
      return (
        <div
          key={mountKey}
          role="tabpanel"
          id={`${panelPrefix}-panel-${encId(key)}`}
          aria-labelledby={`${panelPrefix}-tab-${encId(key)}`}
          hidden={!isActive}
          data-plugin-id={item.pluginId}
          data-plugin-slot-item={item.id}
          data-keep-alive={item.keepAlive ? 'true' : undefined}
          className="wb-slot-pane"
        >
          <PluginErrorBoundary
            pluginId={item.pluginId}
            compact={false}
            onDisablePlugin={handleDisablePlugin}
          >
            <Contribution
              pluginId={item.pluginId}
              slotId={slotId}
              contributionId={item.id}
              projectId={projectId}
            />
          </PluginErrorBoundary>
        </div>
      );
    });

  return (
    <div
      className="wb-shell"
      data-workbench-shell="true"
      data-workbench-visible={visible ? 'true' : 'false'}
      hidden={!visible}
      aria-hidden={!visible}
    >
      {/* Top Workbench Header */}
      <header className="wb-header">
        <div className="wb-header-left">
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="wb-return-capsule"
            aria-label={t('workbench.returnToChatAria', { title: sessionTitle })}
            title={t('workbench.returnToChatAria', { title: sessionTitle })}
            onClick={onReturnToChat}
          >
            <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="wb-return-label">{t('workbench.returnToChat')}</span>
            <span className="wb-return-sep" aria-hidden="true">
              ·
            </span>
            <span className="wb-return-session">{sessionTitle}</span>
            {navState.backgroundAiState !== 'idle' ? (
              <span
                className="wb-ai-dot"
                data-ai-state={navState.backgroundAiState}
                role="status"
                aria-label={aiStatusLabel}
                title={aiStatusLabel}
              />
            ) : null}
            <kbd className="wb-kbd-hint" aria-hidden="true">
              {t('workbench.shortcutToggle')}
            </kbd>
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant={navState.sidebarOpen ? 'secondary' : 'ghost'}
            aria-label={t('workbench.toggleSidebar')}
            aria-pressed={navState.sidebarOpen}
            title={t('workbench.toggleSidebar')}
            onClick={() => workbenchNavigationStore.toggleSidebar()}
          >
            <PanelLeft className="size-3.5" aria-hidden="true" />
          </Button>
          {projectName ? (
            projects && projects.length > 1 && onSelectProject ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="wb-project-pill wb-project-pill--interactive"
                    title={`${projectName} — ${t('workbench.switchProject')}`}
                    aria-label={t('workbench.switchProjectMenu')}
                  >
                    <FolderOpen className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{projectName}</span>
                    <ChevronDown className="size-3 shrink-0 opacity-70" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64">
                  <DropdownMenuRadioGroup
                    value={projectId ?? ''}
                    onValueChange={(nextProjectId) => {
                      if (nextProjectId && nextProjectId !== projectId) {
                        onSelectProject(nextProjectId);
                      }
                    }}
                  >
                    {projects.map((item) => (
                      <DropdownMenuRadioItem
                        key={item.id}
                        value={item.id}
                        className="flex flex-col items-start gap-0.5 py-1.5"
                      >
                        <span className="max-w-full truncate font-medium">{item.name}</span>
                        <span className="max-w-full truncate text-[11px] text-muted-foreground">
                          {item.path}
                        </span>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <span className="wb-project-pill" title={projectName}>
                <FolderOpen className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{projectName}</span>
              </span>
            )
          ) : null}
        </div>
        <div className="wb-header-right">
          {headerActionItems.length > 0 ? (
            <div className="wb-header-slot-items" data-plugin-slot="ide-header-actions">
              {headerActionItems.map((item) => {
                const key = buildSlotItemKey(item.pluginId, item.id);
                const Contribution = item.render as ComponentType<PluginSlotRenderProps>;
                const mountKey = item.projectScoped ? `${key}:${projectId ?? 'global'}` : key;
                return (
                  <PluginErrorBoundary
                    key={mountKey}
                    pluginId={item.pluginId}
                    compact={true}
                    onDisablePlugin={handleDisablePlugin}
                  >
                    <Contribution
                      pluginId={item.pluginId}
                      slotId="ide-header-actions"
                      contributionId={item.id}
                      projectId={projectId}
                    />
                  </PluginErrorBoundary>
                );
              })}
            </div>
          ) : null}
          <Button
            type="button"
            size="icon-xs"
            variant={navState.bottomPanelOpen ? 'secondary' : 'ghost'}
            aria-label={t('workbench.toggleBottomPanel')}
            aria-pressed={navState.bottomPanelOpen}
            title={t('workbench.toggleBottomPanel')}
            onClick={() => workbenchNavigationStore.toggleBottomPanel()}
          >
            <PanelBottom className="size-3.5" aria-hidden="true" />
          </Button>
          {hasAgentSidebar ? (
            <Button
              type="button"
              size="icon-xs"
              variant={navState.agentSidebarOpen ? 'secondary' : 'ghost'}
              className="wb-header-agent-btn"
              aria-label={t('workbench.toggleAgentSidebar')}
              aria-pressed={navState.agentSidebarOpen}
              title={t('workbench.toggleAgentSidebar')}
              onClick={() => workbenchNavigationStore.toggleAgentSidebar()}
            >
              <PanelRight className="size-3.5" aria-hidden="true" />
              {!navState.agentSidebarOpen && navState.backgroundAiState !== 'idle' ? (
                <span
                  className="wb-header-agent-dot wb-ai-dot"
                  data-ai-state={navState.backgroundAiState}
                  aria-hidden="true"
                />
              ) : null}
            </Button>
          ) : null}
        </div>
      </header>

      {/* Main 4-Zone Body */}
      <div className="wb-body">
        {/* Zone 1a: Left Activity Bar */}
        <nav
          className="wb-activity-bar"
          role="tablist"
          aria-orientation="vertical"
          aria-label={t('workbench.activityBar')}
          onKeyDown={handleActivityKeyDown}
        >
          {sidebarItems.map((item) => {
            const key = buildSlotItemKey(item.pluginId, item.id);
            const selected = navState.sidebarOpen && key === activeSidebarKey;
            const label = resolveSlotLabel(item);
            const Icon = resolvePluginIcon(item.icon ?? 'puzzle');
            const badge = readSlotBadge(item);
            return (
              <button
                key={key}
                ref={bindMapRef(activityRefs.current, key)}
                type="button"
                role="tab"
                id={`${idPrefix}-sidebar-tab-${encId(key)}`}
                aria-controls={`${idPrefix}-sidebar-panel-${encId(key)}`}
                aria-selected={selected}
                aria-label={label}
                title={label}
                tabIndex={key === activeSidebarKey ? 0 : -1}
                className="wb-activity-btn"
                onClick={() => {
                  if (selected) {
                    workbenchNavigationStore.setSidebarOpen(false);
                  } else {
                    workbenchNavigationStore.setActiveSidebarKey(key);
                  }
                }}
              >
                <Icon className="size-4" aria-hidden="true" />
                {badge ? (
                  <span className="wb-activity-badge" aria-hidden="true">
                    {badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* Zone 1b: Resizable ide-sidebar (kept mounted via hidden so keepAlive views survive collapse) */}
        <aside
          className="wb-sidebar"
          data-plugin-slot="ide-sidebar"
          aria-label={t('workbench.sidebarRegion')}
          hidden={!navState.sidebarOpen}
          style={{ width: `${navState.sidebarWidthPx}px` }}
        >
          <div className="wb-sidebar-header">
            <span className="wb-sidebar-title">
              {activeSidebarItem
                ? resolveSlotLabel(activeSidebarItem)
                : t('workbench.sidebarRegion')}
            </span>
          </div>
          <div className="wb-sidebar-content">
            {sidebarItems.length === 0 ? (
              <div className="wb-empty-state" role="status">
                <p className="wb-empty-text">{t('workbench.emptySidebar')}</p>
              </div>
            ) : (
              renderSlotItems(sidebarItems, 'ide-sidebar', activeSidebarKey, `${idPrefix}-sidebar`)
            )}
          </div>
        </aside>
        {navState.sidebarOpen ? (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t('workbench.resizeSidebar')}
            className="wb-resize-v"
            onPointerDown={handleSidebarResize}
          />
        ) : null}

        {/* Right Column: Zone 2 (ide-main) + Zone 3 (ide-bottom-panel) */}
        <div className="wb-workspace-column">
          {/* Zone 2: Shared ide-main */}
          <section
            className="wb-main-area"
            data-plugin-slot="ide-main"
            aria-label={t('workbench.mainRegion')}
          >
            {showMainTabBar ? (
              <div className="wb-main-tabbar">
                {tabOverflow.left || tabOverflow.right ? (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    disabled={!tabOverflow.left}
                    aria-label={t('workbench.scrollTabsLeft')}
                    onClick={() => nudgeTabStrip(-160)}
                  >
                    <ChevronLeft className="size-3.5" aria-hidden="true" />
                  </Button>
                ) : null}
                <div
                  className="wb-main-tabstrip-wrap"
                  data-overflow-left={tabOverflow.left ? 'true' : 'false'}
                  data-overflow-right={tabOverflow.right ? 'true' : 'false'}
                >
                  <div
                    ref={tabStripRef}
                    role="tablist"
                    aria-label={t('workbench.mainRegion')}
                    className="wb-main-tabstrip"
                    onScroll={syncTabOverflow}
                    onWheel={handleTabStripWheel}
                    onKeyDown={handleMainTabKeyDown}
                  >
                    {hasSurfaceTabs
                      ? disambiguatedMainTabs.map(({ tab, displayLabel, parentHint }) => {
                          const isActive = tab.key === mainSurfaceSnapshot.activeTabKey;
                          return (
                            <div
                              key={tab.key}
                              className="wb-main-tab-item"
                              data-active={isActive ? 'true' : 'false'}
                            >
                              <button
                                ref={bindMapRef(mainTabRefs.current, tab.key)}
                                type="button"
                                role="tab"
                                id={`${idPrefix}-main-tab-${encId(tab.key)}`}
                                aria-controls={`${idPrefix}-main-panel-${encId(tab.key)}`}
                                aria-selected={isActive}
                                tabIndex={isActive ? 0 : -1}
                                className="wb-main-tab"
                                onClick={() => pluginSurfaceRegistry.focusTab(tab.key)}
                              >
                                <span>{displayLabel}</span>
                                {parentHint ? (
                                  <span className="wb-main-tab-parent">{parentHint}</span>
                                ) : null}
                              </button>
                              <button
                                type="button"
                                className="wb-main-tab-close"
                                aria-label={t('workbench.closeTab', { title: displayLabel })}
                                onClick={() => pluginSurfaceRegistry.closeTab(tab.key)}
                              >
                                <X className="size-3" aria-hidden="true" />
                              </button>
                            </div>
                          );
                        })
                      : mainSlotItems.map((item) => {
                          const key = buildSlotItemKey(item.pluginId, item.id);
                          const isActive = key === activeMainSlotKey;
                          const label = resolveSlotLabel(item);
                          return (
                            <div
                              key={key}
                              className="wb-main-tab-item"
                              data-active={isActive ? 'true' : 'false'}
                            >
                              <button
                                ref={bindMapRef(mainTabRefs.current, key)}
                                type="button"
                                role="tab"
                                id={`${idPrefix}-main-tab-${encId(key)}`}
                                aria-controls={`${idPrefix}-main-panel-${encId(key)}`}
                                aria-selected={isActive}
                                tabIndex={isActive ? 0 : -1}
                                className="wb-main-tab"
                                onClick={() => workbenchNavigationStore.setActiveMainSlotKey(key)}
                              >
                                <span>{label}</span>
                              </button>
                            </div>
                          );
                        })}
                  </div>
                </div>
                {tabOverflow.left || tabOverflow.right ? (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    disabled={!tabOverflow.right}
                    aria-label={t('workbench.scrollTabsRight')}
                    onClick={() => nudgeTabStrip(160)}
                  >
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </Button>
                ) : null}
                {hasSurfaceTabs ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="wb-tabs-count-btn"
                        aria-label={t('workbench.openTabsMenu', {
                          count: disambiguatedMainTabs.length,
                        })}
                      >
                        <span>{disambiguatedMainTabs.length}</span>
                        <ChevronDown className="size-3" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuGroup>
                        {disambiguatedMainTabs.map(({ tab, displayLabel, parentHint }) => (
                          <DropdownMenuItem
                            key={tab.key}
                            onSelect={() => pluginSurfaceRegistry.focusTab(tab.key)}
                          >
                            <span className="truncate">{displayLabel}</span>
                            {parentHint ? (
                              <span className="wb-main-tab-parent ml-2">{parentHint}</span>
                            ) : null}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuGroup>
                      <DropdownMenuSeparator />
                      <DropdownMenuGroup>
                        {mainSurfaceSnapshot.activeTabKey ? (
                          <DropdownMenuItem
                            onSelect={() => {
                              if (mainSurfaceSnapshot.activeTabKey) {
                                pluginSurfaceRegistry.closeOtherTabs(
                                  mainSurfaceSnapshot.activeTabKey,
                                  'ide-main',
                                );
                              }
                            }}
                          >
                            {t('workbench.closeOtherTabs')}
                          </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem
                          onSelect={() => pluginSurfaceRegistry.closeAllTabs('ide-main')}
                        >
                          {t('workbench.closeAllTabs')}
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
            ) : null}
            <div className="wb-main-content">
              {hasSurfaceTabs ? mainSurfaceSnapshot.tabs.map(renderSurfacePane) : null}
              {mainSlotItems.length > 0
                ? renderSlotItems(
                    mainSlotItems,
                    'ide-main',
                    hasSurfaceTabs ? null : activeMainSlotKey,
                    `${idPrefix}-main`,
                  )
                : null}
              {!hasSurfaceTabs && mainSlotItems.length === 0 ? (
                <div className="wb-empty-state" role="status">
                  <p className="wb-empty-text">{t('workbench.emptyMain')}</p>
                </div>
              ) : null}
            </div>
          </section>

          {/* Zone 3: Bottom ide-bottom-panel (kept mounted via hidden so keepAlive views like Terminal survive collapse) */}
          {bottomItems.length > 0 ? (
            <>
              {navState.bottomPanelOpen && !navState.bottomPanelMaximized ? (
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label={t('workbench.resizeBottomPanel')}
                  className="wb-resize-h"
                  onPointerDown={handleBottomResize}
                />
              ) : null}
              <section
                className="wb-bottom-panel"
                data-plugin-slot="ide-bottom-panel"
                data-maximized={navState.bottomPanelMaximized ? 'true' : 'false'}
                aria-label={t('workbench.bottomPanelRegion')}
                hidden={!navState.bottomPanelOpen}
                style={
                  navState.bottomPanelMaximized
                    ? undefined
                    : { height: `${navState.bottomPanelHeightPx}px` }
                }
              >
                <div className="wb-bottom-header">
                  <div
                    role="tablist"
                    aria-label={t('workbench.bottomPanelRegion')}
                    className="wb-bottom-tabs"
                    onKeyDown={handleBottomTabKeyDown}
                  >
                    {bottomItems.map((item) => {
                      const key = buildSlotItemKey(item.pluginId, item.id);
                      const selected = key === activeBottomKey;
                      const label = resolveSlotLabel(item);
                      const Icon = resolvePluginIcon(item.icon ?? 'panel-bottom');
                      const badge = readSlotBadge(item);
                      return (
                        <button
                          key={key}
                          ref={bindMapRef(bottomTabRefs.current, key)}
                          type="button"
                          role="tab"
                          id={`${idPrefix}-bottom-tab-${encId(key)}`}
                          aria-controls={`${idPrefix}-bottom-panel-${encId(key)}`}
                          aria-selected={selected}
                          data-secondary={key === secondaryBottomKey ? 'true' : undefined}
                          tabIndex={selected ? 0 : -1}
                          className="wb-bottom-tab"
                          onClick={() => workbenchNavigationStore.setActiveBottomPanelKey(key)}
                        >
                          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                          <span>{label}</span>
                          {badge ? (
                            <span className="wb-bottom-tab-badge" aria-hidden="true">
                              {badge}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                  {secondaryBottomKey ? (
                    <div className="wb-bottom-secondary-bar">
                      <span className="wb-bottom-header-sep" aria-hidden="true" />
                      <div
                        role="tablist"
                        aria-label={t('workbench.secondaryBottomPanelRegion')}
                        className="wb-bottom-tabs"
                        onKeyDown={handleSecondaryBottomTabKeyDown}
                      >
                        {secondaryBottomCandidates.map((item) => {
                          const key = buildSlotItemKey(item.pluginId, item.id);
                          const selected = key === secondaryBottomKey;
                          const label = resolveSlotLabel(item);
                          const Icon = resolvePluginIcon(item.icon ?? 'panel-bottom');
                          const badge = readSlotBadge(item);
                          return (
                            <button
                              key={key}
                              ref={bindMapRef(secondaryBottomTabRefs.current, key)}
                              type="button"
                              role="tab"
                              id={`${idPrefix}-bottom-secondary-tab-${encId(key)}`}
                              aria-controls={`${idPrefix}-bottom-panel-${encId(key)}`}
                              aria-selected={selected}
                              tabIndex={selected ? 0 : -1}
                              className="wb-bottom-tab"
                              onClick={() =>
                                workbenchNavigationStore.setSecondaryBottomPanelKey(key)
                              }
                            >
                              <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                              <span>{label}</span>
                              {badge ? (
                                <span className="wb-bottom-tab-badge" aria-hidden="true">
                                  {badge}
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                  <div className="wb-bottom-actions">
                    {bottomItems.length >= 2 ? (
                      <Button
                        type="button"
                        size="icon-xs"
                        variant={secondaryBottomKey ? 'secondary' : 'ghost'}
                        aria-label={
                          secondaryBottomKey
                            ? t('workbench.closeBottomSplit')
                            : t('workbench.splitBottomPanel')
                        }
                        aria-pressed={Boolean(secondaryBottomKey)}
                        title={
                          secondaryBottomKey
                            ? t('workbench.closeBottomSplit')
                            : t('workbench.splitBottomPanel')
                        }
                        onClick={() => {
                          if (secondaryBottomKey) {
                            workbenchNavigationStore.closeBottomSplit();
                          } else {
                            workbenchNavigationStore.openBottomSplit(
                              null,
                              bottomItemKeys,
                              activeBottomKey,
                            );
                          }
                        }}
                      >
                        <Columns2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={
                        navState.bottomPanelMaximized ? t('surface.restore') : t('surface.maximize')
                      }
                      onClick={() => workbenchNavigationStore.toggleBottomPanelMaximized()}
                    >
                      {navState.bottomPanelMaximized ? (
                        <Minimize2 className="size-3.5" aria-hidden="true" />
                      ) : (
                        <Maximize2 className="size-3.5" aria-hidden="true" />
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t('dock.closeDrawer')}
                      onClick={() => workbenchNavigationStore.setBottomPanelOpen(false)}
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                <div
                  ref={bottomContentRef}
                  className="wb-bottom-content"
                  data-split={secondaryBottomKey ? 'true' : 'false'}
                >
                  {bottomItems.map((item) => {
                    const key = buildSlotItemKey(item.pluginId, item.id);
                    const isPrimary = key === activeBottomKey;
                    const isSecondary = key === secondaryBottomKey;
                    const isVisiblePane = isPrimary || isSecondary;
                    if (!isVisiblePane && !item.keepAlive) return null;
                    const Contribution = item.render as ComponentType<PluginSlotRenderProps>;
                    const mountKey = item.projectScoped ? `${key}:${projectId ?? 'global'}` : key;
                    const paneStyle = secondaryBottomKey
                      ? isPrimary
                        ? { flex: `0 0 ${navState.bottomSplitRatio}%`, order: 0 }
                        : isSecondary
                          ? { flex: '1 1 0', order: 2 }
                          : undefined
                      : undefined;
                    return (
                      <div
                        key={mountKey}
                        role="tabpanel"
                        id={`${idPrefix}-bottom-panel-${encId(key)}`}
                        aria-labelledby={
                          isSecondary
                            ? `${idPrefix}-bottom-secondary-tab-${encId(key)}`
                            : `${idPrefix}-bottom-tab-${encId(key)}`
                        }
                        hidden={!isVisiblePane}
                        data-plugin-id={item.pluginId}
                        data-plugin-slot-item={item.id}
                        data-keep-alive={item.keepAlive ? 'true' : undefined}
                        data-bottom-pane={
                          secondaryBottomKey
                            ? isPrimary
                              ? 'primary'
                              : isSecondary
                                ? 'secondary'
                                : undefined
                            : undefined
                        }
                        className="wb-slot-pane"
                        style={paneStyle}
                      >
                        <PluginErrorBoundary
                          pluginId={item.pluginId}
                          compact={false}
                          onDisablePlugin={handleDisablePlugin}
                        >
                          <Contribution
                            pluginId={item.pluginId}
                            slotId="ide-bottom-panel"
                            contributionId={item.id}
                            projectId={projectId}
                          />
                        </PluginErrorBoundary>
                      </div>
                    );
                  })}
                  {secondaryBottomKey ? (
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={t('workbench.resizeBottomSplit')}
                      className="wb-bottom-split-handle"
                      style={{ order: 1 }}
                      onPointerDown={handleBottomSplitResize}
                    />
                  ) : null}
                </div>
              </section>
            </>
          ) : null}
        </div>

        {/* Zone 5: Resizable Right-Side Agent Chat Sidebar (Claude Code VS Code parity) */}
        {hasAgentSidebar && navState.agentSidebarOpen ? (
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
                  <span className="wb-agent-sidebar-badge">
                    {t('workbench.agentSidebarRegion')}
                  </span>
                  <span className="wb-agent-sidebar-session" title={sessionTitle}>
                    {sessionTitle || t('workbench.agentNewChat')}
                  </span>
                  {navState.backgroundAiState === 'streaming' ? (
                    <span
                      className="wb-ai-dot"
                      data-ai-state="streaming"
                      role="status"
                      aria-label={aiStatusLabel}
                      title={aiStatusLabel}
                    />
                  ) : null}
                </div>
                <div className="wb-agent-sidebar-actions">
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={t('workbench.expandAgentChat')}
                    title={t('workbench.expandAgentChat')}
                    onClick={onReturnToChat}
                  >
                    <Maximize2 className="size-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={t('workbench.closeAgentSidebar')}
                    title={t('workbench.closeAgentSidebar')}
                    onClick={() => workbenchNavigationStore.setAgentSidebarOpen(false)}
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
              <div className="wb-agent-sidebar-body">{agentSidebar}</div>
            </aside>
          </>
        ) : null}
      </div>

      {/* Zone 4: Unified Bottom Status Bar */}
      <footer className="wb-statusbar" aria-label={t('workbench.statusBarRegion')}>
        <div className="wb-statusbar-left">
          <LazyPluginSlotHost
            slotId="status-bar"
            projectId={projectId}
            className="wb-statusbar-slot"
          />
        </div>
        <div className="wb-statusbar-right">
          {bottomItems.length > 0 ? (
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
    </div>
  );
}
