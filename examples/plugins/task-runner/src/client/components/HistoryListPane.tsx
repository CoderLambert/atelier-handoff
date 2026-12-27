/**
 * @file examples/plugins/task-runner/src/client/components/HistoryListPane.tsx
 * @implementation Task Runner 历史运行记录列表面板组件。
 * @updated 2026-12-26
 */

import React from 'react';
import {
  formatDuration,
  formatTime,
  getStatusDisplay,
  type HostUiComponents,
  type TaskRun,
} from '../types';

interface HistoryListPaneProps {
  readonly runs: readonly TaskRun[];
  readonly selectedRunId: string | null;
  readonly onSelectRun: (runId: string) => void;
  readonly ui: HostUiComponents;
}

export function HistoryListPane({
  runs,
  selectedRunId,
  onSelectRun,
  ui,
}: HistoryListPaneProps): React.ReactElement {
  const { Badge } = ui;

  return (
    <div className="tr-list-pane tr-list-pane-console tr-history-list">
      {runs.length === 0 ? (
        <div className="tr-empty-hint">No runs recorded yet.</div>
      ) : (
        runs.map((run) => {
          const statusInfo = getStatusDisplay(run.status, run.exitCode);
          const active = selectedRunId === run.runId;
          return (
            <button
              key={run.runId}
              type="button"
              className="tr-history-row"
              data-active={active}
              onClick={() => onSelectRun(run.runId)}
            >
              <div className="tr-history-row-top">
                <span className="tr-task-name tr-history-name">{run.name}</span>
                <Badge variant="outline" className={`tr-status-badge tr-tone-${statusInfo.tone}`}>
                  {statusInfo.label}
                </Badge>
              </div>
              <div className="tr-history-row-meta">
                <span>{formatTime(run.startedAt)}</span>
                <span>{formatDuration(run.durationMs)}</span>
              </div>
            </button>
          );
        })
      )}
    </div>
  );
}
