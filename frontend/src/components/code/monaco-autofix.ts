/**
 * @file 当前文件全部自动修复（Auto Fix All）与保存时自动修复纯逻辑引擎。
 * @implementation 支持按需请求 `source.addMissingImports` / `source.fixAll`，并保留非重叠 preferred `quickfix` 兜底、可配置超时静默降级、版本过期保护与单次 undo stop 原子应用。
 * @updated 2026-12-30T05:25:00-08:00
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
    signal?: AbortSignal,
  ) => Promise<unknown>;
}

export interface AutoFixAllTarget {
  readonly projectId: string;
  readonly filePath: string;
  readonly editor: AutoFixEditorLike;
  readonly model: AutoFixModelLike;
  readonly signal?: AbortSignal;
  /** CodeAction kinds to request (default: `['source.fixAll']`). */
  readonly kinds?: readonly string[];
  /** Whether to fall back to non-overlapping preferred `quickfix` actions when source actions return none (default: `true`). */
  readonly includeQuickFixFallback?: boolean;
  /** Optional hard timeout budget in ms; degrades silently to `{ status: 'timeout', appliedCount: 0 }`. */
  readonly timeoutMs?: number;
  /** Edit source identifier passed to `editor.executeEdits` (default: `'atelier.autoFixAll'`). */
  readonly editSource?: string;
}

export interface AutoFixAllResult {
  readonly status: 'applied' | 'noop' | 'stale' | 'timeout';
  readonly appliedCount: number;
}

const DEFAULT_SOURCE_ACTION_KINDS: readonly string[] = ['source.fixAll'];
const MAX_FALLBACK_DIAGNOSTIC_RANGES = 20;
const ABORTED_SENTINEL = Symbol('autoFixAborted');

function normalizeRelPath(path: string): string {
  return path.replace(/\\/gu, '/').replace(/^\/+/u, '');
}

function comparePos(aLine: number, aCol: number, bLine: number, bCol: number): number {
  if (aLine !== bLine) return aLine - bLine;
  return aCol - bCol;
}

