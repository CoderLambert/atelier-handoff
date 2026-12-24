/**
 * @file 当前文件全部自动修复（Auto Fix All）纯逻辑引擎。
 * @implementation 优先向后端 LSP 请求整文件 `source.fixAll`；若服务端未提供，则回退遍历当前文件诊断标记并收集非重叠的 preferred `quickfix` 编辑，单次 undo stop 原子应用并支持版本过期保护。
 * @updated 2026-12-23T17:16:00-08:00
 */
import type {
  LspCodeAction,
  LspCodeActionRequest,
  LspExecuteCommandRequest,
  LspTextEdit,
  LspWorkspaceFileEdit,
} from '@shared/lsp/types';

export interface AutoFixMarkerRange {
  readonly startLineNumber: number;
  readonly startColumn: number;
  readonly endLineNumber: number;
  readonly endColumn: number;
}

export interface AutoFixModelLike {
  readonly uri: { toString(): string };
  isDisposed(): boolean;
  getVersionId(): number;
  getLineCount(): number;
  getLineMaxColumn(lineNumber: number): number;
}

export interface AutoFixEditOperation {
  readonly range: {
    readonly startLineNumber: number;
    readonly startColumn: number;
    readonly endLineNumber: number;
    readonly endColumn: number;
  };
  readonly text: string;
  readonly forceMoveMarkers?: boolean;
}

export interface AutoFixEditorLike {
  getModel(): AutoFixModelLike | null;
  pushUndoStop(): void;
  executeEdits(source: string, edits: AutoFixEditOperation[]): boolean;
}

export interface AutoFixAllDependencies {
  readonly flushSyncNow: () => Promise<void>;
  readonly getModelMarkers: () => readonly AutoFixMarkerRange[];
  readonly getCodeActions: (
    projectId: string,
    request: LspCodeActionRequest,
    signal?: AbortSignal,
  ) => Promise<readonly LspCodeAction[]>;
  readonly applyClosedEdits: (
    projectId: string,
    changes: readonly LspWorkspaceFileEdit[],
  ) => Promise<void>;
  readonly executeCommand: (
    projectId: string,
    request: LspExecuteCommandRequest,
  ) => Promise<unknown>;
}

export interface AutoFixAllTarget {
  readonly projectId: string;
  readonly filePath: string;
  readonly editor: AutoFixEditorLike;
  readonly model: AutoFixModelLike;
  readonly signal?: AbortSignal;
}

export interface AutoFixAllResult {
  readonly status: 'applied' | 'noop' | 'stale';
  readonly appliedCount: number;
}

const MAX_FALLBACK_DIAGNOSTIC_RANGES = 20;

function normalizeRelPath(path: string): string {
  return path.replace(/\\/gu, '/').replace(/^\/+/u, '');
}

function comparePos(aLine: number, aCol: number, bLine: number, bCol: number): number {
  if (aLine !== bLine) return aLine - bLine;
  return aCol - bCol;
}

function rangesOverlap(a: AutoFixEditOperation['range'], b: AutoFixEditOperation['range']): boolean {
  const aBeforeB = comparePos(a.endLineNumber, a.endColumn, b.startLineNumber, b.startColumn) <= 0;
  const bBeforeA = comparePos(b.endLineNumber, b.endColumn, a.startLineNumber, a.startColumn) <= 0;
  if (aBeforeB || bBeforeA) {
    // Two zero-width insertions at the exact same offset collide and should not stack blindly.
    const aEmpty =
      a.startLineNumber === a.endLineNumber && a.startColumn === a.endColumn;
    const bEmpty =
      b.startLineNumber === b.endLineNumber && b.startColumn === b.endColumn;
    if (
      aEmpty &&
      bEmpty &&
      a.startLineNumber === b.startLineNumber &&
      a.startColumn === b.startColumn
    ) {
      return true;
    }
    return false;
  }
  return true;
}

