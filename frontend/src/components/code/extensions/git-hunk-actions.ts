/**
 * @file 提供面向 Git 工作台与代码编辑工作台共用的 Monaco Hunk 级操作扩展。
 * @implementation 纯函数将 Monaco Diff lineChanges 转换为统一补丁描述符，在每个 Hunk 首行注册单行 CodeLens 操作栏（Stage/Unstage/Discard），卸载时完整释放命令、提供器与监听。
 * @updated 2026-12-29T20:40:00-06:00
 */

export interface MonacoLineChangeLike {
  readonly originalStartLineNumber: number;
  readonly originalEndLineNumber: number;
  readonly modifiedStartLineNumber: number;
  readonly modifiedEndLineNumber: number;
}

export interface GitHunkPatchInput {
  readonly oldStart: number;
  readonly oldLines: number;
  readonly newStart: number;
  readonly newLines: number;
  readonly lines: readonly string[];
}

export interface GitMonacoHunkDescriptor {
  readonly id: string;
  readonly anchorLine: number;
  readonly oldStart: number;
  readonly oldLines: number;
  readonly newStart: number;
  readonly newLines: number;
  readonly patch: string;
}

export type GitHunkActionMode = 'unstaged' | 'staged';

export interface GitHunkActionLabels {
  readonly stage?: string;
  readonly unstage?: string;
  readonly discard?: string;
}

export interface GitHunkCodeLens {
  readonly range: {
    readonly startLineNumber: number;
    readonly startColumn: number;
    readonly endLineNumber: number;
    readonly endColumn: number;
  };
  readonly command: {
    readonly id: string;
    readonly title: string;
    readonly arguments: readonly [GitMonacoHunkDescriptor];
  };
}

export interface GitHunkActionCallbacks {
  readonly filePath: string;
  readonly mode: GitHunkActionMode;
  readonly onStageHunk?: (hunk: GitMonacoHunkDescriptor) => void | Promise<void>;
  readonly onUnstageHunk?: (hunk: GitMonacoHunkDescriptor) => void | Promise<void>;
  readonly onDiscardHunk?: (hunk: GitMonacoHunkDescriptor) => void | Promise<void>;
  readonly labels?: GitHunkActionLabels;
}

interface DisposableLike {
  dispose(): void;
}

interface DiffModelLike {
  readonly uri: { toString(): string };
  getValue(): string;
  getLanguageId(): string;
  isDisposed?(): boolean;
}

export interface GitHunkDiffEditorLike {
  getModel(): { readonly original: DiffModelLike; readonly modified: DiffModelLike } | null;
  getLineChanges(): readonly MonacoLineChangeLike[] | null;
  onDidUpdateDiff?(listener: () => void): DisposableLike;
}

export interface GitHunkMonacoLike {
  readonly editor: {
    registerCommand(
      id: string,
      handler: (_accessor: unknown, ...args: unknown[]) => void,
    ): DisposableLike;
  };
  readonly languages: {
    registerCodeLensProvider(
      languageSelector: string,
      provider: {
        provideCodeLenses(model: {
          readonly uri: { toString(): string };
        }): { readonly lenses: readonly GitHunkCodeLens[]; readonly dispose: () => void } | null;
        resolveCodeLens?(_model: unknown, codeLens: GitHunkCodeLens): GitHunkCodeLens;
      },
    ): DisposableLike;
  };
}

let nextHunkAttachmentId = 0;

interface NormalizedTextLines {
  readonly lines: string[];
  readonly hasTrailingNewline: boolean;
}

function splitNormalizedLines(text: string): NormalizedTextLines {
  if (text.length === 0) return { lines: [], hasTrailingNewline: true };
  const hasTrailingNewline = text.endsWith('\n');
  const rawLines = text.split('\n');
  if (hasTrailingNewline) {
    rawLines.pop();
  }
  return {
    lines: rawLines.map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line)),
    hasTrailingNewline,
  };
}

