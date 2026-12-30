/**
 * @file 提供 Monaco 编辑器的 Git 合并冲突 CodeLens 与区块装饰扩展。
 * @implementation 复用 @shared/git/conflict-parser 的纯解析与块替换函数，通过 createDecorationsCollection 渲染 current/ancestor/incoming 高亮，并以 executeEdits 保持原生 Undo 支持。
 * @updated 2026-12-29T21:15:00-06:00
 */
import {
  parseConflictDocument,
  resolveConflictBlock,
  type GitConflictBlock,
  type GitConflictResolutionChoice,
} from '@shared/git/conflict-parser';

export interface GitConflictRange {
  readonly startLineNumber: number;
  readonly startColumn: number;
  readonly endLineNumber: number;
  readonly endColumn: number;
}

export interface GitConflictCommandIds {
  readonly acceptCurrent: string;
  readonly acceptIncoming: string;
  readonly acceptBoth: string;
  readonly compare: string;
}

export interface GitConflictActionLabels {
  readonly acceptCurrent?: string;
  readonly acceptIncoming?: string;
  readonly acceptBoth?: string;
  readonly compare?: string;
}

export interface GitConflictCodeLens {
  readonly range: GitConflictRange;
  readonly command: {
    readonly id: string;
    readonly title: string;
    readonly arguments: readonly [GitConflictBlock];
  };
}

export interface GitConflictDecorationOptions {
  readonly range: GitConflictRange;
  readonly options: {
    readonly isWholeLine: true;
    readonly className: 'git-conflict-current' | 'git-conflict-ancestor' | 'git-conflict-incoming';
  };
}

interface DisposableLike {
  dispose(): void;
}

interface DecorationsCollectionLike {
  set(decorations: readonly GitConflictDecorationOptions[]): void;
  clear(): void;
}

interface ConflictTextModelLike {
  readonly uri: { toString(): string };
  getValue(): string;
  getLanguageId(): string;
  getFullModelRange?(): GitConflictRange;
  onDidChangeContent?(listener: () => void): DisposableLike;
  isDisposed?(): boolean;
}

export interface GitConflictCodeLensEditorLike {
  onDidChangeModel?(listener: () => void): DisposableLike;
  getModel(): ConflictTextModelLike | null;
  createDecorationsCollection(
    decorations?: readonly GitConflictDecorationOptions[],
  ): DecorationsCollectionLike;
  executeEdits(
    source: string | null | undefined,
    edits: readonly {
      readonly range: GitConflictRange;
      readonly text: string;
      readonly forceMoveMarkers?: boolean;
    }[],
  ): boolean;
}

export interface GitConflictCodeLensMonacoLike {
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
        provideCodeLenses(model: { readonly uri: { toString(): string } }): {
          readonly lenses: readonly GitConflictCodeLens[];
          readonly dispose: () => void;
        } | null;
        resolveCodeLens?(_model: unknown, codeLens: GitConflictCodeLens): GitConflictCodeLens;
      },
    ): DisposableLike;
  };
}

export interface GitConflictCodeLensCallbacks {
  readonly labels?: GitConflictActionLabels;
  readonly onCompareBlock?: (block: GitConflictBlock) => void;
  readonly onResolved?: (
    block: GitConflictBlock,
    choice: GitConflictResolutionChoice,
    nextContent: string,
  ) => void;
}

let nextConflictAttachmentId = 0;

function singleLineAnchor(lineNumber: number): GitConflictRange {
  return {
    startLineNumber: lineNumber,
    startColumn: 1,
    endLineNumber: lineNumber,
    endColumn: 1,
  };
}

function fullLineSpan(startLineNumber: number, endLineNumber: number): GitConflictRange {
  return {
    startLineNumber,
    startColumn: 1,
    endLineNumber,
    endColumn: 1,
  };
}

function computeFullModelRange(text: string): GitConflictRange {
  const lines = text.split('\n');
  const rawLast = lines[lines.length - 1] ?? '';
  const lastLine = rawLast.endsWith('\r') ? rawLast.slice(0, -1) : rawLast;
  return {
    startLineNumber: 1,
    startColumn: 1,
    endLineNumber: lines.length,
    endColumn: lastLine.length + 1,
  };
}

function isConflictBlock(value: unknown): value is GitConflictBlock {
  return (
    typeof value === 'object' &&
    value !== null &&
    'index' in value &&
    typeof value.index === 'number' &&
    'startLine' in value &&
    typeof value.startLine === 'number' &&
    'endLine' in value &&
    typeof value.endLine === 'number'
  );
}

export function buildConflictCodeLenses(
  blocks: readonly GitConflictBlock[],
  commandIds: GitConflictCommandIds,
  labels?: GitConflictActionLabels,
): GitConflictCodeLens[] {
  const currentTitle = labels?.acceptCurrent ?? 'Accept Current';
  const incomingTitle = labels?.acceptIncoming ?? 'Accept Incoming';
  const bothTitle = labels?.acceptBoth ?? 'Accept Both';
  const compareTitle = labels?.compare ?? 'Compare';
  const lenses: GitConflictCodeLens[] = [];

  for (const block of blocks) {
    const range = singleLineAnchor(block.startLine);
    lenses.push(
      {
        range,
        command: { id: commandIds.acceptCurrent, title: currentTitle, arguments: [block] },
      },
      {
        range,
        command: { id: commandIds.acceptIncoming, title: incomingTitle, arguments: [block] },
      },
      {
        range,
        command: { id: commandIds.acceptBoth, title: bothTitle, arguments: [block] },
      },
      {
        range,
        command: { id: commandIds.compare, title: compareTitle, arguments: [block] },
      },
    );
  }

  return lenses;
}

