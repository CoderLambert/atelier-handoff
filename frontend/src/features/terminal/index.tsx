/**
 * @file 提供会话内的人工终端面板。
 * @implementation 显式创建多个 PTY 或在工作台空态自动创建默认终端，通过标签结束指定终端；共享布局按钮仅改变可见性和停靠方式。
 * @updated 2026-12-22T18:05:00-08:00
 */
import { useMemo } from 'react';
import { Eraser, Plus, TerminalSquare, X } from 'lucide-react';
import type { TerminalRecord } from '@shared/terminal';
import { PanelLayoutButtons } from '@components/panel-layout-buttons';
import { Button } from '@components/ui/button';
import {
  isTerminalActionReady,
  usePanelActionHandlers,
} from '@/app/quick-actions/panel-action-runtime';
import { LazyPluginSlotHost } from '@/app/plugins/slots/lazy-plugin-slot-host';
import { useUiTranslation } from '@/i18n';
import type { PanelInstance, PanelViewProps, SessionPanelTarget } from '@/panel-sdk';
import { useTerminalRunConsumer } from './hooks/use-terminal-run-consumer';
import { useTerminalWorkspace, type TerminalLaunchIntent } from './hooks/use-terminal-workspace';
import { getTerminalClient } from './terminal-client';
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
  const { selected, capabilities, list } = workspace;
  const attachable =
    selected && ['awaiting-attach', 'starting', 'running', 'exited'].includes(selected.state);
  const client = useMemo(
    () => (selected && attachable ? getTerminalClient(selected, workspace.cache) : undefined),
    [selected?.runtimeId, selected?.terminalId, attachable, workspace.cache],
  );
  const limit = workspace.records.length >= (capabilities.data?.limits.perSession ?? 4);
  const busy = workspace.create.isPending || workspace.close.isPending;
  const unavailable =
    capabilities.data && !capabilities.data.supported && capabilities.data.reason !== 'available'
      ? t(terminalUnavailableKeys[capabilities.data.reason])
      : undefined;
  const error = workspace.create.error ?? workspace.close.error ?? list.error ?? capabilities.error;
  const canCreateNow =
    !busy && !limit && canCreate && Boolean(capabilities.data?.supported) && Boolean(list.data);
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

  const closeTerminal = async (record: TerminalRecord) => {
    try {
      await workspace.end(record);
    } catch {
      /* The close mutation keeps the failure visible. */
    }
  };
  return (
    <section
      className="terminal-panel"
      data-expanded={props.expanded || undefined}
      role={props.expanded ? 'dialog' : 'region'}
      aria-modal={props.expanded || undefined}
      aria-label={t('title')}
    >
      <header className="terminal-heading">
        <div className="terminal-heading-content">
          {workspace.records.length > 0 ? (
            <div className="terminal-tabs" role="group" aria-label={t('tabs')}>
              {workspace.records.map((terminal, index) => (
                <span
                  key={terminal.terminalId}
                  className="terminal-tab"
                  data-selected={selected?.terminalId === terminal.terminalId || undefined}
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-pressed={selected?.terminalId === terminal.terminalId}
                    title={`${t('tab', { number: index + 1 })} · ${t(terminalStateKeys[terminal.state])}`}
                    onClick={() => workspace.choose(terminal)}
                  >
                    <TerminalSquare data-icon="inline-start" aria-hidden="true" />
                    {terminal.title || terminal.shellName || t('tab', { number: index + 1 })}
                    {terminal.state !== 'running' && (
                      <span className="terminal-tab-state">
                        {t(terminalStateKeys[terminal.state])}
                      </span>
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
              ))}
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
            </div>
          ) : (
            <h2>
              <TerminalSquare aria-hidden="true" />
              {t('title')}
            </h2>
          )}
        </div>
        <div className="terminal-actions">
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
          <LazyPluginSlotHost slotId="terminal-toolbar" projectId={instance.target.projectId} />
          <PanelLayoutButtons
            layout={props}
            expandLabel={t('expand')}
            dockLabel={t('dock')}
            collapseLabel={t('hide')}
          />
        </div>
      </header>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <LazyPluginSlotHost slotId="terminal-sidebar" projectId={instance.target.projectId} />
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
          ) : selected ? (
            <>
              {selected.state === 'exited' && (
                <p className="terminal-notice" role="status">
                  {selected.exitSignal !== null
                    ? t('signal', { signal: selected.exitSignal })
                    : t('exit', { code: selected.exitCode ?? 0 })}
                </p>
              )}
              {client && props.visible ? (
                <TerminalViewport
                  key={`${selected.runtimeId}:${selected.terminalId}`}
                  client={client}
                  focusRequest={workspace.focusRequest}
                />
              ) : client ? null : (
                <p className="terminal-feedback" role="status">
                  {t(terminalStateKeys[selected.state])}
                </p>
              )}
            </>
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
