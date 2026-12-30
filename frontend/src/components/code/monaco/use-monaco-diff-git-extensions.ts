/**
 * @file 为 Monaco Diff 编辑器挂载与清理 Git 扩展（Hunk 操作、冲突 CodeLens、Blame 边栏、Ask AI）。
 * @implementation 通过显式结构适配器桥接 Monaco 实例与各扩展轻量接口，零双重类型断言，按扩展维度独立管理生命周期并在卸载或模型切换时完整释放。
 * @updated 2026-12-29T21:55:00-06:00
 */
import { useEffect, useRef } from 'react';
import type * as Monaco from 'monaco-editor';
import type { GitFileBlameBlock } from '@shared/git/git-workbench';
import {
  attachMonacoGitAskAi,
  type GitAskAiEditorLike,
  type GitAskAiSelectionPayload,
} from '../extensions/git-ask-ai';
import {
  attachMonacoGitBlameGutter,
  type BlameGutterOptions,
} from '../extensions/git-blame-gutter';
import {
  attachMonacoGitConflictCodeLens,
  type GitConflictCodeLensCallbacks,
  type GitConflictCodeLensEditorLike,
  type GitConflictCodeLensMonacoLike,
} from '../extensions/git-conflict-codelens';
import {
  attachMonacoGitHunkActions,
  type GitHunkActionLabels,
  type GitHunkActionMode,
  type GitHunkDiffEditorLike,
  type GitHunkMonacoLike,
  type GitMonacoHunkDescriptor,
} from '../extensions/git-hunk-actions';
import type { PrunedMonaco } from './monaco-runtime';

export interface MonacoDiffGitHunkOpsConfig {
  readonly mode: GitHunkActionMode;
  readonly onStageHunk?: (hunk: GitMonacoHunkDescriptor) => void | Promise<void>;
  readonly onUnstageHunk?: (hunk: GitMonacoHunkDescriptor) => void | Promise<void>;
  readonly onDiscardHunk?: (hunk: GitMonacoHunkDescriptor) => void | Promise<void>;
  readonly labels?: GitHunkActionLabels;
}

export interface MonacoDiffGitExtensionsConfig {
  readonly filePath?: string;
  readonly hunkOps?: MonacoDiffGitHunkOpsConfig;
  readonly conflictResolve?: GitConflictCodeLensCallbacks;
  readonly blameLines?: readonly GitFileBlameBlock[];
  readonly blameOptions?: BlameGutterOptions;
  readonly onAskAi?: (payload: GitAskAiSelectionPayload) => void | Promise<void>;
  readonly askAiLabel?: string;
}

function adaptHunkDiffEditor(
  diffEditor: Monaco.editor.IStandaloneDiffEditor,
): GitHunkDiffEditorLike {
  return {
    getModel: () => {
      const model = diffEditor.getModel();
      if (!model) return null;
      return {
        original: {
          uri: model.original.uri,
          getValue: () => model.original.getValue(),
          getLanguageId: () => model.original.getLanguageId(),
          isDisposed: () => model.original.isDisposed(),
        },
        modified: {
          uri: model.modified.uri,
          getValue: () => model.modified.getValue(),
          getLanguageId: () => model.modified.getLanguageId(),
          isDisposed: () => model.modified.isDisposed(),
        },
      };
    },
    getLineChanges: () => diffEditor.getLineChanges(),
    onDidUpdateDiff: (listener) => diffEditor.onDidUpdateDiff(listener),
  };
}

function adaptHunkMonaco(monaco: PrunedMonaco): GitHunkMonacoLike {
  return {
    languages: {
      registerCodeLensProvider: (language, provider) =>
        monaco.languages.registerCodeLensProvider(language, {
          provideCodeLenses: (model) => {
            const list = provider.provideCodeLenses({ uri: model.uri });
            if (!list) return null;
            return {
              lenses: list.lenses.map((lens) => ({
                range: lens.range,
                command: {
                  id: lens.command.id,
                  title: lens.command.title,
                  arguments: [...lens.command.arguments],
                },
              })),
              dispose: list.dispose,
            };
          },
          resolveCodeLens: (_model, codeLens) => codeLens,
        }),
    },
    editor: {
      registerCommand: (id, handler) => monaco.editor.registerCommand(id, handler),
    },
  };
}

