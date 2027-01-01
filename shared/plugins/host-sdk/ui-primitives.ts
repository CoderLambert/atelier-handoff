/**
 * @file 定义宿主暴露给插件的共享 UI 原语、代码编辑器与文件查看器注册契约。
 * @implementation 描述 DiffBlock、CodeViewer、CodeEditor、SchemaViewer、FilePreview、LogStreamViewer 及可选宿主规则顾问的 Props 契约。
 * @updated 2027-01-01T16:56:40+08:00
 */
import type { RuleReviewProps } from '#shared/memory/rule-review.js';
import type { AstFixStep } from '#shared/code-actions/ast-fix.js';
import type { LspDiagnostic, LspLocation, LspRange, LspTextEdit } from '#shared/lsp/index.js';

export interface AtelierHostDiffBlockProps {
  readonly diff: string;
  readonly filePath?: string;
  readonly defaultMode?: 'unified' | 'split';
  readonly className?: string;
  readonly labels?: {
    readonly unified?: string;
    readonly split?: string;
    readonly empty?: string;
    readonly truncated?: string;
  };
}

export interface AtelierHostCodeViewerProps {
  readonly code: string;
  readonly filePath?: string;
  readonly language?: string;
  readonly showLineNumbers?: boolean;
  readonly highlightLines?: readonly number[];
  readonly wrapLines?: boolean;
  readonly maxHeightClassName?: string;
  readonly className?: string;
  readonly labels?: {
    readonly copy?: string;
    readonly copied?: string;
    readonly truncated?: string;
  };
}

export interface AtelierEditorRevealTarget {
  readonly path: string;
  readonly line: number;
  readonly column?: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  readonly requestId: number;
}

export interface AtelierEditorOpenLocationMeta {
  readonly origin?: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
  };
  readonly fromPeek?: boolean;
}

export type AtelierEditorVimCommand =
  | 'save-all'
  | 'close-tab'
  | 'nav-back'
  | 'nav-forward'
  | 'quick-open'
  | 'workspace-search'
  | 'focus-explorer'
  | 'next-tab'
  | 'prev-tab'
  | 'open-vim-cheatsheet';

export interface AtelierHostCodeEditorProps {
  readonly value: string;
  readonly filePath?: string;
  readonly language?: string;
  readonly projectId?: string | null;
  readonly readOnly?: boolean;
  readonly wrapLines?: boolean;
  readonly minimap?: boolean;
  readonly height?: string | number;
  readonly className?: string;
  readonly revealTarget?: AtelierEditorRevealTarget;
  readonly contentReady?: boolean;
  readonly revealLine?: number;
  readonly revealColumn?: number;
  readonly revealSeq?: number;
  readonly diagnostics?: readonly LspDiagnostic[];
  readonly onChange?: (nextValue: string) => void;
  readonly onSave?: (content: string) => void | Promise<void>;
  readonly onOpenLocation?: (location: LspLocation, meta?: AtelierEditorOpenLocationMeta) => void;
  readonly onNavigationJump?: (
    origin: { readonly path: string; readonly line: number; readonly column: number },
    target: { readonly path: string; readonly line: number; readonly column: number },
  ) => void;
  readonly onCursorChange?: (position: { readonly line: number; readonly column: number }) => void;
  /** Emits active non-empty selection range & snippet, or null when selection collapses. */
  readonly onSelectionChange?: (
    selection: {
      readonly startLine: number;
      readonly endLine: number;
      readonly text: string;
    } | null,
  ) => void;
  readonly onFindReferences?: (request: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
  }) => void;
  /** Emits client-side Monaco markers (e.g. JSON/CSS/HTML worker diagnostics) excluding backend LSP markers. */
  readonly onMarkersChange?: (markers: readonly LspDiagnostic[]) => void;
  /** Optional imperative editor action trigger (increment seq to re-trigger). */
  readonly editorActionRequest?: {
    readonly action: 'find' | 'replace' | 'format' | 'save' | 'quickFix' | 'autoFixAll';
    readonly seq: number;
  };
  /** Optional workbench command bridge invoked by Vim/Nvim Ex commands and leader mappings. */
  readonly onVimCommand?: (command: AtelierEditorVimCommand) => void;
  /** Keep the underlying Monaco ITextModel alive on unmount so split panes can share it safely. Defaults to true. */
  readonly keepCurrentModel?: boolean;
  /** Per-pane view-state cache key (e.g. `${groupId}::${filePath}`) for independent scroll, cursor, and fold state. */
  readonly viewStateKey?: string;
  /** Invoked when this editor pane receives text or widget focus. */
  readonly onFocus?: () => void;
  /** Emits the topmost visible 1-based line number when the editor scrolls vertically. */
  readonly onScrollLineChange?: (topLine: number) => void;
  /** Optional imperative vertical scroll request to align a source line at the top of the viewport. */
  readonly scrollToLineRequest?: { readonly line: number; readonly seq: number };
  /** Controlled inline AI fix diff preview overlay rendered inside the host editor. */
  readonly inlineDiffPreview?: AtelierInlineDiffPreview | null;
  readonly onAcceptInlineDiff?: () => void;
  readonly onRejectInlineDiff?: () => void;
  readonly onRefineInlineDiff?: (instruction: string) => void;
  readonly onRegenerateInlineDiff?: () => void;
  readonly onEscalateInlineDiff?: () => void;
  /** Optional clipboard image paste handler (e.g. Markdown image paste into workspace assets). */
  readonly onPasteImage?: (file: {
    readonly name: string;
    readonly mimeType: string;
    readonly dataBase64: string;
  }) => Promise<{ readonly markdownPath: string; readonly alt?: string } | null>;
}

