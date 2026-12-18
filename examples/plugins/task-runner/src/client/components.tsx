import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Play,
  Plus,
  RefreshCw,
  Square,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import {
  copyText,
  formatDuration,
  formatTime,
  getSourceTone,
  getStatusDisplay,
  tailText,
  type HostUiComponents,
  type TaskRun,
  type TaskStoreActions,
  type TaskStoreState,
} from './types';

interface OutputViewportProps {
  readonly run: TaskRun | null;
  readonly compact: boolean;
  readonly onExpand?: () => void;
  readonly actions: TaskStoreActions;
  readonly ui: HostUiComponents;
  readonly sdk: AtelierHostSDK;
}

export function OutputViewport({
  run,
  compact,
  onExpand,
  actions,
  ui,
  sdk,
}: OutputViewportProps): React.ReactElement {
  const { Button, Badge } = ui;
  const logRef = useRef<HTMLPreElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copied, setCopied] = useState(false);
  const [liveElapsed, setLiveElapsed] = useState(0);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!run || run.status !== 'running') {
      setLiveElapsed(run?.durationMs || 0);
      return;
    }
    const startMs = Date.parse(run.startedAt) || Date.now();
    const update = () => setLiveElapsed(Math.max(0, Date.now() - startMs));
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [run?.runId, run?.status, run?.startedAt, run?.durationMs]);

  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [run?.runId, run?.output]);

  const buildErrorSummary = () => {
    if (!run) return '';
    const tail = tailText(run.output, 80) || '(no output)';
    const exitPart =
      run.exitCode !== null && run.exitCode !== undefined ? ` (exit code ${run.exitCode})` : '';
    return [
      `Task: ${run.name}`,
      `Command: ${run.command}`,
      `Status: ${run.status}${exitPart}`,
      `Duration: ${formatDuration(run.status === 'running' ? liveElapsed : run.durationMs)}`,
      '',
      '```text',
      tail,
      '```',
    ].join('\n');
  };

  const handleCopyError = () => {
    if (!run) return;
    const payload = buildErrorSummary();

    void copyText(payload)
      .then(() => {
        setCopied(true);
        sdk.ui.toast({
          message: 'Copied command, exit code & output tail to clipboard',
          tone: 'success',
          durationMs: 2000,
        });
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => {
        sdk.ui.toast({ message: 'Clipboard unavailable', tone: 'error', durationMs: 1800 });
      });
  };

  const handleSendToChat = async () => {
    if (!run || !sdk.workbench?.chat) return;
    const text = `Please help diagnose this task output:\n\n${buildErrorSummary()}`;
    const res = await sdk.workbench.chat.insertToComposer({ text, mode: 'append', focus: true });
    if (res.ok) {
      sdk.ui.toast({
        message: 'Inserted task output into chat composer',
        tone: 'success',
        durationMs: 2000,
      });
    } else {
      sdk.ui.toast({
        message: res.message || 'Could not insert into chat composer',
        tone: 'warning',
        durationMs: 2200,
      });
    }
  };

  const statusInfo = getStatusDisplay(run?.status, run?.exitCode);
  const isRunning = run?.status === 'running';

  return (
    <div className="tr-output-pane">
      <div className="tr-output-header">
        <div className="tr-output-meta">
          <Badge variant="outline" className={`tr-status-badge tr-tone-${statusInfo.tone}`}>
            {statusInfo.tone === 'running' && (
              <Loader2 size={10} className="tr-spin" aria-hidden="true" />
            )}
            {statusInfo.tone === 'passed' && <CheckCircle2 size={10} aria-hidden="true" />}
            {statusInfo.tone === 'failed' && <XCircle size={10} aria-hidden="true" />}
            {statusInfo.tone === 'stopped' && <Square size={9} aria-hidden="true" />}
            {statusInfo.tone === 'idle' && <Clock size={10} aria-hidden="true" />}
            <span>{statusInfo.label}</span>
          </Badge>

          {run ? (
            <span className="tr-run-title" title={run.command}>
              {run.name}
            </span>
          ) : (
            <span className="tr-muted-label">Select a task to run</span>
          )}

          {run && (
            <span className="tr-duration">
              {formatDuration(isRunning ? liveElapsed : run.durationMs)}
            </span>
          )}
        </div>

        <div className="tr-output-actions">
          {isRunning && run && (
            <Button
              type="button"
              variant="destructive"
              size="xs"
              className="tr-compact-btn"
              onClick={() => void actions.stopTask(run.runId)}
              title="Stop running task"
            >
              <Square size={10} aria-hidden="true" />
              <span>Stop</span>
            </Button>
          )}

          {run && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="tr-compact-btn"
              onClick={() => void actions.runTask({ name: run.name, command: run.command })}
              title={`Rerun "${run.command}"`}
            >
              <RefreshCw size={11} aria-hidden="true" />
              <span>Rerun</span>
            </Button>
          )}

          {run && sdk.workbench?.terminal.isAvailable() && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="tr-compact-btn"
              onClick={() =>
                void actions.runTask({
                  name: run.name,
                  command: run.command,
                  mode: 'workbench-terminal',
                })
              }
              title="Run in built-in xterm Terminal"
            >
              <Terminal size={11} aria-hidden="true" />
              <span>Terminal</span>
            </Button>
          )}

          {run && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="tr-compact-btn"
              onClick={() => void handleSendToChat()}
              title="Insert command and output tail into chat composer"
            >
              <MessageSquarePlus size={11} aria-hidden="true" />
              <span>Ask AI</span>
            </Button>
          )}

          {run && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="tr-compact-btn"
              onClick={handleCopyError}
              title="Copy command, exit code, and output tail to clipboard"
            >
              {copied ? (
                <Check size={11} aria-hidden="true" />
              ) : (
                <Copy size={11} aria-hidden="true" />
              )}
              <span>{copied ? 'Copied' : 'Copy Error'}</span>
            </Button>
          )}

          {compact && onExpand && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="tr-icon-action"
              onClick={onExpand}
              title="Open full Task Runner Console"
              aria-label="Open full Task Runner Console"
            >
              <Maximize2 size={12} aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      {run && (
        <div className="tr-command-line" title={run.command}>
          $ {run.command}
        </div>
      )}

      <pre ref={logRef} className="tr-log">
        {run
          ? run.output || (isRunning ? 'Starting process…' : '(no output captured)')
          : 'Click any discovered task on the left, or enter a custom command to run in a live PTY session.'}
      </pre>
    </div>
  );
}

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
        String(t.name || '').toLowerCase().includes(q) ||
        String(t.command || '').toLowerCase().includes(q) ||
        String(t.source || '').toLowerCase().includes(q)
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
              <div
                key={task.id}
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
                title={`${task.command}${task.detail ? ` — ${task.detail}` : ''}`}
              >
                <Badge variant="secondary" className={`tr-source-badge tr-src-${sourceTone}`}>
                  {task.source}
                </Badge>
                <span className="tr-task-name">{task.name}</span>
                {task.source === 'custom' && (
                  <button
                    type="button"
                    className="tr-row-icon-btn"
                    title="Remove pinned command"
                    aria-label={`Remove pinned command ${task.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void actions.removePinnedCommand(projectId, task.command);
                    }}
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  className="tr-row-icon-btn tr-play-btn"
                  title={`Run ${task.name}`}
                  aria-label={`Run ${task.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void actions.runTask({ name: task.name, command: task.command });
                  }}
                >
                  <Play size={11} aria-hidden="true" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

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
