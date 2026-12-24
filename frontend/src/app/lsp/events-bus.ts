/**
 * @file 提供前端瞬态 LSP 诊断与进度事件总线（对接 /api/events SSE 的 lsp.diagnostics 与 lsp.progress 事件）。
 * @implementation 经 Zod Schema 边界校验后广播给所有订阅者，隔离单个监听异常并支持按 projectId 过滤，零 React 依赖。
 * @updated 2026-12-23T08:37:00-08:00
 */
import {
  lspDiagnosticsEventSchema,
  lspProgressEventSchema,
  type LspDiagnosticsEvent,
  type LspProgressEvent,
} from '@shared/lsp';

type DiagnosticsListener = (event: LspDiagnosticsEvent) => void;
type ProgressListener = (event: LspProgressEvent) => void;

const listeners = new Set<DiagnosticsListener>();
const progressListeners = new Set<ProgressListener>();

export function publishLspDiagnosticsEvent(rawPayload: unknown): boolean {
  const parsed = lspDiagnosticsEventSchema.safeParse(rawPayload);
  if (!parsed.success) return false;
  const event = parsed.data;
  for (const listener of [...listeners]) {
    try {
      listener(event);
    } catch {
      // Isolate individual listener errors so other subscribers still receive diagnostics.
    }
  }
  return true;
}

export function subscribeLspDiagnostics(
  listener: DiagnosticsListener,
  filterProjectId?: string | null,
): () => void {
  const wrapped: DiagnosticsListener = (event) => {
    if (filterProjectId && event.projectId !== filterProjectId) return;
    listener(event);
  };
  listeners.add(wrapped);
  return () => {
    listeners.delete(wrapped);
  };
}

export function publishLspProgressEvent(rawPayload: unknown): boolean {
  const parsed = lspProgressEventSchema.safeParse(rawPayload);
  if (!parsed.success) return false;
  const event = parsed.data;
  for (const listener of [...progressListeners]) {
    try {
      listener(event);
    } catch {
      // Isolate individual listener errors so other subscribers still receive progress.
    }
  }
  return true;
}

export function subscribeLspProgress(
  listener: ProgressListener,
  filterProjectId?: string | null,
): () => void {
  const wrapped: ProgressListener = (event) => {
    if (filterProjectId && event.projectId !== filterProjectId) return;
    listener(event);
  };
  progressListeners.add(wrapped);
  return () => {
    progressListeners.delete(wrapped);
  };
}
