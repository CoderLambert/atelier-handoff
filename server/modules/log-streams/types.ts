/**
 * @file 定义服务端通用实时任务日志流管理器的内部类型与接口。
 * @implementation 解耦流写入器（LogStreamWriter）与查询/取消服务（LogStreamService），方便各业务执行器按需接入。
 * @updated 2026-12-26T12:15:00+08:00
 */
import type {
  LogStreamMeta,
  LogStreamOutputPage,
  LogStreamStatus,
  LogStreamStepStatus,
  LogStreamUpdatedEvent,
} from '#shared/log-streams/index.js';

export interface CreateLogStreamStepInput {
  readonly id?: string;
  readonly label: string;
  readonly command?: string;
}

export interface CreateLogStreamInput {
  readonly projectId?: string;
  readonly scopeKind: string;
  readonly scopeId: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly steps: readonly CreateLogStreamStepInput[];
  readonly externalSignal?: AbortSignal;
}

export interface FinishLogStreamStepInput {
  readonly status: Extract<LogStreamStepStatus, 'succeeded' | 'failed' | 'skipped' | 'cancelled'>;
  readonly exitCode?: number;
  readonly durationMs?: number;
  readonly timedOut?: boolean;
}

export interface LogStreamWriter {
  readonly streamId: string;
  readonly signal: AbortSignal;
  startStep(index: number): void;
  append(chunk: string): void;
  appendLine(line: string): void;
  finishStep(index: number, outcome: FinishLogStreamStepInput): void;
  complete(
    status: Extract<LogStreamStatus, 'succeeded' | 'failed' | 'cancelled'>,
    error?: string,
  ): LogStreamMeta;
  getMeta(): LogStreamMeta;
}

export interface LogStreamQueryFilter {
  readonly projectId?: string;
  readonly scopeKind?: string;
  readonly scopeId?: string;
  readonly scopePrefix?: string;
  readonly limit?: number;
}

export interface LogStreamService {
  create(input: CreateLogStreamInput): LogStreamWriter;
  getMeta(streamId: string): LogStreamMeta | null;
  list(filter?: LogStreamQueryFilter): LogStreamMeta[];
  findLatestByScope(scopeKind: string, scopeId: string, projectId?: string): LogStreamMeta | null;
  readOutput(streamId: string, offset?: number, limit?: number): LogStreamOutputPage | null;
  readFullText(streamId: string): string | null;
  cancel(streamId: string): { cancelled: boolean; meta: LogStreamMeta } | null;
  close(): Promise<void>;
}

export interface LogStreamServiceOptions {
  readonly storageDir?: string;
  readonly maxCharsPerStream?: number;
  readonly maxRetainedStreams?: number;
  readonly flushIntervalMs?: number;
  readonly nowMs?: () => number;
  readonly onUpdate?: (event: LogStreamUpdatedEvent) => void;
}
