/**
 * @file 统一管理 Monaco 跳转目标解析、延迟定位（pendingReveal）与预加载 atelier:// 预览模型内容复用。
 * @implementation 在跨文件异步加载或模型切换未完成时暂存 revealTarget，待模型 URI 匹配且内容就绪后一次性执行夹紧后的 setSelection + revealPositionInCenterIfOutsideViewport + focus，避免光标重置到 (1,1) 或重复跳转失效。
 * @updated 2026-12-23T02:38:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { AtelierEditorRevealTarget } from '@shared/plugins';

export interface ResolveRevealTargetInput {
  readonly filePath?: string;
  readonly revealTarget?: AtelierEditorRevealTarget;
  readonly revealLine?: number;
  readonly revealColumn?: number;
  readonly revealSeq?: number;
}

export function resolveEffectiveRevealTarget(
  input: ResolveRevealTargetInput,
): AtelierEditorRevealTarget | null {
  if (input.revealTarget && input.revealTarget.line >= 1 && input.revealTarget.requestId > 0) {
    return {
      path: input.revealTarget.path || input.filePath || '',
      line: Math.max(1, Math.trunc(input.revealTarget.line)),
      column: Math.max(1, Math.trunc(input.revealTarget.column ?? 1)),
      ...(input.revealTarget.endLine !== undefined
        ? { endLine: Math.max(1, Math.trunc(input.revealTarget.endLine)) }
        : {}),
      ...(input.revealTarget.endColumn !== undefined
        ? { endColumn: Math.max(1, Math.trunc(input.revealTarget.endColumn)) }
        : {}),
      requestId: input.revealTarget.requestId,
    };
  }
  if (input.revealLine && input.revealLine >= 1) {
    const line = Math.max(1, Math.trunc(input.revealLine));
    return {
      path: input.filePath ?? '',
      line,
      column: Math.max(1, Math.trunc(input.revealColumn ?? 1)),
      requestId: input.revealSeq && input.revealSeq > 0 ? input.revealSeq : -line,
    };
  }
  return null;
}

export interface TryApplyPendingRevealParams {
  readonly monaco: Pick<typeof Monaco, 'Selection'>;
  readonly editor: Pick<
    Monaco.editor.IStandaloneCodeEditor,
    'getModel' | 'setSelection' | 'revealPositionInCenterIfOutsideViewport' | 'focus'
  >;
  readonly pending: AtelierEditorRevealTarget | null;
  readonly expectedModelUri?: string;
  readonly currentFilePath?: string;
  readonly contentReady: boolean;
  readonly lastAppliedRequestId: number;
}

export type TryApplyPendingRevealResult =
  { readonly applied: false } | { readonly applied: true; readonly appliedRequestId: number };

export function tryApplyPendingReveal(
  params: TryApplyPendingRevealParams,
): TryApplyPendingRevealResult {
  const {
    monaco,
    editor,
    pending,
    expectedModelUri,
    currentFilePath,
    contentReady,
    lastAppliedRequestId,
  } = params;
  if (!pending || pending.requestId === 0 || pending.requestId === lastAppliedRequestId) {
    return { applied: false };
  }
  if (!contentReady) {
    return { applied: false };
  }
  const model = editor.getModel();
  if (!model || model.isDisposed()) {
    return { applied: false };
  }
  if (expectedModelUri && model.uri.toString() !== expectedModelUri) {
    return { applied: false };
  }
  const normalizeRevealPath = (p: string): string => p.replace(/\\/g, '/').replace(/^\/+/, '');
  if (
    pending.path &&
    currentFilePath &&
    normalizeRevealPath(pending.path) !== normalizeRevealPath(currentFilePath)
  ) {
    return { applied: false };
  }

  const maxLine = Math.max(1, model.getLineCount());
  const startLine = Math.min(maxLine, Math.max(1, Math.trunc(pending.line)));
  const startMaxCol = Math.max(1, model.getLineMaxColumn(startLine));
  const startCol = Math.min(startMaxCol, Math.max(1, Math.trunc(pending.column ?? 1)));

  const rawEndLine = pending.endLine ?? startLine;
  const endLine = Math.min(maxLine, Math.max(startLine, Math.trunc(rawEndLine)));
  const endMaxCol = Math.max(1, model.getLineMaxColumn(endLine));
  const rawEndCol = pending.endColumn ?? startCol;
  const clampedEndCol = Math.min(endMaxCol, Math.max(1, Math.trunc(rawEndCol)));
  const endCol = endLine === startLine ? Math.max(startCol, clampedEndCol) : clampedEndCol;

  const selection =
    typeof monaco.Selection === 'function'
      ? new monaco.Selection(startLine, startCol, endLine, endCol)
      : ({
          selectionStartLineNumber: startLine,
          selectionStartColumn: startCol,
          positionLineNumber: endLine,
          positionColumn: endCol,
        } as Monaco.Selection);

  editor.setSelection(selection);
  editor.revealPositionInCenterIfOutsideViewport({
    lineNumber: startLine,
    column: startCol,
  });
  editor.focus();

  return { applied: true, appliedRequestId: pending.requestId };
}

export function resolvePreloadedModelValue(
  monaco: Pick<typeof Monaco, 'editor'>,
  modelUri: Monaco.Uri | undefined,
  value: string,
  contentReady: boolean,
): string {
  if (contentReady || value.length > 0 || !modelUri) {
    return value;
  }
  if (typeof monaco.editor.getModel !== 'function') {
    return value;
  }
  const existing = monaco.editor.getModel(modelUri);
  if (!existing || existing.isDisposed()) {
    return value;
  }
  return existing.getValue();
}

export function registerGoToImplementationAction(
  editor: Pick<Monaco.editor.IStandaloneCodeEditor, 'addAction' | 'trigger'>,
  monaco: Pick<typeof Monaco, 'KeyMod' | 'KeyCode'>,
  label: string,
): Monaco.IDisposable {
  return editor.addAction({
    id: 'atelier.goToImplementation',
    label,
    keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.F12],
    precondition: 'editorHasImplementationProvider',
    contextMenuGroupId: 'navigation',
    contextMenuOrder: 1.4,
    run(ed) {
      ed.trigger('atelier.lsp', 'editor.action.goToImplementation', null);
    },
  });
}

export function registerGoToTypeDefinitionAction(
  editor: Pick<Monaco.editor.IStandaloneCodeEditor, 'addAction' | 'trigger'>,
  monaco: Pick<typeof Monaco, 'KeyMod' | 'KeyCode'>,
  label: string,
): Monaco.IDisposable {
  return editor.addAction({
    id: 'atelier.goToTypeDefinition',
    label,
    keybindings: [monaco.KeyMod.Alt | monaco.KeyMod.Shift | monaco.KeyCode.F12],
    precondition: 'editorHasTypeDefinitionProvider',
    contextMenuGroupId: 'navigation',
    contextMenuOrder: 1.45,
    run(ed) {
      ed.trigger('atelier.lsp', 'editor.action.goToTypeDefinition', null);
    },
  });
}

export function registerDiagnosticNavigationActions(
  editor: Pick<Monaco.editor.IStandaloneCodeEditor, 'addAction' | 'trigger'>,
  monaco: Pick<typeof Monaco, 'KeyMod' | 'KeyCode'>,
  labels: { readonly nextLabel: string; readonly prevLabel: string },
): readonly Monaco.IDisposable[] {
  return [
    editor.addAction({
      id: 'atelier.nextDiagnostic',
      label: labels.nextLabel,
      keybindings: [monaco.KeyCode.F8],
      run(ed) {
        ed.trigger('atelier.lsp', 'editor.action.marker.next', null);
      },
    }),
    editor.addAction({
      id: 'atelier.prevDiagnostic',
      label: labels.prevLabel,
      keybindings: [monaco.KeyMod.Shift | monaco.KeyCode.F8],
      run(ed) {
        ed.trigger('atelier.lsp', 'editor.action.marker.prev', null);
      },
    }),
  ];
}