export function buildConflictDecorations(
  blocks: readonly GitConflictBlock[],
): GitConflictDecorationOptions[] {
  const decorations: GitConflictDecorationOptions[] = [];

  for (const block of blocks) {
    const currentEnd = (block.baseLine ?? block.separatorLine) - 1;
    decorations.push({
      range: fullLineSpan(block.startLine, Math.max(block.startLine, currentEnd)),
      options: { isWholeLine: true, className: 'git-conflict-current' },
    });

    if (block.baseLine !== undefined) {
      decorations.push({
        range: fullLineSpan(block.baseLine, Math.max(block.baseLine, block.separatorLine - 1)),
        options: { isWholeLine: true, className: 'git-conflict-ancestor' },
      });
    }

    decorations.push({
      range: fullLineSpan(block.separatorLine, Math.max(block.separatorLine, block.endLine)),
      options: { isWholeLine: true, className: 'git-conflict-incoming' },
    });
  }

  return decorations;
}

export function attachMonacoGitConflictCodeLens(
  editor: GitConflictCodeLensEditorLike,
  monaco: GitConflictCodeLensMonacoLike,
  callbacks: GitConflictCodeLensCallbacks = {},
): DisposableLike {
  const instanceId = ++nextConflictAttachmentId;
  const disposables: DisposableLike[] = [];
  let disposed = false;

  const commandIds: GitConflictCommandIds = {
    acceptCurrent: `atelier.gitConflict.acceptCurrent.${instanceId}`,
    acceptIncoming: `atelier.gitConflict.acceptIncoming.${instanceId}`,
    acceptBoth: `atelier.gitConflict.acceptBoth.${instanceId}`,
    compare: `atelier.gitConflict.compare.${instanceId}`,
  };

  const model = editor.getModel();
  const decorations = editor.createDecorationsCollection(
    model && !model.isDisposed?.()
      ? buildConflictDecorations(parseConflictDocument(model.getValue()).blocks)
      : [],
  );

  const syncDecorations = () => {
    if (disposed) return;
    const active = editor.getModel();
    if (!active || active.isDisposed?.()) {
      decorations.set([]);
      return;
    }
    const { blocks } = parseConflictDocument(active.getValue());
    decorations.set(buildConflictDecorations(blocks));
  };

  const applyChoice = (block: GitConflictBlock, choice: GitConflictResolutionChoice) => {
    if (disposed) return;
    const active = editor.getModel();
    if (!active || active.isDisposed?.()) return;
    const currentValue = active.getValue();
    const nextValue = resolveConflictBlock(currentValue, block.index, choice);
    if (nextValue === currentValue) return;
    const fullRange = active.getFullModelRange?.() ?? computeFullModelRange(currentValue);
    const applied = editor.executeEdits('atelier.gitConflict', [
      { range: fullRange, text: nextValue, forceMoveMarkers: true },
    ]);
    if (applied) {
      callbacks.onResolved?.(block, choice, nextValue);
    }
  };

  disposables.push(
    monaco.editor.registerCommand(commandIds.acceptCurrent, (_accessor, arg) => {
      if (!disposed && isConflictBlock(arg)) applyChoice(arg, 'current');
    }),
    monaco.editor.registerCommand(commandIds.acceptIncoming, (_accessor, arg) => {
      if (!disposed && isConflictBlock(arg)) applyChoice(arg, 'incoming');
    }),
    monaco.editor.registerCommand(commandIds.acceptBoth, (_accessor, arg) => {
      if (!disposed && isConflictBlock(arg)) applyChoice(arg, 'both');
    }),
    monaco.editor.registerCommand(commandIds.compare, (_accessor, arg) => {
      if (!disposed && isConflictBlock(arg)) callbacks.onCompareBlock?.(arg);
    }),
  );

  let modelContentSub: DisposableLike | null = null;
  const bindModelContent = () => {
    modelContentSub?.dispose();
    modelContentSub = null;
    const current = editor.getModel();
    if (current?.onDidChangeContent) {
      modelContentSub = current.onDidChangeContent(syncDecorations);
    }
  };
  bindModelContent();
  if (editor.onDidChangeModel) {
    disposables.push(
      editor.onDidChangeModel(() => {
        if (disposed) return;
        bindModelContent();
        syncDecorations();
      }),
    );
  }
  disposables.push({
    dispose() {
      modelContentSub?.dispose();
      modelContentSub = null;
    },
  });

  const languageId = model?.getLanguageId() || 'plaintext';
  disposables.push(
    monaco.languages.registerCodeLensProvider(languageId, {
      provideCodeLenses(requestedModel) {
        if (disposed) return null;
        const active = editor.getModel();
        if (!active || active.isDisposed?.()) return null;
        if (requestedModel.uri.toString() !== active.uri.toString()) return null;
        const { blocks } = parseConflictDocument(active.getValue());
        return {
          lenses: buildConflictCodeLenses(blocks, commandIds, callbacks.labels),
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
      decorations.clear();
      for (const disposable of disposables) {
        disposable.dispose();
      }
      disposables.length = 0;
    },
  };
}
