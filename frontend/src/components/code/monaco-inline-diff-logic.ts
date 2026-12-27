/**
 * @file 提供 Monaco 行内 AI 修复的纯逻辑：行内 Diff 计算与带 versionId 保护的单次 Undo Stop 原子写入。
 * @implementation 使用 diff 包计算行级增删上下文，并在写入前校验 documentVersion 与 conflict 标记，防止覆盖用户后续编辑。
 * @updated 2026-12-27T10:28:00-08:00
 */
import { diffLines } from 'diff';
import type { LspTextEdit } from '#shared/lsp/types.js';
import type { AtelierInlineDiffPreview } from '#shared/plugins/host-sdk/ui-primitives.js';

export interface InlineDiffEditOperation {
  readonly range: {
    readonly startLineNumber: number;
    readonly startColumn: number;
    readonly endLineNumber: number;
    readonly endColumn: number;
  };
  readonly text: string;
  readonly forceMoveMarkers?: boolean;
}

export interface InlineDiffModelLike {
  isDisposed(): boolean;
  getVersionId(): number;
}

export interface InlineDiffEditorLike {
  getModel(): InlineDiffModelLike | null;
  pushUndoStop(): void;
  executeEdits(source: string | null, edits: InlineDiffEditOperation[]): boolean;
}

export interface InlineDiffLine {
  readonly kind: 'added' | 'removed' | 'context';
  readonly text: string;
}

export interface ApplyInlineDiffResult {
  readonly status: 'applied' | 'conflict' | 'noop';
  readonly appliedCount: number;
}

export function computeInlineDiffLines(
  previewBefore: string,
  previewAfter: string,
): readonly InlineDiffLine[] {
  const parts = diffLines(previewBefore, previewAfter);
  const lines: InlineDiffLine[] = [];
  for (const part of parts) {
    const kind: InlineDiffLine['kind'] = part.added
      ? 'added'
      : part.removed
        ? 'removed'
        : 'context';
    const rawLines = part.value.replace(/\r?\n$/u, '').split(/\r?\n/u);
    for (const line of rawLines) {
      lines.push({ kind, text: line });
    }
  }
  return lines;
}

function toMonacoInlineEdit(edit: LspTextEdit): InlineDiffEditOperation {
  const startLineNumber = Math.max(1, edit.range.line);
  const startColumn = Math.max(1, edit.range.column);
  const endLineNumber = Math.max(startLineNumber, edit.range.endLine);
  const endColumn =
    endLineNumber === startLineNumber
      ? Math.max(startColumn, edit.range.endColumn)
      : Math.max(1, edit.range.endColumn);
  return {
    range: { startLineNumber, startColumn, endLineNumber, endColumn },
    text: edit.newText,
    forceMoveMarkers: true,
  };
}

export function applyInlineDiffEdits(
  editor: InlineDiffEditorLike | null,
  preview: Pick<AtelierInlineDiffPreview, 'documentVersion' | 'edits' | 'conflict'>,
): ApplyInlineDiffResult {
  if (!editor || preview.edits.length === 0) {
    return { status: 'noop', appliedCount: 0 };
  }
  const model = editor.getModel();
  if (!model || model.isDisposed()) {
    return { status: 'noop', appliedCount: 0 };
  }
  if (preview.conflict || model.getVersionId() !== preview.documentVersion) {
    return { status: 'conflict', appliedCount: 0 };
  }
  const ops = preview.edits.map(toMonacoInlineEdit);
  editor.pushUndoStop();
  const applied = editor.executeEdits('atelier.ast-fix', ops);
  editor.pushUndoStop();
  return {
    status: applied ? 'applied' : 'noop',
    appliedCount: applied ? ops.length : 0,
  };
}