function rangesOverlap(
  a: AutoFixEditOperation['range'],
  b: AutoFixEditOperation['range'],
): boolean {
  const aBeforeB = comparePos(a.endLineNumber, a.endColumn, b.startLineNumber, b.startColumn) <= 0;
  const bBeforeA = comparePos(b.endLineNumber, b.endColumn, a.startLineNumber, a.startColumn) <= 0;
  if (aBeforeB || bBeforeA) {
    // Two zero-width insertions at the exact same offset collide and should not stack blindly.
    const aEmpty = a.startLineNumber === a.endLineNumber && a.startColumn === a.endColumn;
    const bEmpty = b.startLineNumber === b.endLineNumber && b.startColumn === b.endColumn;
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

function raceWithSignal<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T | typeof ABORTED_SENTINEL> {
  if (!signal) return promise;
  if (signal.aborted) {
    // Prevent unhandled rejection if the underlying promise later rejects after abort.
    void promise.catch(() => undefined);
    return Promise.resolve(ABORTED_SENTINEL);
  }
  return new Promise<T | typeof ABORTED_SENTINEL>((resolve, reject) => {
    let settled = false;
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      resolve(ABORTED_SENTINEL);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err: unknown) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

export async function runLspAutoFixAll(
  target: AutoFixAllTarget,
  deps: AutoFixAllDependencies,
): Promise<AutoFixAllResult> {
  const {
    projectId,
    filePath,
    editor,
    model,
    signal: externalSignal,
    kinds,
    includeQuickFixFallback = true,
    timeoutMs,
    editSource = 'atelier.autoFixAll',
  } = target;

  if (model.isDisposed() || editor.getModel() !== model) {
    return { status: 'stale', appliedCount: 0 };
  }

  const effectiveKinds = kinds && kinds.length > 0 ? [...kinds] : [...DEFAULT_SOURCE_ACTION_KINDS];
  const hasTimeout = typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0;

  const internalAc = hasTimeout ? new AbortController() : null;
  let timedOut = false;
  let appliedCurrentFile = false;
  let appliedActionCount = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const onExternalAbort = (): void => {
    internalAc?.abort();
  };

  if (internalAc) {
    if (externalSignal?.aborted) {
      internalAc.abort();
    } else if (externalSignal) {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    timer = setTimeout(() => {
      timedOut = true;
      internalAc.abort();
    }, timeoutMs);
  }

  const effectiveSignal = internalAc ? internalAc.signal : externalSignal;

  const abortResult = (): AutoFixAllResult => ({
    status: timedOut ? 'timeout' : 'stale',
    appliedCount: 0,
  });

  try {
    const versionBefore = model.getVersionId();
    const flushed = await raceWithSignal(Promise.resolve(deps.flushSyncNow()), effectiveSignal);
    if (flushed === ABORTED_SENTINEL || effectiveSignal?.aborted) {
      return abortResult();
    }
    if (model.isDisposed() || editor.getModel() !== model) {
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
    const fixAllActions = await raceWithSignal(
      deps.getCodeActions(
        projectId,
        { path: filePath, range: fullDocRange, only: effectiveKinds },
        effectiveSignal,
      ),
      effectiveSignal,
    );
    if (fixAllActions === ABORTED_SENTINEL || effectiveSignal?.aborted) {
      return abortResult();
    }

    let collected = collectActionPayload(fixAllActions, normalizedTargetPath, true);

    if (collected.appliedActionCount === 0 && includeQuickFixFallback) {
      const markers = dedupeMarkerRanges(deps.getModelMarkers());
      if (markers.length > 0) {
        const quickFixBatches = await raceWithSignal(
          Promise.all(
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
                  effectiveSignal,
                )
                .catch(() => [] as readonly LspCodeAction[]),
            ),
          ),
          effectiveSignal,
        );
        if (quickFixBatches === ABORTED_SENTINEL || effectiveSignal?.aborted) {
          return abortResult();
        }
        const preferredActions = quickFixBatches
          .flat()
          .filter((act) => act.isPreferred === true && Boolean(act.edit));
        collected = collectActionPayload(preferredActions, normalizedTargetPath, false);
      }
    }

    if (timedOut) {
      return { status: 'timeout', appliedCount: 0 };
    }

    if (
      effectiveSignal?.aborted ||
      model.isDisposed() ||
      editor.getModel() !== model ||
      model.getVersionId() !== versionBefore
    ) {
      return { status: 'stale', appliedCount: 0 };
    }

    if (collected.appliedActionCount === 0) {
      return { status: 'noop', appliedCount: 0 };
    }

    appliedActionCount = collected.appliedActionCount;

    if (collected.currentFileEdits.length > 0) {
      editor.pushUndoStop();
      editor.executeEdits(editSource, collected.currentFileEdits);
      editor.pushUndoStop();
      appliedCurrentFile = true;
    }

    if (collected.closedChanges.length > 0 && !effectiveSignal?.aborted) {
      const closedResult = await raceWithSignal(
        deps.applyClosedEdits(projectId, collected.closedChanges),
        effectiveSignal,
      );
      if (closedResult === ABORTED_SENTINEL) {
        return appliedCurrentFile
          ? { status: 'applied', appliedCount: appliedActionCount }
          : abortResult();
      }
    }

    for (const cmd of collected.commands) {
      if (effectiveSignal?.aborted) {
        return appliedCurrentFile
          ? { status: 'applied', appliedCount: appliedActionCount }
          : abortResult();
      }
      const cmdResult = await raceWithSignal(
        deps.executeCommand(
          projectId,
          {
            path: filePath,
            ...(cmd.serverId ? { serverId: cmd.serverId } : {}),
            command: cmd.command,
            ...(cmd.arguments ? { arguments: [...cmd.arguments] } : {}),
          },
          effectiveSignal,
        ),
        effectiveSignal,
      );
      if (cmdResult === ABORTED_SENTINEL) {
        return appliedCurrentFile
          ? { status: 'applied', appliedCount: appliedActionCount }
          : abortResult();
      }
    }

    return {
      status: 'applied',
      appliedCount: appliedActionCount,
    };
  } catch (error) {
    if (timedOut || effectiveSignal?.aborted) {
      if (appliedCurrentFile) {
        return { status: 'applied', appliedCount: appliedActionCount };
      }
      return abortResult();
    }
    throw error;
  } finally {
    if (timer !== null) clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
