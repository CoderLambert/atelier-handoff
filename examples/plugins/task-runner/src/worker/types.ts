/**
 * @file examples/plugins/task-runner/src/worker/types.ts
 * @implementation Task Runner Worker 类型定义、状态容器与常量。
 * @updated 2026-12-26
 */

import { createWorkerHostBridge } from '@atelier/plugin-sdk/worker';

export type TaskSource = 'npm' | 'make' | 'python' | 'cargo';
export type RunStatus = 'running' | 'passed' | 'failed' | 'stopped';

export interface DiscoveredTask {
  id: string;
  name: string;
  command: string;
  detail: string;
  source: TaskSource;
  file: string;
}

export interface TaskRun {
  runId: string;
  name: string;
  command: string;
  status: RunStatus;
  exitCode: number | null;
  startedAt: string;
  durationMs: number;
  output: string;
}

export interface StreamQueueItem {
  data: string;
  bytes: number;
}

export interface StreamState {
  streamId: string;
  cancelled: boolean;
  sentBytes: number;
  ackedBytes: number;
  queue: StreamQueueItem[];
  pendingEnd: TaskRun | null;
  ctx: RunContext | null;
}

export interface RunContext {
  run: TaskRun;
  startedAtMs: number;
  terminalId: string | null;
  stopped: boolean;
  finished: boolean;
  streams: Set<StreamState>;
  donePromise: Promise<TaskRun>;
  resolveDone: (run: TaskRun) => void;
}

export interface EarlyExitPayload {
  exitCode?: number | null;
  signal?: string | null;
}

export const PLUGIN_ID = 'community.task-runner';
export const MAX_HISTORY = 20;
export const MAX_OUTPUT_BYTES = 40 * 1024;
export const STREAM_WINDOW_BYTES = 262144;
export const DEFAULT_WAIT_TIMEOUT_MS = 60_000;

export const bridge = createWorkerHostBridge({ idPrefix: 'tr-hc' });

export const activeStreams = new Map<string, StreamState>();
export const runsByTerminal = new Map<string, RunContext>();
export const runContextsById = new Map<string, RunContext>();
export const earlyExitByTerminal = new Map<string, EarlyExitPayload>();
export const runHistory: TaskRun[] = [];

let runSeq = 0;
let activeRunId: string | null = null;

export function nextRunSeq(): number {
  return ++runSeq;
}

export function getActiveRunId(): string | null {
  return activeRunId;
}

export function setActiveRunId(next: string | null): void {
  activeRunId = next;
}
