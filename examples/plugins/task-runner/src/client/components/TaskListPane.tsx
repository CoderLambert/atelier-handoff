/**
 * @file examples/plugins/task-runner/src/client/components/TaskListPane.tsx
 * @implementation Task Runner 工作区任务列表与固定任务分组面板组件。
 * @updated 2026-12-29T22:45:00-08:00
 */

import React, { useMemo, useState } from 'react';
import { Play, Plus, RefreshCw, X } from 'lucide-react';
import {
  getSourceTone,
  type HostUiComponents,
  type TaskStoreActions,
  type TaskStoreState,
} from '../types';
import { HostTooltip } from '../host-tooltip';

interface TaskListPaneProps {
  readonly projectId: string | null;
  readonly store: TaskStoreState;
  readonly actions: TaskStoreActions;
  readonly ui: HostUiComponents;
  readonly widthClass?: string;
}

export function TaskListPane({
  projectId,
  store,
  actions,
  ui,
  widthClass = 'tr-list-pane-drawer',
}: TaskListPaneProps): React.ReactElement {
  const { Button, Badge, Input } = ui;
  const [filter, setFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [customCmd, setCustomCmd] = useState('');

  const allTasks = useMemo(
    () => [...store.pinnedCommands, ...store.tasks],
    [store.pinnedCommands, store.tasks],
  );

  const availableSources = useMemo(() => {
    const set = new Set<string>(['all']);
    for (const t of allTasks) {
      if (t.source) set.add(t.source);
    }
    return [...set];
  }, [allTasks]);

  const filteredTasks = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return allTasks.filter((t) => {
      if (sourceFilter !== 'all' && t.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        String(t.name || '')
          .toLowerCase()
          .includes(q) ||
        String(t.command || '')
          .toLowerCase()
          .includes(q) ||
        String(t.source || '')
          .toLowerCase()
          .includes(q)
      );
    });
  }, [allTasks, filter, sourceFilter]);

  const handleCustomSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cmd = customCmd.trim();
    if (!cmd) return;
    void actions.addPinnedCommand(projectId, cmd, cmd);
    void actions.runTask({ name: cmd, command: cmd });
    setCustomCmd('');
  };

  const handlePinOnly = () => {
    const cmd = customCmd.trim();
    if (!cmd) return;
    void actions.addPinnedCommand(projectId, cmd, cmd);
    setCustomCmd('');
  };

  return (
    <div className={`tr-list-pane ${widthClass}`}>
      <div className="tr-toolbar-row">
        <Input
          type="text"
          className="tr-compact-input"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter tasks by name or source..."
          aria-label="Filter tasks"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="tr-icon-action"
          onClick={() => void actions.refreshTasks()}
          title="Rediscover workspace tasks"
          aria-label="Rediscover workspace tasks"
        >
          <RefreshCw
            size={12}
            className={store.discovering ? 'tr-spin' : undefined}
            aria-hidden="true"
          />
        </Button>
      </div>

      {availableSources.length > 2 && (
        <div className="tr-source-filters">
          {availableSources.map((src) => (
            <button
              key={src}
              type="button"
              className="tr-filter-chip"
              data-active={sourceFilter === src}
              onClick={() => setSourceFilter(src)}
            >
              {src === 'all' ? `All (${allTasks.length})` : src}
            </button>
          ))}
        </div>
      )}

      <form className="tr-toolbar-row" onSubmit={handleCustomSubmit}>
        <Input
          type="text"
          className="tr-compact-input tr-mono-input"
          value={customCmd}
          onChange={(e) => setCustomCmd(e.target.value)}
          placeholder="Custom command (Enter to pin & run)..."
          aria-label="Custom command"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="tr-icon-action"
          onClick={handlePinOnly}
          title="Pin custom command without running"
          aria-label="Pin custom command"
        >
          <Plus size={12} aria-hidden="true" />
        </Button>
      </form>

      <div className="tr-scroll-list">
        {store.discovering && allTasks.length === 0 ? (
          <div className="tr-empty-hint">Discovering tasks…</div>
        ) : filteredTasks.length === 0 ? (
          <div className="tr-empty-hint">
            {allTasks.length === 0
              ? 'No package.json, Makefile, pyproject.toml, or Cargo.toml tasks found.'
              : 'No tasks match your filter.'}
          </div>
        ) : (
          filteredTasks.map((task) => {
            const sourceTone = getSourceTone(task.source);
            return (
              <HostTooltip
                key={task.id}
                content={`${task.command}${task.detail ? ` — ${task.detail}` : ''}`}
              >
                <div
                  className="tr-task-row"
                  role="button"
                  tabIndex={0}
                  onClick={() => void actions.runTask({ name: task.name, command: task.command })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void actions.runTask({ name: task.name, command: task.command });
                    }
                  }}
                >
                  <Badge variant="secondary" className={`tr-source-badge tr-src-${sourceTone}`}>
                    {task.source}
                  </Badge>
                  <span className="tr-task-name">{task.name}</span>
                  {task.source === 'custom' && (
                    <HostTooltip content="Remove pinned command">
                      <button
                        type="button"
                        className="tr-row-icon-btn"
                        aria-label={`Remove pinned command ${task.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void actions.removePinnedCommand(projectId, task.command);
                        }}
                      >
                        <X size={11} aria-hidden="true" />
                      </button>
                    </HostTooltip>
                  )}
                  <HostTooltip content={`Run ${task.name}`}>
                    <button
                      type="button"
                      className="tr-row-icon-btn tr-play-btn"
                      aria-label={`Run ${task.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void actions.runTask({ name: task.name, command: task.command });
                      }}
                    >
                      <Play size={11} aria-hidden="true" />
                    </button>
                  </HostTooltip>
                </div>
              </HostTooltip>
            );
          })
        )}
      </div>
    </div>
  );
}
