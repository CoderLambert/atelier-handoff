/**
 * @file 提供前端瞬态 LSP 诊断事件总线（对接 /api/events SSE 的 lsp.diagnostics 事件）。
 * @implementation 经 lspDiagnosticsEventSchema 边界校验后广播给所有订阅者，隔离单个监听异常并支持按 projectId 过滤，零 React 依赖。
 * @updated 2026-12-20T08:38:00-08:00
 */
import { lspDiagnosticsEventSchema, type LspDiagnosticsEvent } from '@shared/lsp';

type DiagnosticsListener = (event: LspDiagnosticsEvent) => void;

const listeners = new Set<DiagnosticsListener>();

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
