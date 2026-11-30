/**
 * @file 定义会话编辑器的纯文本快照和行内引用接口。
 * @implementation 对外暴露 UTF-16 文本坐标、DOM 焦点与已提交输入的同步读取。
 * @updated 2026-11-30T02:24:23+08:00
 */
export interface ComposerEditorSelection {
  start: number;
  end: number;
}

export type ComposerEditorHighlightRange = (text: string) => ComposerEditorSelection | null;

export interface ComposerEditorSnapshot extends ComposerEditorSelection {
  text: string;
}

export type ComposerEditorReferenceValue = Omit<import('@shared/composer-references').ComposerReference, 'start' | 'end'>;

export interface ComposerEditorReference extends ComposerEditorSelection, ComposerEditorReferenceValue {}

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
  replaceSpan(start: number, end: number, text: string, reference?: ComposerEditorReferenceValue): boolean;
}
