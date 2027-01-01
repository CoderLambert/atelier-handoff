/**
 * @file 渲染一个独立会话栏的标签和内容。
 * @implementation 每栏只挂载活动内容，使用可滚动标签组、菜单和键盘维持导航与拖放等价。
 * @updated 2027-01-01T16:44:51+08:00
 */
import { GripVertical, Plus, Undo2 } from 'lucide-react';
import { useId, type DragEvent } from 'react';
import { Button } from '@components/ui/button';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import type { Pane } from '../model/types';
import { PaneMenu } from './pane-menu';
import { gridDragType } from './tab-actions';
import type { GridDrag, SessionGridPanesProps } from './types';

interface PaneViewProps extends Pick<
  SessionGridPanesProps,
  'dispatch' | 'renderContent' | 'tabLabel'
> {
  pane: Pane;
  panes: readonly Pane[];
  focused: boolean;
  draftActive?: boolean;
  maximized: boolean;
  canMaximize: boolean;
  onToggleMaximize: () => void;
  onSelectSession?: (paneId: string) => void;
  onClose: (pane: Pane, sessionId: string) => void;
  onUndo?: () => void;
  onDragStart: (drag: GridDrag) => void;
  onDragEnd: () => void;
  onDrop: (pane: Pane, anchor?: string) => void;
}

