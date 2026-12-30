/**
 * @file examples/plugins/task-runner/src/client/components/OutputViewport.tsx
 * @implementation Task Runner 实时流式输出视口组件。
 * @updated 2026-12-29T22:45:00-08:00
 */

import React, { useEffect, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  RefreshCw,
  Square,
  Terminal,
  XCircle,
} from 'lucide-react';
import {
  copyText,
  formatDuration,
  getStatusDisplay,
  tailText,
  type HostUiComponents,
  type TaskRun,
  type TaskStoreActions,
} from '../types';
import { HostTooltip } from '../host-tooltip';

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

  const runId = run?.runId;
  const runStatus = run?.status;
  const runStartedAt = run?.startedAt;
  const runDurationMs = run?.durationMs;

  useEffect(() => {
    if (!runId || runStatus !== 'running') {
      setLiveElapsed(runDurationMs || 0);
      return;
    }
    const startMs = (runStartedAt ? Date.parse(runStartedAt) : NaN) || Date.now();
    const update = () => setLiveElapsed(Math.max(0, Date.now() - startMs));
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [runId, runStatus, runStartedAt, runDurationMs]);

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
            <HostTooltip content={run.command}>
              <span className="tr-run-title">{run.name}</span>
            </HostTooltip>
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
        <HostTooltip content={run.command}>
          <div className="tr-command-line">$ {run.command}</div>
        </HostTooltip>
      )}

      <pre ref={logRef} className="tr-log">
        {run
          ? run.output || (isRunning ? 'Starting process…' : '(no output captured)')
          : 'Click any discovered task on the left, or enter a custom command to run in a live PTY session.'}
      </pre>
    </div>
  );
}
