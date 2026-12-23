/**
 * @file 提供前端瞬态编辑器扩展变更事件总线（对接 /api/events SSE 的 editor-extensions.updated 事件）。
 * @implementation 经 editorExtensionsUpdatedEventSchema 边界校验后广播给 MonacoExtensionHost 与插件订阅者，隔离单个监听异常，零 React 依赖。
 * @updated 2026-12-21T03:32:00-08:00
 */
import {
  editorExtensionsUpdatedEventSchema,
  type EditorExtensionsUpdatedEvent,
} from '@shared/editor-extensions';

type EditorExtensionsListener = (event: EditorExtensionsUpdatedEvent) => void;

const listeners = new Set<EditorExtensionsListener>();

export function publishEditorExtensionsUpdatedEvent(rawPayload: unknown): boolean {
  const parsed = editorExtensionsUpdatedEventSchema.safeParse(rawPayload);
  if (!parsed.success) return false;
  const event = parsed.data;
  for (const listener of [...listeners]) {
    try {
      listener(event);
    } catch {
      // Isolate individual listener errors so other subscribers still receive updates.
    }
  }
  return true;
}

export function subscribeEditorExtensionsUpdated(
  listener: EditorExtensionsListener,
  filterProjectId?: string | null,
): () => void {
  const wrapped: EditorExtensionsListener = (event) => {
    if (filterProjectId && event.projectId !== null && event.projectId !== filterProjectId) {
      return;
    }
    listener(event);
  };
  listeners.add(wrapped);
  return () => {
    listeners.delete(wrapped);
  };
}
