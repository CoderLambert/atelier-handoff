/**
 * @file 终端面板内容区（递归横纵分屏树、单窗格视口与空态/加载/报错/配额提示）。
 * @implementation 通过 react-resizable-panels 渲染嵌套分屏树并为每个存活 PTY 挂载独立 TerminalViewport。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { Fragment, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import type { TerminalRecord } from '@shared/terminal';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { ResolvedTerminalGroup } from '../hooks/use-terminal-workspace';
import type { TerminalClientSession } from '../terminal-client';
import { terminalErrorMessage, terminalStateKeys } from '../terminal-errors';
import type { TerminalSplitNode } from '../terminal-ui-state';
import { TerminalViewport } from '../terminal-viewport';
import { AppTooltip } from '@components/ui/tooltip';

export interface TerminalSplitViewProps {
  readonly visible: boolean;
  readonly archived: boolean;
  readonly canCreate: boolean;
  readonly busy: boolean;
  readonly creating: boolean;
  readonly limit: boolean;
  readonly perSessionLimit: number;
  readonly runtimeChanged: boolean;
  readonly unavailable?: string;
  readonly loading: boolean;
  readonly error: unknown;
  readonly hasRetryCreate: boolean;
  readonly canCreateEmpty: boolean;
  readonly activeGroup?: ResolvedTerminalGroup;
  readonly activeRecords: readonly TerminalRecord[];
  readonly activeRecordById: ReadonlyMap<string, TerminalRecord>;
  readonly activeClientMap: ReadonlyMap<string, TerminalClientSession>;
  readonly selected?: TerminalRecord;
  readonly focusRequest: number;
  readonly onRetry: () => void;
  readonly onCreateNew: () => void;
  readonly onActivateRecord: (record: TerminalRecord) => void;
  readonly onCloseRecord: (record: TerminalRecord) => void;
}

export function TerminalSplitView({
  visible,
  archived,
  canCreate,
  busy,
  creating,
  limit,
  perSessionLimit,
  runtimeChanged,
  unavailable,
  loading,
  error,
  canCreateEmpty,
  activeGroup,
  activeRecords,
  activeRecordById,
  activeClientMap,
  selected,
  focusRequest,
  onRetry,
  onCreateNew,
  onActivateRecord,
  onCloseRecord,
}: TerminalSplitViewProps) {
  const { t } = useUiTranslation('terminal');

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
          <AppTooltip content={t('closePane')}>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              className="terminal-split-pane-close"
              aria-label={t('closePane')}
              disabled={busy}
              onClick={() => onCloseRecord(record)}
            >
              <X className="size-3" aria-hidden="true" />
            </Button>
          </AppTooltip>
        )}
        {record.state === 'exited' && (
          <p className="terminal-notice" role="status">
            {record.exitSignal !== null
              ? t('signal', { signal: record.exitSignal })
              : t('exit', { code: record.exitCode ?? 0 })}
          </p>
        )}
        {paneClient && visible ? (
          <TerminalViewport
            key={`${record.runtimeId}:${record.terminalId}`}
            client={paneClient}
            focusRequest={isActivePane ? focusRequest : 0}
            onActivate={() => {
              if (!isActivePane) onActivateRecord(record);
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
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {runtimeChanged && (
          <p className="terminal-notice" role="status">
            {t('runtimeChanged')}
          </p>
        )}
        {error ? (
          <div className="terminal-feedback" role="alert">
            <p>{terminalErrorMessage(error)}</p>
            <Button size="sm" variant="outline" disabled={busy} onClick={onRetry}>
              {t('retry')}
            </Button>
          </div>
        ) : null}
        {unavailable ? (
          <p className="terminal-feedback" role="status">
            {unavailable}
          </p>
        ) : loading ? (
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
              <Button onClick={onCreateNew} disabled={!canCreateEmpty}>
                <Plus data-icon="inline-start" aria-hidden="true" />
                {t(creating ? 'creating' : 'new')}
              </Button>
            </div>
          )
        )}
        {limit && <p className="terminal-notice">{t('limit', { count: perSessionLimit })}</p>}
        {!canCreate && !unavailable && (
          <p className="terminal-notice">
            {t(archived ? 'unavailable.archived' : 'unavailable.workspace')}
          </p>
        )}
      </div>
    </div>
  );
}
