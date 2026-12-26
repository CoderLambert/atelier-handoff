/**
 * @file WorkbenchShell 主编辑区（ide-main）多标签与表面/槽位内容区组件。
 * @implementation 管理横向无滚动条标签栏、左右溢出渐隐与滚动按钮、已打开标签下拉菜单以及 Surface/Slot 面板渲染。
 * @updated 2026-12-26T07:05:00-08:00
 */
import {
  type ComponentType,
  type KeyboardEvent,
  type WheelEvent as ReactWheelEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { PluginSurfaceRenderProps } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { RegisteredPluginSlotItem } from '@/app/plugins/host-sdk/slot-registry';
import { PluginErrorBoundary } from '@/app/plugins/slots/plugin-error-boundary';
import {
  disambiguateSurfaceTabs,
  pluginSurfaceRegistry,
  type PluginSurfaceSnapshot,
  type PluginSurfaceTab,
} from '@/app/plugins/surfaces/surface-store';
import { buildSlotItemKey, workbenchNavigationStore } from '../workbench-navigation-store';
import {
  bindButtonMapRef,
  encodeWorkbenchDomIdSegment,
  moveRovingIndex,
  renderWorkbenchSlotItems,
  resolveSlotLabel,
} from './shell-helpers';
import { WorkbenchMainTabsDropdown } from './workbench-main-tabs-dropdown';

export interface WorkbenchMainAreaProps {
  readonly idPrefix: string;
  readonly visible: boolean;
  readonly projectId: string | null;
  readonly mainSurfaceSnapshot: PluginSurfaceSnapshot;
  readonly mainSlotItems: readonly RegisteredPluginSlotItem[];
  readonly activeMainSlotKey: string | null;
  readonly onDisablePlugin: (pluginId: string) => void;
}

export function WorkbenchMainArea({
  idPrefix,
  visible,
  projectId,
  mainSurfaceSnapshot,
  mainSlotItems,
  activeMainSlotKey,
  onDisablePlugin,
}: WorkbenchMainAreaProps) {
  const { t } = useUiTranslation('plugins');
  const encId = encodeWorkbenchDomIdSegment;
  const tabStripRef = useRef<HTMLDivElement | null>(null);
  const mainTabRefs = useRef(new Map<string, HTMLButtonElement>());
  const [tabOverflow, setTabOverflow] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const disambiguatedMainTabs = disambiguateSurfaceTabs(mainSurfaceSnapshot.tabs);
  const hasSurfaceTabs = disambiguatedMainTabs.length > 0;
  const mainTabCount = hasSurfaceTabs ? disambiguatedMainTabs.length : mainSlotItems.length;
  const showMainTabBar = mainTabCount > 1;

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
    tabStripRef.current?.scrollBy({ left: deltaPx, behavior: 'smooth' });
  }, []);

  const handleMainTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (hasSurfaceTabs) {
        const tabs = mainSurfaceSnapshot.tabs;
        const idx = tabs.findIndex((tab) => tab.key === mainSurfaceSnapshot.activeTabKey);
        const nextIdx = moveRovingIndex(Math.max(idx, 0), tabs.length, event.key, 'horizontal');
        const nextTab = nextIdx !== null ? tabs[nextIdx] : undefined;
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
      const nextItem = nextIdx !== null ? mainSlotItems[nextIdx] : undefined;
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
          onDisablePlugin={onDisablePlugin}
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

  return (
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
                          ref={bindButtonMapRef(mainTabRefs.current, tab.key)}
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
                    return (
                      <div
                        key={key}
                        className="wb-main-tab-item"
                        data-active={isActive ? 'true' : 'false'}
                      >
                        <button
                          ref={bindButtonMapRef(mainTabRefs.current, key)}
                          type="button"
                          role="tab"
                          id={`${idPrefix}-main-tab-${encId(key)}`}
                          aria-controls={`${idPrefix}-main-panel-${encId(key)}`}
                          aria-selected={isActive}
                          tabIndex={isActive ? 0 : -1}
                          className="wb-main-tab"
                          onClick={() => workbenchNavigationStore.setActiveMainSlotKey(key)}
                        >
                          <span>{resolveSlotLabel(item)}</span>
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
            <WorkbenchMainTabsDropdown
              tabs={disambiguatedMainTabs}
              activeTabKey={mainSurfaceSnapshot.activeTabKey}
            />
          ) : null}
        </div>
      ) : null}
      <div className="wb-main-content">
        {hasSurfaceTabs ? mainSurfaceSnapshot.tabs.map(renderSurfacePane) : null}
        {mainSlotItems.length > 0
          ? renderWorkbenchSlotItems({
              items: mainSlotItems,
              slotId: 'ide-main',
              activeKey: hasSurfaceTabs ? null : activeMainSlotKey,
              panelPrefix: `${idPrefix}-main`,
              projectId,
              onDisablePlugin,
            })
          : null}
        {!hasSurfaceTabs && mainSlotItems.length === 0 ? (
          <div className="wb-empty-state" role="status">
            <p className="wb-empty-text">{t('workbench.emptyMain')}</p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
