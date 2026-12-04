/**
 * @file 定义会话编辑器的纯文本快照与句柄契约。
 * @implementation 供 chat 与 extensions 选择器共享，避免跨特性反向依赖 chat 内部编辑器模块。
 * @updated 2026-12-04T08:58:00Z
 */
import type { ComposerReference } from '@shared/sessions/composer-references';

export interface ComposerEditorSelection {
  start: number;
  end: number;
}

export type ComposerEditorHighlightRange = (text: string) => ComposerEditorSelection | null;

export interface ComposerEditorSnapshot extends ComposerEditorSelection {
  text: string;
}

export type ComposerEditorReferenceValue = Omit<ComposerReference, 'start' | 'end'>;

export interface ComposerEditorReference
  extends ComposerEditorSelection, ComposerEditorReferenceValue {}

export interface ComposerEditorHandle {
  readonly element: HTMLDivElement | null;
  focus(caretToEnd?: boolean): void;
  /** Commits pending native edits without rewriting the active IME composition. */
  flush(): void;
  getSnapshot(): ComposerEditorSnapshot;
  getReferences(): readonly ComposerEditorReference[];
  subscribe(listener: (snapshot: ComposerEditorSnapshot) => void): () => void;
  /** Syncs without echo; omitted references are retained only when the text is unchanged. */
  setText(
    text: string,
    selection?: ComposerEditorSelection,
    references?: readonly ComposerEditorReference[],
  ): void;
  replaceSpan(
    start: number,
    end: number,
    text: string,
    reference?: ComposerEditorReferenceValue,
  ): boolean;
}
