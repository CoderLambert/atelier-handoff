/**
 * @file 提供会话内的人工终端面板（支持任意嵌套横向/纵向分屏与拖拽调宽）。
 * @implementation 显式创建或任意方向分屏多个 PTY，在工作台空态自动创建默认终端；通过递归 react-resizable-panels 分屏树渲染独立 TerminalViewport 并保持焦点与连接状态隔离。
 * @updated 2026-12-25T09:10:00-08:00
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
  type WheelEvent,
} from 'react';
import {
  Columns2,
  CopyCheck,
  Eraser,
  Maximize2,
  Minimize2,
  Plus,
  Rows2,
  TerminalSquare,
  X,
} from 'lucide-react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import type { TerminalRecord } from '@shared/terminal';
import { PanelLayoutButtons } from '@components/panel-layout-buttons';
import { Button } from '@components/ui/button';
import {
  isTerminalActionReady,
  usePanelActionHandlers,
} from '@/app/quick-actions/panel-action-runtime';
import { LazyPluginSlotHost } from '@/app/plugins/slots/lazy-plugin-slot-host';
import {
  formatShortcutBinding,
  getShortcutBinding,
  matchShortcut,
  shortcutInputFromKeyboardEvent,
} from '@shared/shortcuts';
import {
  getRuntimeShortcutPreferences,
  subscribeRuntimeShortcutPreferences,
} from '@features/shortcuts';
import { useUiTranslation } from '@/i18n';
import type { PanelInstance, PanelViewProps, SessionPanelTarget } from '@/panel-sdk';
import { useTerminalRunConsumer } from './hooks/use-terminal-run-consumer';
import { useTerminalWorkspace, type TerminalLaunchIntent } from './hooks/use-terminal-workspace';
import { getTerminalClient, type TerminalClientSession } from './terminal-client';
import { readTerminalCopyOnSelect, writeTerminalCopyOnSelect } from './terminal-clipboard';
import type { TerminalSplitNode } from './terminal-ui-state';
import { QuickCommandsMenu } from './quick-commands-menu';
import { TerminalProfileMenu } from './profile-menu';
import { SshHostsMenu } from './ssh-hosts-menu';
import { TerminalConnectionStatus, TerminalViewport } from './terminal-viewport';
import {
  terminalErrorMessage,
  terminalStateKeys,
  terminalUnavailableKeys,
} from './terminal-errors';
import '@xterm/xterm/css/xterm.css';
import './terminal.css';

export type { TerminalLaunchIntent } from './hooks/use-terminal-workspace';
export interface TerminalPanelProps extends PanelViewProps<
  PanelInstance<'atelier.terminal', SessionPanelTarget>
> {
  expectedWorkspaceId: string | null;
  canCreate: boolean;
  archived: boolean;
  launch?: TerminalLaunchIntent;
  autoCreateWhenEmpty?: boolean;
  showCollapseButton?: boolean;
}

const ATTACHABLE_STATES = new Set(['awaiting-attach', 'starting', 'running', 'exited']);

function isAttachableRecord(record: TerminalRecord | undefined): record is TerminalRecord {
  return Boolean(record && ATTACHABLE_STATES.has(record.state));
}

function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform);
}

export function applyTerminalFullscreenToggle(options: {
  readonly expanded: boolean;
  readonly fullscreen: boolean;
  readonly onRequestExpand: () => void;
  readonly setFullscreen: (updater: (prev: boolean) => boolean) => void;
  readonly focus?: () => void;
}): void {
  if (options.expanded && !options.fullscreen) {
    options.onRequestExpand();
  }
  options.setFullscreen((prev) => !prev);
  options.focus?.();
}

export default function TerminalPanel(props: TerminalPanelProps) {
  const { t } = useUiTranslation('terminal');
  const { instance, expectedWorkspaceId, canCreate, archived, launch, autoCreateWhenEmpty } = props;
  const scope = {
    sessionId: instance.target.sessionId,
    projectId: instance.target.projectId,
    expectedWorkspaceId,
    canCreate,
    visible: props.visible,
    autoCreateWhenEmpty,
  };
  const workspace = useTerminalWorkspace(scope, launch);
  const { selected, activeGroup, capabilities, list } = workspace;
  const activeRecords = activeGroup?.records ?? (selected ? [selected] : []);
  const activeRecordById = useMemo(
    () => new Map(activeRecords.map((item) => [item.terminalId, item])),
    [activeRecords],
  );
  const activeClientMap = useMemo(() => {
    const map = new Map<string, TerminalClientSession>();
    for (const record of activeRecords) {
      if (isAttachableRecord(record)) {
        map.set(record.terminalId, getTerminalClient(record, workspace.cache));
      }
    }
    return map;
  }, [activeRecords, workspace.cache]);
  const client = selected ? activeClientMap.get(selected.terminalId) : undefined;
  const [fullscreen, setFullscreen] = useState(false);
  const [copyOnSelect, setCopyOnSelect] = useState(() => readTerminalCopyOnSelect());
  const prevVisibleRef = useRef(props.visible);
  const panelRef = useRef<HTMLElement | null>(null);
  const shortcutPrefs = useSyncExternalStore(
    subscribeRuntimeShortcutPreferences,
    getRuntimeShortcutPreferences,
    getRuntimeShortcutPreferences,
  );
  const platform = isMacPlatform() ? 'mac' : 'other';
  const fullscreenBinding = shortcutPrefs.enabled
    ? getShortcutBinding(shortcutPrefs, 'terminal.fullscreen')
    : null;
  const fullscreenShortcutLabel = fullscreenBinding
    ? formatShortcutBinding(fullscreenBinding, platform)
    : null;
  const limit = workspace.records.length >= (capabilities.data?.limits.perSession ?? 4);
  const busy = workspace.create.isPending || workspace.close.isPending;
  const unavailable =
    capabilities.data && !capabilities.data.supported && capabilities.data.reason !== 'available'
      ? t(terminalUnavailableKeys[capabilities.data.reason])
      : undefined;
  const error = workspace.create.error ?? workspace.close.error ?? list.error ?? capabilities.error;
  const canCreateNow =
    !busy && !limit && canCreate && Boolean(capabilities.data?.supported) && Boolean(list.data);
  const canSplitNow = canCreateNow && Boolean(selected);

  const { run: runTerminalAction } = usePanelActionHandlers('atelier.terminal', {
    projectId: instance.target.projectId,
    ready: isTerminalActionReady({
      busy,
      capabilitiesPending: capabilities.isPending,
      supported: capabilities.data?.supported === true,
      listPending: list.isPending,
    }),
    handlers: {
      new: () => {
        if (canCreateNow) workspace.newTerminal();
      },
      clear: () => {
        if (!client) return;
        client.clear();
        client.focus();
      },
    },
  });

  useTerminalRunConsumer({
    sessionId: instance.target.sessionId,
    projectId: instance.target.projectId,
    runtimeId: capabilities.data?.runtimeId,
    ready: Boolean(props.visible && capabilities.data?.supported && list.data),
    canCreate: Boolean(canCreate && capabilities.data?.supported),
    records: workspace.records,
    cache: workspace.cache,
    choose: workspace.choose,
    createCustomTerminal: workspace.createCustomTerminal,
  });

  const toggleCopyOnSelect = () => {
    setCopyOnSelect((prev) => {
      const next = !prev;
      writeTerminalCopyOnSelect(next);
      return next;
    });
  };

  useEffect(() => {
    if (!props.visible && fullscreen) {
      setFullscreen(false);
    }
  }, [props.visible, fullscreen]);

  const toggleFullscreen = useCallback(() => {
    applyTerminalFullscreenToggle({
      expanded: props.expanded,
      fullscreen,
      onRequestExpand: props.onRequestExpand,
      setFullscreen,
      focus: () => {
        requestAnimationFrame(() => {
          client?.focus();
        });
      },
    });
  }, [props.expanded, props.onRequestExpand, fullscreen, client]);

  // Symmetric capture-phase toggle using the user's configured terminal.fullscreen shortcut
  // (default Mod+Shift+`). Esc stays 100% owned by Vim/Herdr/TUIs with zero timers or lag.
  useEffect(() => {
    if (!props.visible || !fullscreenBinding) return;
    const onCaptureKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.repeat) return;
      if (!matchShortcut(shortcutInputFromKeyboardEvent(event), fullscreenBinding, platform)) {
        return;
      }
      const panelEl = panelRef.current;
      const targetNode = event.target instanceof Node ? event.target : null;
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      const inPanel = Boolean(
        panelEl &&
        ((targetNode && panelEl.contains(targetNode)) || (activeEl && panelEl.contains(activeEl))),
      );
      if (!fullscreen && !inPanel) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      toggleFullscreen();
    };
    window.addEventListener('keydown', onCaptureKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onCaptureKeyDown, true);
    };
  }, [props.visible, fullscreen, fullscreenBinding, platform, toggleFullscreen]);

  // Unify focus behavior across Agent chat mode and Workbench mode when terminal becomes visible.
  useEffect(() => {
    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = props.visible;
    if (!wasVisible && props.visible && client) {
      const raf = requestAnimationFrame(() => {
        client.focus();
      });
      return () => cancelAnimationFrame(raf);
    }
    return undefined;
  }, [props.visible, client]);

  const closeTerminal = async (record: TerminalRecord) => {
    try {
      await workspace.end(record);
    } catch {
      /* The close mutation keeps the failure visible. */
    }
  };

  const recordIndexById = useMemo(
    () => new Map(workspace.records.map((item, idx) => [item.terminalId, idx])),
    [workspace.records],
  );

  const handleTabsWheel = (event: WheelEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    if (el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      el.scrollLeft += event.deltaY;
    }
  };

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    const mac = isMacPlatform();
    const key = event.key.toLowerCase();

    // Split terminal:
    // - macOS: Cmd+D (right), Cmd+Shift+D (down)
    // - Win/Linux: Ctrl+Shift+D (right), Ctrl+Alt+D (down) — never intercept bare Ctrl+D (shell EOF).
    if (key === 'd') {
      if (mac && event.metaKey && !event.ctrlKey && !event.altKey) {
        if (canSplitNow) {
          event.preventDefault();
          workspace.splitTerminal(event.shiftKey ? 'vertical' : 'horizontal');
        }
        return;
      }
      if (!mac && event.ctrlKey && event.shiftKey && !event.metaKey && !event.altKey) {
        if (canSplitNow) {
          event.preventDefault();
          workspace.splitTerminal('horizontal');
        }
        return;
      }
      if (!mac && event.ctrlKey && event.altKey && !event.metaKey && !event.shiftKey) {
        if (canSplitNow) {
          event.preventDefault();
          workspace.splitTerminal('vertical');
        }
        return;
      }
    }

    // Alt+Shift+Arrow cycles focus between split panes without colliding with shell Alt+Arrow word navigation.
    if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey) {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        if (activeRecords.length > 1) {
          event.preventDefault();
          workspace.focusAdjacentPane('prev');
        }
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        if (activeRecords.length > 1) {
          event.preventDefault();
          workspace.focusAdjacentPane('next');
        }
      }
    }
  };

  const renderTerminalTab = (terminal: TerminalRecord) => {
    const index = recordIndexById.get(terminal.terminalId) ?? 0;
    const isSelected = selected?.terminalId === terminal.terminalId;
    return (
      <span
        key={terminal.terminalId}
        className="terminal-tab"
        data-selected={isSelected || undefined}
      >
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={isSelected}
          title={`${t('tab', { number: index + 1 })} · ${t(terminalStateKeys[terminal.state])}`}
          onClick={() => workspace.choose(terminal)}
        >
          <TerminalSquare data-icon="inline-start" aria-hidden="true" />
          {terminal.title || terminal.shellName || t('tab', { number: index + 1 })}
          {terminal.state !== 'running' && (
            <span className="terminal-tab-state">{t(terminalStateKeys[terminal.state])}</span>
          )}
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={t('closeTab', { number: index + 1 })}
          title={t('closeTab', { number: index + 1 })}
          disabled={busy}
          onClick={() => void closeTerminal(terminal)}
        >
          <X aria-hidden="true" />
        </Button>
      </span>
    );
  };

  const renderPaneBody = (record: TerminalRecord, isMultiPane: boolean) => {
    const paneClient = activeClientMap.get(record.terminalId);
    const isActivePane = selected?.terminalId === record.terminalId;
    return (
      <div
        className="terminal-split-pane"
        data-active={isActivePane || undefined}
        data-split-pane={isMultiPane ? 'true' : undefined}
        data-terminal-pane-id={record.terminalId}
      >
        {isMultiPane && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="terminal-split-pane-close"
            aria-label={t('closePane')}
            title={t('closePane')}
            disabled={busy}
            onClick={() => void closeTerminal(record)}
          >
            <X className="size-3" aria-hidden="true" />
          </Button>
        )}
        {record.state === 'exited' && (
          <p className="terminal-notice" role="status">
            {record.exitSignal !== null
              ? t('signal', { signal: record.exitSignal })
              : t('exit', { code: record.exitCode ?? 0 })}
          </p>
        )}
        {paneClient && props.visible ? (
          <TerminalViewport
            key={`${record.runtimeId}:${record.terminalId}`}
            client={paneClient}
            focusRequest={isActivePane ? workspace.focusRequest : 0}
            onActivate={() => {
              if (!isActivePane) workspace.choose(record, { focus: false });
            }}
          />
        ) : paneClient ? null : (
          <p className="terminal-feedback" role="status">
            {t(terminalStateKeys[record.state])}
          </p>
        )}
      </div>
    );
  };

  const renderSplitNode = (node: TerminalSplitNode, isMultiPane: boolean): ReactNode => {
    if (node.type === 'leaf') {
      const record = activeRecordById.get(node.terminalId);
      return record ? renderPaneBody(record, isMultiPane) : null;
    }
    const minChildSize = Math.min(15, Math.floor(100 / Math.max(1, node.children.length)));
    return (
      <Group
        key={`${node.id}:${node.orientation}`}
        orientation={node.orientation}
        className="terminal-split-group"
      >
        {node.children.map((child, idx) => {
          const childKey = child.type === 'leaf' ? child.terminalId : child.id;
          return (
            <Fragment key={childKey}>
              {idx > 0 && (
                <Separator
                  className="terminal-split-handle"
                  aria-label={t('resizePane')}
                  data-orientation={node.orientation}
                />
              )}
              <Panel
                id={childKey}
                minSize={`${minChildSize}%`}
                className="terminal-split-panel-slot"
              >
                {renderSplitNode(child, true)}
              </Panel>
            </Fragment>
          );
        })}
      </Group>
    );
  };

  return (
    <section
      ref={panelRef}
      className="terminal-panel"
      data-expanded={props.expanded || undefined}
      data-terminal-fullscreen={fullscreen ? 'true' : undefined}
      data-shortcuts-block={fullscreen ? 'true' : undefined}
      role={props.expanded || fullscreen ? 'dialog' : 'region'}
      aria-modal={props.expanded || fullscreen || undefined}
      aria-label={t('title')}
      onKeyDown={handlePanelKeyDown}
    >
      {fullscreen && (
        <div className="terminal-fullscreen-bar-wrap">
          <div className="terminal-fullscreen-bar">
            <span className="truncate font-mono text-xs font-medium text-foreground">
              {selected?.title || selected?.shellName || t('title')}
            </span>
            {fullscreenShortcutLabel && (
              <kbd className="terminal-kbd hidden sm:inline-flex">{fullscreenShortcutLabel}</kbd>
            )}
            <Button
              type="button"
              size="xs"
              variant="secondary"
              aria-label={
                fullscreenShortcutLabel
                  ? t('fullscreenExit', { shortcut: fullscreenShortcutLabel })
                  : t('fullscreenExitNoShortcut')
              }
              title={
                fullscreenShortcutLabel
                  ? t('fullscreenExit', { shortcut: fullscreenShortcutLabel })
                  : t('fullscreenExitNoShortcut')
              }
              onClick={toggleFullscreen}
            >
              <Minimize2 className="size-3" aria-hidden="true" />
              <span>{t('fullscreenExitShort')}</span>
            </Button>
          </div>
        </div>
      )}
      <header className="terminal-heading">
        <div className="terminal-heading-content">
          {workspace.records.length > 0 ? (
            <div
              className="terminal-tabs"
              role="group"
              aria-label={t('tabs')}
              onWheel={handleTabsWheel}
            >
              {workspace.groups.map((group) => {
                if (group.records.length <= 1) {
                  const only = group.records[0];
                  return only ? renderTerminalTab(only) : null;
                }
                const isActiveGroup = activeGroup?.id === group.id;
                return (
                  <div
                    key={group.id}
                    className="terminal-tab-group"
                    role="group"
                    aria-label={t('splitGroup')}
                    data-active-group={isActiveGroup || undefined}
                  >
                    {group.records.map((terminal, idx) => (
                      <Fragment key={terminal.terminalId}>
                        {idx > 0 && <span className="terminal-tab-group-sep" aria-hidden="true" />}
                        {renderTerminalTab(terminal)}
                      </Fragment>
                    ))}
                  </div>
                );
              })}
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('new')}
                title={t('new')}
                disabled={
                  busy || limit || !canCreate || !capabilities.data?.supported || !list.data
                }
                onClick={() => runTerminalAction('new')}
              >
                <Plus aria-hidden="true" />
              </Button>
              <TerminalProfileMenu
                profiles={workspace.profiles}
                defaultProfileId={workspace.defaultProfileId}
                disabled={
                  busy || limit || !canCreate || !capabilities.data?.supported || !list.data
                }
                onCreateWithProfile={(profileId) => workspace.newTerminal(profileId)}
                onSetDefaultProfile={workspace.setDefaultProfileId}
              />
            </div>
          ) : (
            <h2>
              <TerminalSquare aria-hidden="true" />
              {t('title')}
            </h2>
          )}
        </div>
        <div className="terminal-actions">
          {selected && (
            <>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('splitRight')}
                title={t('splitRight')}
                disabled={!canSplitNow}
                onClick={() => workspace.splitTerminal('horizontal')}
              >
                <Columns2 className="size-3.5" aria-hidden="true" />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('splitDown')}
                title={t('splitDown')}
                disabled={!canSplitNow}
                onClick={() => workspace.splitTerminal('vertical')}
              >
                <Rows2 className="size-3.5" aria-hidden="true" />
              </Button>
            </>
          )}
          {client && (
            <>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('clear')}
                title={t('clear')}
                onClick={() => runTerminalAction('clear')}
              >
                <Eraser aria-hidden="true" />
              </Button>
              <TerminalConnectionStatus
                key={`${selected?.runtimeId}:${selected?.terminalId}`}
                client={client}
              />
            </>
          )}
          <Button
            type="button"
            size="icon-sm"
            variant={copyOnSelect ? 'secondary' : 'ghost'}
            aria-pressed={copyOnSelect}
            aria-label={copyOnSelect ? t('copyOnSelectOn') : t('copyOnSelectOff')}
            title={copyOnSelect ? t('copyOnSelectOn') : t('copyOnSelectOff')}
            onClick={toggleCopyOnSelect}
          >
            <CopyCheck className="size-3.5" aria-hidden="true" />
          </Button>
          <QuickCommandsMenu
            sessionId={instance.target.sessionId}
            projectId={instance.target.projectId}
            client={client}
            shellName={selected?.shellName}
            canCreateNewTab={canCreateNow}
          />
          <SshHostsMenu
            sessionId={instance.target.sessionId}
            projectId={instance.target.projectId}
            disabled={!canCreateNow}
          />
          <LazyPluginSlotHost slotId="terminal-toolbar" projectId={instance.target.projectId} />
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={
              fullscreen
                ? fullscreenShortcutLabel
                  ? t('fullscreenExit', { shortcut: fullscreenShortcutLabel })
                  : t('fullscreenExitNoShortcut')
                : fullscreenShortcutLabel
                  ? t('fullscreenEnter', { shortcut: fullscreenShortcutLabel })
                  : t('fullscreenEnterNoShortcut')
            }
            title={
              fullscreen
                ? fullscreenShortcutLabel
                  ? t('fullscreenExit', { shortcut: fullscreenShortcutLabel })
                  : t('fullscreenExitNoShortcut')
                : fullscreenShortcutLabel
                  ? t('fullscreenEnter', { shortcut: fullscreenShortcutLabel })
                  : t('fullscreenEnterNoShortcut')
            }
            onClick={toggleFullscreen}
          >
            {fullscreen ? (
              <Minimize2 className="size-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="size-3.5" aria-hidden="true" />
            )}
          </Button>
          {props.showCollapseButton !== false && (
            <PanelLayoutButtons
              layout={{ ...props, expandable: false }}
              expandLabel={t('expand')}
              dockLabel={t('dock')}
              collapseLabel={t('hide')}
            />
          )}
        </div>
      </header>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {workspace.runtimeChanged && (
            <p className="terminal-notice" role="status">
              {t('runtimeChanged')}
            </p>
          )}
          {error && (
            <div className="terminal-feedback" role="alert">
              <p>{terminalErrorMessage(error)}</p>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  if (workspace.retryCreate) workspace.retryCreate();
                  else {
                    void capabilities.refetch();
                    if (capabilities.data?.supported) void list.refetch();
                  }
                }}
              >
                {t('retry')}
              </Button>
            </div>
          )}
          {unavailable ? (
            <p className="terminal-feedback" role="status">
              {unavailable}
            </p>
          ) : capabilities.isPending || (capabilities.data?.supported && list.isPending) ? (
            <p className="terminal-feedback" role="status">
              {t('loading')}
            </p>
          ) : activeGroup && activeRecords.length > 1 ? (
            renderSplitNode(activeGroup.root, true)
          ) : selected ? (
            renderPaneBody(selected, false)
          ) : (
            !error && (
              <div className="terminal-empty">
                <p>{t('empty')}</p>
                <Button
                  onClick={() => runTerminalAction('new')}
                  disabled={busy || !canCreate || !capabilities.data?.supported || !list.data}
                >
                  <Plus data-icon="inline-start" aria-hidden="true" />
                  {t(workspace.create.isPending ? 'creating' : 'new')}
                </Button>
              </div>
            )
          )}
          {limit && (
            <p className="terminal-notice">
              {t('limit', { count: capabilities.data?.limits.perSession ?? 4 })}
            </p>
          )}
          {!canCreate && !unavailable && (
            <p className="terminal-notice">
              {t(archived ? 'unavailable.archived' : 'unavailable.workspace')}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
export * from './terminal-client';