function adaptConflictEditor(
  editor: Monaco.editor.IStandaloneCodeEditor,
): GitConflictCodeLensEditorLike {
  return {
    getModel: () => {
      const model = editor.getModel();
      return model
        ? {
            uri: model.uri,
            getLanguageId: () => model.getLanguageId(),
            getValue: () => model.getValue(),
            getLineCount: () => model.getLineCount(),
            getLineMaxColumn: (lineNumber: number) => model.getLineMaxColumn(lineNumber),
            onDidChangeContent: (listener) => model.onDidChangeContent(listener),
          }
        : null;
    },
    onDidChangeModel: (listener) => editor.onDidChangeModel(listener),
    createDecorationsCollection: (decorations) => {
      const collection = editor.createDecorationsCollection(
        decorations ? decorations.map((d) => ({ range: d.range, options: d.options })) : [],
      );
      return {
        set: (next) => collection.set(next.map((d) => ({ range: d.range, options: d.options }))),
        clear: () => collection.clear(),
      };
    },
    executeEdits: (source, edits) =>
      editor.executeEdits(
        source,
        edits.map((edit) => ({
          range: edit.range,
          text: edit.text,
          forceMoveMarkers: edit.forceMoveMarkers,
        })),
      ),
  };
}

function adaptConflictMonaco(monaco: PrunedMonaco): GitConflictCodeLensMonacoLike {
  return {
    languages: {
      registerCodeLensProvider: (language, provider) =>
        monaco.languages.registerCodeLensProvider(language, {
          provideCodeLenses: (model) => {
            const list = provider.provideCodeLenses({ uri: model.uri });
            if (!list) return null;
            return {
              lenses: list.lenses.map((lens) => ({
                range: lens.range,
                command: {
                  id: lens.command.id,
                  title: lens.command.title,
                  arguments: [...lens.command.arguments],
                },
              })),
              dispose: list.dispose,
            };
          },
          resolveCodeLens: (_model, codeLens) => codeLens,
        }),
    },
    editor: {
      registerCommand: (id, handler) => monaco.editor.registerCommand(id, handler),
    },
  };
}

function adaptAskAiEditor(editor: Monaco.editor.IStandaloneCodeEditor): GitAskAiEditorLike {
  return {
    addAction: (descriptor) =>
      editor.addAction({
        id: descriptor.id,
        label: descriptor.label,
        contextMenuGroupId: descriptor.contextMenuGroupId,
        contextMenuOrder: descriptor.contextMenuOrder,
        precondition: descriptor.precondition,
        run: () => descriptor.run(),
      }),
    getSelection: () => editor.getSelection(),
    getModel: () => {
      const model = editor.getModel();
      return model
        ? {
            getLanguageId: () => model.getLanguageId(),
            getValueInRange: (selection) =>
              model.getValueInRange({
                startLineNumber: selection.startLineNumber,
                startColumn: 1,
                endLineNumber: selection.endLineNumber,
                endColumn: model.getLineMaxColumn(selection.endLineNumber),
              }),
          }
        : null;
    },
  };
}

