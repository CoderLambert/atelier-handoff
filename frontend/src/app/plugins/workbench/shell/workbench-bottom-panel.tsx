/**
 * @file WorkbenchShell 底部面板（ide-bottom-panel）组件。
 * @implementation 支持主/副标签分屏、左右比例拖拽、最大化切换与 hidden={!navState.bottomPanelOpen} keepAlive 保活。
 * @updated 2026-12-26T07:02:00-08:00
 */
import {
  type ComponentType,
  type KeyboardEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useRef,
} from 'react';
import { Columns2, Maximize2, Minimize2, X } from 'lucide-react';
import type { PluginSlotRenderProps } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { RegisteredPluginSlotItem } from '@/app/plugins/host-sdk/slot-registry';
import { PluginErrorBoundary } from '@/app/plugins/slots/plugin-error-boundary';
import {
  buildSlotItemKey,
  workbenchNavigationStore,
  type WorkbenchNavigationSnapshot,
} from '../workbench-navigation-store';
import {
  encodeWorkbenchDomIdSegment,
  moveRovingIndex,
  startWindowPointerResize,
} from './shell-helpers';

export interface WorkbenchBottomPanelProps {
  readonly idPrefix: string;
  readonly projectId: string | null;
  readonly navState: WorkbenchNavigationSnapshot;
  readonly bottomItems: readonly RegisteredPluginSlotItem[];
  readonly activeBottomKey: string | null;
  readonly secondaryBottomKey: string | null;
  readonly activeResizeCleanupRef: MutableRefObject<(() => void) | null>;
  readonly onDisablePlugin: (pluginId: string) => void;
}

import { BottomTabStrip } from './workbench-bottom-tabs';
import { AppTooltip } from '@components/ui/tooltip';

export function WorkbenchBottomPanel({
  idPrefix,
  projectId,
  navState,
  bottomItems,
  activeBottomKey,
  secondaryBottomKey,
  activeResizeCleanupRef,
  onDisablePlugin,
}: WorkbenchBottomPanelProps) {
  const { t } = useUiTranslation('plugins');
  const encId = encodeWorkbenchDomIdSegment;
  const bottomTabRefs = useRef(new Map<string, HTMLButtonElement>());
  const secondaryBottomTabRefs = useRef(new Map<string, HTMLButtonElement>());
  const bottomContentRef = useRef<HTMLDivElement | null>(null);

  const bottomItemKeys = bottomItems.map((item) => buildSlotItemKey(item.pluginId, item.id));
  const secondaryBottomCandidates = bottomItems.filter(
    (item) => buildSlotItemKey(item.pluginId, item.id) !== activeBottomKey,
  );

  const handleBottomResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const startY = event.clientY;
      const startHeight = navState.bottomPanelHeightPx;
      startWindowPointerResize(activeResizeCleanupRef, event, (moveEvent) => {
        workbenchNavigationStore.setBottomPanelHeight(startHeight + (startY - moveEvent.clientY));
      });
    },
    [activeResizeCleanupRef, navState.bottomPanelHeightPx],
  );

  const handleBottomSplitResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const container = bottomContentRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      startWindowPointerResize(activeResizeCleanupRef, event, (moveEvent) => {
        workbenchNavigationStore.setBottomSplitRatio(
          ((moveEvent.clientX - rect.left) / rect.width) * 100,
        );
      });
    },
    [activeResizeCleanupRef],
  );

  const makeTabKeyDown = useCallback(
    (
      list: readonly RegisteredPluginSlotItem[],
      currentKey: string | null,
      refs: Map<string, HTMLButtonElement>,
      selectKey: (key: string) => void,
    ) =>
      (event: KeyboardEvent<HTMLDivElement>) => {
        const idx = list.findIndex((i) => buildSlotItemKey(i.pluginId, i.id) === currentKey);
        const nextIdx = moveRovingIndex(Math.max(idx, 0), list.length, event.key, 'horizontal');
        const nextItem = nextIdx !== null ? list[nextIdx] : undefined;
        if (!nextItem) return;
        event.preventDefault();
        const nextKey = buildSlotItemKey(nextItem.pluginId, nextItem.id);
        selectKey(nextKey);
        refs.get(nextKey)?.focus();
      },
    [],
  );

  if (bottomItems.length === 0) return null;

  return (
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
          <BottomTabStrip
            items={bottomItems}
            activeKey={activeBottomKey}
            secondaryKey={secondaryBottomKey}
            idPrefix={idPrefix}
            tabIdKind="bottom-tab"
            ariaLabel={t('workbench.bottomPanelRegion')}
            tabRefs={bottomTabRefs.current}
            onSelect={(key) => workbenchNavigationStore.setActiveBottomPanelKey(key)}
            onKeyDown={makeTabKeyDown(bottomItems, activeBottomKey, bottomTabRefs.current, (k) =>
              workbenchNavigationStore.setActiveBottomPanelKey(k),
            )}
          />
          {secondaryBottomKey ? (
            <div className="wb-bottom-secondary-bar">
              <span className="wb-bottom-header-sep" aria-hidden="true" />
              <BottomTabStrip
                items={secondaryBottomCandidates}
                activeKey={secondaryBottomKey}
                idPrefix={idPrefix}
                tabIdKind="bottom-secondary-tab"
                ariaLabel={t('workbench.secondaryBottomPanelRegion')}
                tabRefs={secondaryBottomTabRefs.current}
                onSelect={(key) => workbenchNavigationStore.setSecondaryBottomPanelKey(key)}
                onKeyDown={makeTabKeyDown(
                  secondaryBottomCandidates,
                  secondaryBottomKey,
                  secondaryBottomTabRefs.current,
                  (k) => workbenchNavigationStore.setSecondaryBottomPanelKey(k),
                )}
              />
            </div>
          ) : null}
          <div className="wb-bottom-actions">
            {bottomItems.length >= 2 ? (
              <AppTooltip
                content={
                  secondaryBottomKey
                    ? t('workbench.closeBottomSplit')
                    : t('workbench.splitBottomPanel')
                }
                side="top"
              >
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

                  onClick={() =>
                    secondaryBottomKey
                      ? workbenchNavigationStore.closeBottomSplit()
                      : workbenchNavigationStore.openBottomSplit(
                          null,
                          bottomItemKeys,
                          activeBottomKey,
                        )
                  }
                >
                  <Columns2 className="size-3.5" aria-hidden="true" />
                </Button>
              </AppTooltip>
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
                  onDisablePlugin={onDisablePlugin}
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
  );
}
