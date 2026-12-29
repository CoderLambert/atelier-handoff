/**
 * @file 提供会话内的人工终端面板（支持任意嵌套横向/纵向分屏与拖拽调宽）。
 * @implementation 编排工作区状态、全屏/分屏快捷键与插件运行总线，将顶栏、全屏条与分屏视图委托给 view/ 子组件，并显式命名导出客户端门面。
 * @updated 2026-12-27T03:25:00-06:00
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { TerminalRecord } from '@shared/terminal';
import {
  isTerminalActionReady,
  usePanelActionHandlers,
} from '@/app/quick-actions/panel-action-runtime';
import {
  formatShortcutBinding,
  getShortcutBinding,
  matchShortcut,
  shortcutInputFromKeyboardEvent,
} from '@shared/shortcuts';
import {
  getRuntimeShortcutPreferences,
  isShortcutRecordingActive,
  subscribeRuntimeShortcutPreferences,
} from '@features/shortcuts';
import { useUiTranslation } from '@/i18n';
import type { PanelInstance, PanelViewProps, SessionPanelTarget } from '@/panel-sdk';
import { useTerminalRunConsumer } from './hooks/use-terminal-run-consumer';
import { useTerminalWorkspace, type TerminalLaunchIntent } from './hooks/use-terminal-workspace';
import {
  activateTerminalRuntime,
  disposeTerminalClients,
  forgetTerminalClient,
  getTerminalClient,
  reconcileTerminalClients,
  TerminalClientSession,
  type TerminalClientCallbacks,
  type TerminalClientSnapshot,
  type TerminalConnectionPhase,
} from './terminal-client';
import { readTerminalCopyOnSelect, writeTerminalCopyOnSelect } from './terminal-clipboard';
import { terminalUnavailableKeys } from './terminal-errors';
import { TerminalFullscreenBar } from './view/terminal-fullscreen-bar';
import { TerminalHeader } from './view/terminal-header';
import {
  applyTerminalFullscreenToggle,
  handleTerminalPanelKeyDown,
  isMacPlatform,
} from './view/terminal-panel-shortcuts';
import { TerminalSplitView } from './view/terminal-split-view';
import '@xterm/xterm/css/xterm.css';
import './terminal.css';

export type { TerminalLaunchIntent } from './hooks/use-terminal-workspace';
export {
  activateTerminalRuntime,
  applyTerminalFullscreenToggle,
  disposeTerminalClients,
  forgetTerminalClient,
  getTerminalClient,
  reconcileTerminalClients,
  TerminalClientSession,
};
export type { TerminalClientCallbacks, TerminalClientSnapshot, TerminalConnectionPhase };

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
  const activeRecords = useMemo(
    () => activeGroup?.records ?? (selected ? [selected] : []),
    [activeGroup?.records, selected],
  );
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
  const perSessionLimit = capabilities.data?.limits.perSession ?? 4;
  const limit = workspace.records.length >= perSessionLimit;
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
    if (!props.visible && fullscreen) setFullscreen(false);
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

  useEffect(() => {
    if (!props.visible || !fullscreenBinding) return;
    const onCaptureKeyDown = (event: globalThis.KeyboardEvent) => {
      if (isShortcutRecordingActive()) return;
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
      onKeyDown={(event) =>
        handleTerminalPanelKeyDown(event, {
          canSplitNow,
          activeRecordCount: activeRecords.length,
          splitTerminal: workspace.splitTerminal,
          focusAdjacentPane: workspace.focusAdjacentPane,
        })
      }
    >
      {fullscreen && (
        <TerminalFullscreenBar
          title={selected?.title || selected?.shellName || t('title')}
          shortcutLabel={fullscreenShortcutLabel}
          onExit={toggleFullscreen}
        />
      )}
      <TerminalHeader
        panelLayout={props}
        showCollapseButton={props.showCollapseButton}
        sessionId={instance.target.sessionId}
        projectId={instance.target.projectId}
        records={workspace.records}
        recordIndexById={recordIndexById}
        groups={workspace.groups}
        activeGroup={activeGroup}
        selected={selected}
        client={client}
        profiles={workspace.profiles}
        defaultProfileId={workspace.defaultProfileId}
        busy={busy}
        canCreateNow={canCreateNow}
        canSplitNow={canSplitNow}
        copyOnSelect={copyOnSelect}
        fullscreen={fullscreen}
        fullscreenShortcutLabel={fullscreenShortcutLabel}
        onChoose={workspace.choose}
        onCloseTerminal={(record) => void closeTerminal(record)}
        onNewTerminal={workspace.newTerminal}
        onSetDefaultProfile={workspace.setDefaultProfileId}
        onRunAction={runTerminalAction}
        onSplitTerminal={workspace.splitTerminal}
        onToggleCopyOnSelect={toggleCopyOnSelect}
        onToggleFullscreen={toggleFullscreen}
      />
      <TerminalSplitView
        visible={props.visible}
        archived={archived}
        canCreate={canCreate}
        busy={busy}
        creating={workspace.create.isPending}
        limit={limit}
        perSessionLimit={perSessionLimit}
        runtimeChanged={workspace.runtimeChanged}
        unavailable={unavailable}
        loading={capabilities.isPending || Boolean(capabilities.data?.supported && list.isPending)}
        error={error}
        hasRetryCreate={Boolean(workspace.retryCreate)}
        canCreateEmpty={
          !busy && canCreate && Boolean(capabilities.data?.supported) && Boolean(list.data)
        }
        activeGroup={activeGroup}
        activeRecords={activeRecords}
        activeRecordById={activeRecordById}
        activeClientMap={activeClientMap}
        selected={selected}
        focusRequest={workspace.focusRequest}
        onRetry={() => {
          if (workspace.retryCreate) workspace.retryCreate();
          else {
            void capabilities.refetch();
            if (capabilities.data?.supported) void list.refetch();
          }
        }}
        onCreateNew={() => runTerminalAction('new')}
        onActivateRecord={(record) => workspace.choose(record, { focus: false })}
        onCloseRecord={(record) => void closeTerminal(record)}
      />
    </section>
  );
}