export function useMonacoDiffGitExtensions(
  diffEditor: Monaco.editor.IStandaloneDiffEditor | null,
  monaco: PrunedMonaco | null,
  filePath: string,
  config?: MonacoDiffGitExtensionsConfig,
): void {
  const effectivePath = config?.filePath ?? filePath;

  const hunkOpsRef = useRef(config?.hunkOps);
  hunkOpsRef.current = config?.hunkOps;
  const hasHunkOps = Boolean(config?.hunkOps);
  const hunkMode = config?.hunkOps?.mode;
  const hasStage = Boolean(config?.hunkOps?.onStageHunk);
  const hasUnstage = Boolean(config?.hunkOps?.onUnstageHunk);
  const hasDiscard = Boolean(config?.hunkOps?.onDiscardHunk);
  const hunkLabelsKey = config?.hunkOps?.labels
    ? `${config.hunkOps.labels.stage ?? ''}|${config.hunkOps.labels.unstage ?? ''}|${config.hunkOps.labels.discard ?? ''}`
    : '';

  const conflictRef = useRef(config?.conflictResolve);
  conflictRef.current = config?.conflictResolve;
  const hasConflict = Boolean(config?.conflictResolve);
  const conflictLabelsKey = config?.conflictResolve?.labels
    ? `${config.conflictResolve.labels.acceptCurrent ?? ''}|${config.conflictResolve.labels.acceptIncoming ?? ''}|${config.conflictResolve.labels.acceptBoth ?? ''}|${config.conflictResolve.labels.compare ?? ''}`
    : '';

  const blameOptionsRef = useRef(config?.blameOptions);
  blameOptionsRef.current = config?.blameOptions;
  const blameLines = config?.blameLines;

  const onAskAiRef = useRef(config?.onAskAi);
  onAskAiRef.current = config?.onAskAi;
  const hasAskAi = Boolean(config?.onAskAi);
  const askAiLabel = config?.askAiLabel;

  useEffect(() => {
    if (!diffEditor || !monaco || !hasHunkOps || !hunkMode) return;
    const disposable = attachMonacoGitHunkActions(
      adaptHunkDiffEditor(diffEditor),
      adaptHunkMonaco(monaco),
      {
        filePath: effectivePath,
        mode: hunkMode,
        labels: hunkOpsRef.current?.labels,
        onStageHunk: hasStage ? (hunk) => hunkOpsRef.current?.onStageHunk?.(hunk) : undefined,
        onUnstageHunk: hasUnstage ? (hunk) => hunkOpsRef.current?.onUnstageHunk?.(hunk) : undefined,
        onDiscardHunk: hasDiscard ? (hunk) => hunkOpsRef.current?.onDiscardHunk?.(hunk) : undefined,
      },
    );
    return () => {
      disposable.dispose();
    };
  }, [
    diffEditor,
    monaco,
    effectivePath,
    hasHunkOps,
    hunkMode,
    hasStage,
    hasUnstage,
    hasDiscard,
    hunkLabelsKey,
  ]);

  useEffect(() => {
    if (!diffEditor || !monaco || !hasConflict) return;
    const modifiedEditor = diffEditor.getModifiedEditor();
    const disposable = attachMonacoGitConflictCodeLens(
      adaptConflictEditor(modifiedEditor),
      adaptConflictMonaco(monaco),
      {
        labels: conflictRef.current?.labels,
        onCompareBlock: (block) => conflictRef.current?.onCompareBlock?.(block),
        onResolved: (block, choice, nextContent) =>
          conflictRef.current?.onResolved?.(block, choice, nextContent),
      },
    );
    return () => {
      disposable.dispose();
    };
  }, [diffEditor, monaco, effectivePath, hasConflict, conflictLabelsKey]);

  useEffect(() => {
    if (!diffEditor || !blameLines) return;
    const modifiedEditor = diffEditor.getModifiedEditor();
    const handle = attachMonacoGitBlameGutter(modifiedEditor, blameLines, blameOptionsRef.current);
    return () => {
      handle.dispose();
    };
  }, [diffEditor, effectivePath, blameLines]);

  useEffect(() => {
    if (!diffEditor || !hasAskAi) return;
    const modifiedEditor = diffEditor.getModifiedEditor();
    const disposable = attachMonacoGitAskAi(adaptAskAiEditor(modifiedEditor), {
      filePath: effectivePath,
      label: askAiLabel,
      onAskAi: (payload) => onAskAiRef.current?.(payload),
    });
    return () => {
      disposable.dispose();
    };
  }, [diffEditor, effectivePath, hasAskAi, askAiLabel]);
}