export interface AtelierInlineDiffPreview {
  readonly range: LspRange;
  readonly previewBefore: string;
  readonly previewAfter: string;
  readonly edits: readonly LspTextEdit[];
  readonly documentVersion: number;
  readonly refineRound: 0 | 1;
  readonly conflict: boolean;
  readonly steps: readonly AstFixStep[];
  readonly statusMessage?: string;
}

export interface AtelierHostSchemaViewerProps {
  readonly schema: unknown;
  readonly title?: string;
  readonly contentType?: string;
  readonly defaultExpandDepth?: number;
  readonly maxHeightClassName?: string;
  readonly className?: string;
  readonly emptyText?: string;
}

export interface AtelierHostButtonProps {
  readonly variant?: 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'link';
  readonly size?: 'xs' | 'sm' | 'default' | 'lg' | 'icon-xs' | 'icon-sm' | 'icon' | 'icon-lg';
  readonly type?: 'button' | 'submit' | 'reset';
  readonly disabled?: boolean;
  readonly className?: string;
  readonly title?: string;
  readonly 'aria-label'?: string;
  readonly 'aria-pressed'?: boolean;
  readonly onClick?: (event: unknown) => void;
  readonly children?: unknown;
}

export interface AtelierHostBadgeProps {
  readonly variant?: 'default' | 'secondary' | 'outline' | 'destructive';
  readonly className?: string;
  readonly children?: unknown;
}

export interface AtelierHostInputProps {
  readonly value?: string;
  readonly defaultValue?: string;
  readonly placeholder?: string;
  readonly type?: string;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  readonly spellCheck?: boolean;
  readonly className?: string;
  readonly 'aria-label'?: string;
  readonly onChange?: (event: { target: { value: string } }) => void;
  readonly onKeyDown?: (event: { key: string; preventDefault(): void }) => void;
}

export interface AtelierHostSwitchProps {
  readonly checked?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly 'aria-label'?: string;
  readonly onCheckedChange?: (checked: boolean) => void;
}

export interface AtelierHostTooltipProps {
  readonly content?: unknown;
  readonly side?: 'top' | 'right' | 'bottom' | 'left';
  readonly align?: 'start' | 'center' | 'end';
  readonly sideOffset?: number;
  readonly children: unknown;
}

export interface AtelierHostCheckboxProps {
  readonly checked?: boolean;
  readonly indeterminate?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly title?: string;
  readonly 'aria-label'?: string;
  readonly onCheckedChange?: (checked: boolean) => void;
}

export interface AtelierHostTextareaProps {
  readonly ref?: unknown;
  readonly value?: string;
  readonly defaultValue?: string;
  readonly placeholder?: string;
  readonly rows?: number;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  readonly spellCheck?: boolean;
  readonly autoComplete?: string;
  readonly autoCorrect?: string;
  readonly autoCapitalize?: string;
  readonly className?: string;
  readonly style?: Readonly<Record<string, string | number | undefined>>;
  readonly 'aria-label'?: string;
  readonly 'aria-activedescendant'?: string;
  readonly onChange?: (event: { target: { value: string } }) => void;
  readonly onKeyDown?: (event: {
    key: string;
    metaKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    preventDefault(): void;
  }) => void;
  readonly onScroll?: (event: { currentTarget: { scrollTop: number; scrollLeft: number } }) => void;
}

export interface AtelierHostFilePreviewProps {
  readonly id?: string;
  readonly name: string;
  readonly url?: string;
  readonly text?: string;
  readonly bytes?: ArrayBuffer;
  readonly size?: number;
  readonly mimeType?: string;
  readonly fileType?:
    | 'image'
    | 'svg'
    | 'video'
    | 'audio'
    | 'pdf'
    | 'docx'
    | 'pptx'
    | 'rtf'
    | 'epub'
    | 'zip'
    | 'xlsx'
    | 'xls'
    | 'markdown'
    | 'csv'
    | 'code'
    | 'text';
  readonly className?: string;
  /** Hide built-in Preview/Source toggle bar (e.g. when embedded inside Code Explorer IDE). */
  readonly hideViewModeToggle?: boolean;
  /** Annotate rendered Markdown block elements with data-source-line for split scroll sync. */
  readonly sourceLineMap?: boolean;
  /** Intercept Markdown link clicks (e.g. open relative workspace files in Code Explorer). */
  readonly onLinkClick?: (url: string) => void;
  /** Resolve relative Markdown image paths into safe same-origin raw file URLs. */
  readonly resolveImageSrc?: (src: string) => string | undefined;
  readonly onError?: (error: { readonly code?: string; readonly message: string }) => void;
}