export function PaneView({
  pane,
  panes,
  focused,
  draftActive,
  maximized,
  canMaximize,
  dispatch,
  renderContent,
  tabLabel,
  onToggleMaximize,
  onSelectSession,
  onClose,
  onUndo,
  onDragStart,
  onDragEnd,
  onDrop,
}: PaneViewProps) {
  const { t } = useUiTranslation('workbench');
  const id = useId();
  const multi = panes.length > 1;
  const showTabs = multi || pane.tabs.length > 1;
  const label = t('grid.pane', { count: panes.indexOf(pane) + 1 });
  const activeIndex = pane.active === null ? -1 : pane.tabs.indexOf(pane.active);
  const tabId = (index: number) => `${id}-tab-${index}`;
  const panelId = (index: number) => `${id}-panel-${index}`;
  const selectSession = onSelectSession && (() => onSelectSession(pane.id));

  function activate(sessionId: string) {
    if (!focused || pane.active !== sessionId)
      dispatch({ type: 'open', paneId: pane.id, sessionId });
  }

  function focusPane() {
    if (!focused && pane.active) dispatch({ type: 'focus', paneId: pane.id });
  }

  function beginDrag(event: DragEvent, drag: GridDrag) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(gridDragType, drag.kind);
    onDragStart(drag);
  }

  function allowDrop(event: DragEvent) {
    if (!event.dataTransfer.types.includes(gridDragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }

  function finishDrop(event: DragEvent, anchor?: string) {
    if (!event.dataTransfer.types.includes(gridDragType)) return;
    event.stopPropagation();
    event.preventDefault();
    onDrop(pane, anchor);
  }

  return (
    <section
      aria-label={label}
      aria-description={multi && focused ? t('grid.focused') : undefined}
      data-session-grid-pane={pane.id}
      data-focused={focused || undefined}
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      onDragOver={allowDrop}
      onDrop={(event) => finishDrop(event)}
    >
      {(showTabs || onUndo) && (
        <div
          className="flex h-8 min-w-0 shrink-0 items-center gap-1 border-b border-border px-1 data-[focused=true]:border-primary"
          data-focused={(multi && focused) || undefined}
        >
          {multi && !maximized && (
            <span
              aria-hidden="true"
              data-session-grid-pane-drag=""
              className="flex h-full shrink-0 cursor-grab items-center text-muted-foreground"
              draggable
              onDragStart={(event) => beginDrag(event, { kind: 'pane', paneId: pane.id })}
              onDragEnd={onDragEnd}
            >
              <GripVertical className="pointer-events-none size-3.5" />
            </span>
          )}
          {showTabs && (
            <div
              role="tablist"
              aria-label={t('grid.tabs')}
              className="flex h-full min-w-0 flex-1 items-center gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
            >
              {pane.tabs.map((sessionId, index) => {
                const label = tabLabel(sessionId);
                const selected = pane.active === sessionId;
                return (
                  <AppTooltip key={sessionId} content={label} side="bottom">
                    <Button
                      id={tabId(index)}
                      aria-controls={panelId(index)}
                      role="tab"
                      aria-selected={selected}
                      tabIndex={index === (activeIndex < 0 ? 0 : activeIndex) ? 0 : -1}
                      size="xs"
                      variant="ghost"
                      className="max-w-56 shrink-0 justify-start font-normal aria-selected:bg-selected"
                      draggable
                      onClick={() => activate(sessionId)}
                      onDragStart={(event) =>
                        beginDrag(event, { kind: 'tab', paneId: pane.id, sessionId })
                      }
                      onDragEnd={onDragEnd}
                      onDrop={(event) => finishDrop(event, sessionId)}
                      onKeyDown={(event) => {
                        if (event.key === 'Delete') {
                          event.preventDefault();
                          onClose(pane, sessionId);
                          const nextTab = pane.tabs[index + 1] ?? pane.tabs[index - 1];
                          if (nextTab) {
                            const nextIndex = index === pane.tabs.length - 1 ? index - 1 : index;
                            requestAnimationFrame(() =>
                              document.getElementById(tabId(nextIndex))?.focus(),
                            );
                          }
                          return;
                        }
                        const count = pane.tabs.length;
                        const targets: Record<string, number> = {
                          ArrowLeft: (index - 1 + count) % count,
                          ArrowRight: (index + 1) % count,
                          Home: 0,
                          End: count - 1,
                        };
                        const nextIndex = targets[event.key];
                        const next = nextIndex === undefined ? undefined : pane.tabs[nextIndex];
                        if (!next || nextIndex === undefined) return;
                        event.preventDefault();
                        document.getElementById(tabId(nextIndex))?.focus();
                        activate(next);
                      }}
                    >
                      <span className="truncate">{label}</span>
                    </Button>
                  </AppTooltip>
                );
              })}
            </div>
          )}
          {onUndo && (
            <AppTooltip content={t('grid.undoClose')} side="bottom">
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={t('grid.undoClose')}
                onClick={onUndo}
              >
                <Undo2 aria-hidden="true" />
              </Button>
            </AppTooltip>
          )}
          {showTabs && (
            <PaneMenu
              pane={pane}
              panes={panes}
              maximized={maximized}
              canMaximize={canMaximize}
              dispatch={dispatch}
              onSelectSession={selectSession}
              onToggleMaximize={onToggleMaximize}
              onClose={(sessionId) => onClose(pane, sessionId)}
            />
          )}
        </div>
      )}
      {showTabs &&
        pane.tabs.map((sessionId, index) =>
          sessionId !== pane.active ? (
            <div
              key={sessionId}
              hidden
              id={panelId(index)}
              role="tabpanel"
              aria-labelledby={tabId(index)}
            />
          ) : null,
        )}
      <div
        id={showTabs && activeIndex >= 0 ? panelId(activeIndex) : undefined}
        role={showTabs && activeIndex >= 0 ? 'tabpanel' : undefined}
        aria-labelledby={showTabs && activeIndex >= 0 ? tabId(activeIndex) : undefined}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        onFocusCapture={focusPane}
        onPointerDown={focusPane}
      >
        {multi && !(draftActive && focused) && !pane.active && selectSession ? (
          <div className="grid flex-1 place-content-center justify-items-center gap-2 p-2 text-center">
            <p className="text-sm text-muted-foreground">{t('grid.empty')}</p>
            <Button size="xs" variant="outline" onClick={selectSession}>
              <Plus data-icon="inline-start" aria-hidden="true" />
              {t('grid.select')}
            </Button>
          </div>
        ) : (
          renderContent(pane, focused)
        )}
      </div>
    </section>
  );
}