export function buildUnifiedHunkPatch(filePath: string, hunk: GitHunkPatchInput): string {
  const header = [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`,
  ];
  return [...header, ...hunk.lines].join('\n') + '\n';
}

export function buildHunkDescriptorsFromLineChanges(
  originalText: string,
  modifiedText: string,
  filePath: string,
  lineChanges: readonly MonacoLineChangeLike[],
): GitMonacoHunkDescriptor[] {
  const original = splitNormalizedLines(originalText);
  const modified = splitNormalizedLines(modifiedText);
  const descriptors: GitMonacoHunkDescriptor[] = [];

  for (const change of lineChanges) {
    const hasOriginal = change.originalEndLineNumber > 0;
    const hasModified = change.modifiedEndLineNumber > 0;

    let oldStart = change.originalStartLineNumber;
    let oldLines = 0;
    let newStart = change.modifiedStartLineNumber;
    let newLines = 0;
    const lines: string[] = [];

    if (hasOriginal) {
      oldStart = change.originalStartLineNumber;
      oldLines = Math.max(0, change.originalEndLineNumber - change.originalStartLineNumber + 1);
      for (let i = oldStart - 1; i < change.originalEndLineNumber; i += 1) {
        lines.push(`-${original.lines[i] ?? ''}`);
      }
      if (!original.hasTrailingNewline && change.originalEndLineNumber === original.lines.length) {
        lines.push('\\ No newline at end of file');
      }
    }

    if (hasModified) {
      newStart = change.modifiedStartLineNumber;
      newLines = Math.max(0, change.modifiedEndLineNumber - change.modifiedStartLineNumber + 1);
      for (let i = newStart - 1; i < change.modifiedEndLineNumber; i += 1) {
        lines.push(`+${modified.lines[i] ?? ''}`);
      }
      if (!modified.hasTrailingNewline && change.modifiedEndLineNumber === modified.lines.length) {
        lines.push('\\ No newline at end of file');
      }
    }

    if (oldLines === 0 && newLines === 0) continue;

    const anchorLine = Math.max(1, hasModified ? newStart : change.modifiedStartLineNumber);
    const patch = buildUnifiedHunkPatch(filePath, {
      oldStart,
      oldLines,
      newStart,
      newLines,
      lines,
    });
    descriptors.push({
      id: `${oldStart},${oldLines}:${newStart},${newLines}`,
      anchorLine,
      oldStart,
      oldLines,
      newStart,
      newLines,
      patch,
    });
  }

  return descriptors;
}

export function buildCodeLensesForHunks(
  hunks: readonly GitMonacoHunkDescriptor[],
  mode: GitHunkActionMode,
  commandIds: {
    readonly stageId?: string;
    readonly unstageId?: string;
    readonly discardId?: string;
  },
  labels?: GitHunkActionLabels,
): GitHunkCodeLens[] {
  const stageTitle = labels?.stage ?? 'Stage Hunk';
  const unstageTitle = labels?.unstage ?? 'Unstage Hunk';
  const discardTitle = labels?.discard ?? 'Discard Hunk';
  const lenses: GitHunkCodeLens[] = [];

  for (const hunk of hunks) {
    const range = {
      startLineNumber: hunk.anchorLine,
      startColumn: 1,
      endLineNumber: hunk.anchorLine,
      endColumn: 1,
    };
    if (mode === 'unstaged' && commandIds.stageId) {
      lenses.push({
        range,
        command: { id: commandIds.stageId, title: stageTitle, arguments: [hunk] },
      });
    }
    if (mode === 'staged' && commandIds.unstageId) {
      lenses.push({
        range,
        command: { id: commandIds.unstageId, title: unstageTitle, arguments: [hunk] },
      });
    }
    if (commandIds.discardId) {
      lenses.push({
        range,
        command: { id: commandIds.discardId, title: discardTitle, arguments: [hunk] },
      });
    }
  }

  return lenses;
}

function isHunkDescriptor(value: unknown): value is GitMonacoHunkDescriptor {
  return (
    typeof value === 'object' &&
    value !== null &&
    'patch' in value &&
    typeof value.patch === 'string' &&
    'anchorLine' in value &&
    typeof value.anchorLine === 'number'
  );
}

export function attachMonacoGitHunkActions(
  diffEditor: GitHunkDiffEditorLike,
  monaco: GitHunkMonacoLike,
  callbacks: GitHunkActionCallbacks,
): DisposableLike {
  const instanceId = ++nextHunkAttachmentId;
  const disposables: DisposableLike[] = [];
  let disposed = false;

  const commandIds: {
    stageId?: string;
    unstageId?: string;
    discardId?: string;
  } = {};

  if (callbacks.onStageHunk) {
    const id = `atelier.gitHunk.stage.${instanceId}`;
    commandIds.stageId = id;
    disposables.push(
      monaco.editor.registerCommand(id, (_accessor, arg) => {
        if (!disposed && isHunkDescriptor(arg)) {
          void callbacks.onStageHunk?.(arg);
        }
      }),
    );
  }

  if (callbacks.onUnstageHunk) {
    const id = `atelier.gitHunk.unstage.${instanceId}`;
    commandIds.unstageId = id;
    disposables.push(
      monaco.editor.registerCommand(id, (_accessor, arg) => {
        if (!disposed && isHunkDescriptor(arg)) {
          void callbacks.onUnstageHunk?.(arg);
        }
      }),
    );
  }

  if (callbacks.onDiscardHunk) {
    const id = `atelier.gitHunk.discard.${instanceId}`;
    commandIds.discardId = id;
    disposables.push(
      monaco.editor.registerCommand(id, (_accessor, arg) => {
        if (!disposed && isHunkDescriptor(arg)) {
          void callbacks.onDiscardHunk?.(arg);
        }
      }),
    );
  }

  const pair = diffEditor.getModel();
  const languageId = pair?.modified.getLanguageId() || 'plaintext';

  disposables.push(
    monaco.languages.registerCodeLensProvider(languageId, {
      provideCodeLenses(model) {
        if (disposed) return null;
        const activePair = diffEditor.getModel();
        if (!activePair) return null;
        if (activePair.original.isDisposed?.() || activePair.modified.isDisposed?.()) return null;
        if (model.uri.toString() !== activePair.modified.uri.toString()) return null;

        const changes = diffEditor.getLineChanges();
        if (!changes || changes.length === 0) {
          return { lenses: [], dispose: () => {} };
        }
        const hunks = buildHunkDescriptorsFromLineChanges(
          activePair.original.getValue(),
          activePair.modified.getValue(),
          callbacks.filePath,
          changes,
        );
        return {
          lenses: buildCodeLensesForHunks(hunks, callbacks.mode, commandIds, callbacks.labels),
          dispose: () => {},
        };
      },
      resolveCodeLens(_model, codeLens) {
        return codeLens;
      },
    }),
  );

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const disposable of disposables) {
        disposable.dispose();
      }
      disposables.length = 0;
    },
  };
}
