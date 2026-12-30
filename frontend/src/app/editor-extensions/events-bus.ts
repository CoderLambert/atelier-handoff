/**
 * @file 提供前端瞬态编辑器扩展与代码片段变更事件总线（对接 /api/events SSE 的 editor-extensions.updated 与 editor-extensions.snippets-updated 事件）。
 * @implementation 经 Zod 边界校验后广播给 MonacoExtensionHost 与 SnippetCoordinator，隔离单个监听异常，零 React 依赖。
 * @updated 2026-12-30T16:02:00+08:00
 */
import {
  editorExtensionsUpdatedEventSchema,
  snippetsUpdatedEventSchema,
  type EditorExtensionsUpdatedEvent,
  type SnippetsUpdatedEvent,
} from '@shared/editor-extensions';

type EditorExtensionsListener = (event: EditorExtensionsUpdatedEvent) => void;
type SnippetsUpdatedListener = (event: SnippetsUpdatedEvent) => void;

const listeners = new Set<EditorExtensionsListener>();
const snippetListeners = new Set<SnippetsUpdatedListener>();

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

export function publishSnippetsUpdatedEvent(rawPayload: unknown): boolean {
  const parsed = snippetsUpdatedEventSchema.safeParse(rawPayload);
  if (!parsed.success) return false;
  const event = parsed.data;
  for (const listener of [...snippetListeners]) {
    try {
      listener(event);
    } catch {
      // Isolate individual listener errors.
    }
  }
  return true;
}

export function subscribeSnippetsUpdated(
  listener: SnippetsUpdatedListener,
  filterProjectId?: string | null,
): () => void {
  const wrapped: SnippetsUpdatedListener = (event) => {
    if (filterProjectId && event.projectId && event.projectId !== filterProjectId) {
      return;
    }
    listener(event);
  };
  snippetListeners.add(wrapped);
  return () => {
    snippetListeners.delete(wrapped);
  };
}