export interface AtelierFileViewerRenderProps {
  readonly filePath: string;
  readonly fileName: string;
  readonly projectId: string | null;
  readonly rawUrl: string | null;
  readonly mimeType?: string;
  readonly sizeBytes?: number;
  readonly content?: string;
  /** For editableText viewers only. Replaces the current draft if its base still matches. */
  readonly replaceDraft?: (expected: string, next: string) => boolean;
  readonly base64Content?: string;
  readonly replaceBinaryDraft?: (expectedBase64: string, nextBase64: string) => boolean;
  readonly registerFlush?: (flush: () => Promise<boolean>) => () => void;
  readonly markDirty?: () => void;
  readonly save?: () => Promise<boolean>;
  readonly onReload?: () => void;
}

export interface AtelierFileViewerRegistration {
  readonly id: string;
  readonly label: string;
  readonly extensions?: readonly string[];
  /** Open matched text files in this editor by default, subject to user preference. */
  readonly editableText?: true;
  readonly binary?: 'readonly' | 'editable';
  readonly priority?: number;
  readonly match?: (filePath: string) => boolean;
  readonly render: (props: AtelierFileViewerRenderProps) => unknown;
}

export interface AtelierRegisteredFileViewer {
  readonly editableText?: true;
  readonly binary?: 'readonly' | 'editable';
  readonly id: string;
  readonly pluginId: string;
  readonly label: string;
  readonly priority: number;
  readonly render: (props: AtelierFileViewerRenderProps) => unknown;
}

export interface AtelierHostSplitPaneItem {
  readonly id: string;
  /** Percentage size in [0, 100]. */
  readonly defaultSize?: number;
  /** Minimum percentage size in [0, 100]. Defaults to 15. */
  readonly minSize?: number;
  readonly content: unknown;
}

export interface AtelierHostSplitPaneProps {
  readonly orientation: 'horizontal' | 'vertical';
  readonly panes: readonly AtelierHostSplitPaneItem[];
  readonly className?: string;
  /** Called after user-driven resize finishes with percentage sizes aligned to `panes`. */
  readonly onLayoutChanged?: (sizes: readonly number[]) => void;
}

export interface AtelierHostLogStreamStep {
  readonly id: string;
  readonly index: number;
  readonly total: number;
  readonly label: string;
  readonly command?: string;
  readonly status: 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped' | 'cancelled';
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly durationMs?: number;
  readonly exitCode?: number;
  readonly timedOut?: boolean;
  readonly startOffset: number;
  readonly endOffset?: number;
}

export interface AtelierHostLogStreamViewerProps {
  readonly text: string;
  readonly status?: 'running' | 'succeeded' | 'failed' | 'cancelled';
  readonly title?: string;
  readonly steps?: readonly AtelierHostLogStreamStep[];
  readonly activeStepIndex?: number;
  readonly truncated?: boolean;
  readonly isLoading?: boolean;
  readonly error?: string | null;
  readonly variant?: 'compact' | 'full';
  readonly maxCompactLines?: number;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly downloadUrl?: string;
  readonly onCancel?: () => void;
  readonly isCancelling?: boolean;
  readonly onExpand?: () => void;
  readonly onRetry?: () => void;
  readonly className?: string;
}

export interface AtelierHostUiPrimitives {
  readonly RuleReview?: (props: RuleReviewProps) => unknown;
  readonly DiffBlock: (props: AtelierHostDiffBlockProps) => unknown;
  readonly CodeViewer: (props: AtelierHostCodeViewerProps) => unknown;
  readonly CodeEditor: (props: AtelierHostCodeEditorProps) => unknown;
  readonly SchemaViewer: (props: AtelierHostSchemaViewerProps) => unknown;
  readonly FilePreview: (props: AtelierHostFilePreviewProps) => unknown;
  readonly LogStreamViewer: (props: AtelierHostLogStreamViewerProps) => unknown;
  readonly Button: (props: AtelierHostButtonProps) => unknown;
  readonly Badge: (props: AtelierHostBadgeProps) => unknown;
  readonly Input: (props: AtelierHostInputProps) => unknown;
  readonly Switch: (props: AtelierHostSwitchProps) => unknown;
  readonly Checkbox: (props: AtelierHostCheckboxProps) => unknown;
  readonly Textarea: (props: AtelierHostTextareaProps) => unknown;
  readonly Tooltip: (props: AtelierHostTooltipProps) => unknown;
  readonly SplitPane: (props: AtelierHostSplitPaneProps) => unknown;
}
