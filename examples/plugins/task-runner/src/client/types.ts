import type React from 'react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostInputProps,
} from '@atelier/plugin-sdk';

export type TaskSource = 'npm' | 'make' | 'python' | 'cargo' | 'custom' | (string & {});

export interface DiscoveredTask {
  readonly id: string;
  readonly name: string;
  readonly command: string;
  readonly source: TaskSource;
  readonly detail?: string;
  readonly file?: string;
}

export type TaskRunStatus = 'running' | 'passed' | 'failed' | 'stopped';

export interface TaskRun {
  readonly runId: string;
  readonly name: string;
  readonly command: string;
  readonly status: TaskRunStatus;
  readonly exitCode: number | null;
  readonly startedAt: string;
  readonly durationMs: number;
  readonly output: string;
}

export interface TaskStoreState {
  projectId: string | null;
  tasks: DiscoveredTask[];
  discovering: boolean;
  runs: TaskRun[];
  activeRunId: string | null;
  selectedRunId: string | null;
  pinnedCommands: DiscoveredTask[];
  error: string;
}

export interface HostUiComponents {
  readonly Button: React.ComponentType<AtelierHostButtonProps>;
  readonly Badge: React.ComponentType<AtelierHostBadgeProps>;
  readonly Input: React.ComponentType<AtelierHostInputProps>;
}

export interface TaskStoreActions {
  readonly refreshTasks: () => Promise<void>;
  readonly refreshHistory: () => Promise<void>;
  readonly addPinnedCommand: (
    projectId: string | null,
    commandText: string,
    labelText?: string,
  ) => Promise<void>;
  readonly removePinnedCommand: (projectId: string | null, command: string) => Promise<void>;
  readonly runTask: (spec: {
    name?: string;
    command: string;
    mode?: 'workbench-terminal' | 'background';
  }) => Promise<void>;
  readonly stopTask: (runId?: string) => Promise<void>;
  readonly selectRun: (runId: string) => void;
}

export type StatusTone = 'running' | 'passed' | 'failed' | 'stopped' | 'idle';

export interface StatusDisplay {
  readonly label: string;
  readonly tone: StatusTone;
}

export function getStatusDisplay(
  status: TaskRunStatus | undefined,
  exitCode: number | null | undefined,
): StatusDisplay {
  switch (status) {
    case 'running':
      return { label: 'Running', tone: 'running' };
    case 'passed':
      return { label: 'Passed', tone: 'passed' };
    case 'failed':
      return {
        label: exitCode !== null && exitCode !== undefined ? `Failed (${exitCode})` : 'Failed',
        tone: 'failed',
      };
    case 'stopped':
      return { label: 'Stopped', tone: 'stopped' };
    default:
      return { label: 'Idle', tone: 'idle' };
  }
}

export function getSourceTone(source: TaskSource): string {
  switch (source) {
    case 'npm':
    case 'make':
    case 'python':
    case 'cargo':
    case 'custom':
      return source;
    default:
      return 'custom';
  }
}

export function formatDuration(ms: number | undefined): string {
  const n = Number(ms || 0);
  if (!Number.isFinite(n) || n <= 0) return '0ms';
  if (n < 1000) return `${Math.round(n)}ms`;
  if (n < 60_000) return `${(n / 1000).toFixed(1)}s`;
  const m = Math.floor(n / 60_000);
  const s = Math.round((n % 60_000) / 1000);
  return `${m}m ${s}s`;
}

export function formatTime(iso: string | undefined): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return String(iso).slice(11, 19);
  }
}

export function tailText(text: string | undefined, maxLines = 80): string {
  const s = String(text || '');
  if (!s) return '';
  const lines = s.split('\n');
  return lines.length > maxLines ? lines.slice(-maxLines).join('\n') : s;
}

export function copyText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return Promise.reject(new Error('Clipboard unavailable'));
}