function toMonacoEdit(edit: LspTextEdit): AutoFixEditOperation {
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

function collectActionPayload(
  actions: readonly LspCodeAction[],
  normalizedTargetPath: string,
  allowClosedAndCommands: boolean,
): {
  readonly currentFileEdits: AutoFixEditOperation[];
  readonly closedChanges: LspWorkspaceFileEdit[];
  readonly commands: Array<{
    readonly serverId?: string;
    readonly command: string;
    readonly arguments?: readonly unknown[];
  }>;
  readonly appliedActionCount: number;
} {
  const currentFileEdits: AutoFixEditOperation[] = [];
  const closedChanges: LspWorkspaceFileEdit[] = [];
  const commands: Array<{
    readonly serverId?: string;
    readonly command: string;
    readonly arguments?: readonly unknown[];
  }> = [];
  let appliedActionCount = 0;

  for (const act of actions) {
    const candidateEdits: AutoFixEditOperation[] = [];
    const candidateClosed: LspWorkspaceFileEdit[] = [];

    if (act.edit) {
      for (const fileEdit of act.edit.changes) {
        if (normalizeRelPath(fileEdit.path) === normalizedTargetPath) {
          for (const te of fileEdit.edits) {
            candidateEdits.push(toMonacoEdit(te));
          }
        } else if (allowClosedAndCommands && fileEdit.edits.length > 0) {
          candidateClosed.push(fileEdit);
        }
      }
    }

    const hasCollision = candidateEdits.some((cand) =>
      currentFileEdits.some((existing) => rangesOverlap(existing.range, cand.range)),
    );
    if (hasCollision) continue;

    const hasCommand = allowClosedAndCommands && Boolean(act.command?.command);
    if (candidateEdits.length === 0 && candidateClosed.length === 0 && !hasCommand) {
      continue;
    }

    currentFileEdits.push(...candidateEdits);
    closedChanges.push(...candidateClosed);
    if (hasCommand && act.command) {
      commands.push({
        ...(act.serverId ? { serverId: act.serverId } : {}),
        command: act.command.command,
        ...(act.command.arguments ? { arguments: act.command.arguments } : {}),
      });
    }
    appliedActionCount += 1;
  }

  return { currentFileEdits, closedChanges, commands, appliedActionCount };
}

function dedupeMarkerRanges(markers: readonly AutoFixMarkerRange[]): AutoFixMarkerRange[] {
  const seen = new Set<string>();
  const unique: AutoFixMarkerRange[] = [];
  for (const marker of markers) {
    const key = `${marker.startLineNumber}:${marker.startColumn}-${marker.endLineNumber}:${marker.endColumn}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(marker);
    if (unique.length >= MAX_FALLBACK_DIAGNOSTIC_RANGES) break;
  }
  return unique;
}

export async function runLspAutoFixAll(
  target: AutoFixAllTarget,
  deps: AutoFixAllDependencies,
): Promise<AutoFixAllResult> {
  const { projectId, filePath, editor, model, signal } = target;
  if (model.isDisposed() || editor.getModel() !== model) {
    return { status: 'stale', appliedCount: 0 };
  }

  const versionBefore = model.getVersionId();
  await deps.flushSyncNow();
  if (signal?.aborted || model.isDisposed() || editor.getModel() !== model) {
    return { status: 'stale', appliedCount: 0 };
  }

  const lineCount = Math.max(1, model.getLineCount());
  const fullDocRange = {
    line: 1,
    column: 1,
    endLine: lineCount,
    endColumn: Math.max(1, model.getLineMaxColumn(lineCount)),
  };

  const normalizedTargetPath = normalizeRelPath(filePath);
  const fixAllActions = await deps.getCodeActions(
    projectId,
    { path: filePath, range: fullDocRange, only: ['source.fixAll'] },
    signal,
  );

  let collected = collectActionPayload(fixAllActions, normalizedTargetPath, true);

  if (collected.appliedActionCount === 0) {
    const markers = dedupeMarkerRanges(deps.getModelMarkers());
    if (markers.length > 0) {
      const quickFixBatches = await Promise.all(
        markers.map((marker) =>
          deps
            .getCodeActions(
              projectId,
              {
                path: filePath,
                range: {
                  line: Math.max(1, marker.startLineNumber),
                  column: Math.max(1, marker.startColumn),
                  endLine: Math.max(marker.startLineNumber, marker.endLineNumber),
                  endColumn: Math.max(1, marker.endColumn),
                },
                only: ['quickfix'],
              },
              signal,
            )
            .catch(() => [] as readonly LspCodeAction[]),
        ),
      );
      const preferredActions = quickFixBatches
        .flat()
        .filter((act) => act.isPreferred === true && Boolean(act.edit));
      collected = collectActionPayload(preferredActions, normalizedTargetPath, false);
    }
  }

  if (
    signal?.aborted ||
    model.isDisposed() ||
    editor.getModel() !== model ||
    model.getVersionId() !== versionBefore
  ) {
    return { status: 'stale', appliedCount: 0 };
  }

  if (collected.appliedActionCount === 0) {
    return { status: 'noop', appliedCount: 0 };
  }

  if (collected.currentFileEdits.length > 0) {
    editor.pushUndoStop();
    editor.executeEdits('atelier.autoFixAll', collected.currentFileEdits);
    editor.pushUndoStop();
  }

  if (collected.closedChanges.length > 0) {
    await deps.applyClosedEdits(projectId, collected.closedChanges);
  }

  for (const cmd of collected.commands) {
    await deps.executeCommand(projectId, {
      path: filePath,
      ...(cmd.serverId ? { serverId: cmd.serverId } : {}),
      command: cmd.command,
      ...(cmd.arguments ? { arguments: [...cmd.arguments] } : {}),
    });
  }

  return {
    status: 'applied',
    appliedCount: collected.appliedActionCount,
  };
}
