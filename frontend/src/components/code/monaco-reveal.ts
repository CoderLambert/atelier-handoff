/**
 * @file 统一管理 Monaco 跳转目标解析、延迟定位（pendingReveal）与预加载 atelier:// 预览模型内容复用。
 * @implementation 在跨文件异步加载或模型切换未完成时暂存 revealTarget，待模型 URI 匹配且内容就绪后一次性执行夹紧后的 setSelection + revealPositionInCenterIfOutsideViewport + focus，避免光标重置到 (1,1) 或重复跳转失效。
 * @updated 2026-12-23T02:38:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { ShortcutBinding, ShortcutPlatform } from '@shared/shortcuts';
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
  | { readonly applied: false }
  | { readonly applied: true; readonly appliedRequestId: number };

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

const DOM_CODE_TO_MONACO_KEY: Readonly<Record<string, string>> = {
  Backquote: 'Backquote',
  Backslash: 'Backslash',
  BracketLeft: 'BracketLeft',
  BracketRight: 'BracketRight',
  Comma: 'Comma',
  Equal: 'Equal',
  Minus: 'Minus',
  Period: 'Period',
  Quote: 'Quote',
  Semicolon: 'Semicolon',
  Slash: 'Slash',
  ArrowLeft: 'LeftArrow',
  ArrowRight: 'RightArrow',
  ArrowUp: 'UpArrow',
  ArrowDown: 'DownArrow',
  Backspace: 'Backspace',
  Delete: 'Delete',
  End: 'End',
  Enter: 'Enter',
  Escape: 'Escape',
  Home: 'Home',
  Insert: 'Insert',
  PageDown: 'PageDown',
  PageUp: 'PageUp',
  Space: 'Space',
  Tab: 'Tab',
};

export function shortcutBindingToMonacoKeybinding(
  binding: ShortcutBinding | null | undefined,
  keyMod: Pick<typeof Monaco.KeyMod, 'CtrlCmd' | 'Shift' | 'Alt' | 'WinCtrl'>,
  keyCode: Readonly<Record<string, number | string>>,
  platform: ShortcutPlatform,
): number | null {
  if (!binding) return null;
  const monacoKeyName = DOM_CODE_TO_MONACO_KEY[binding.code] ?? binding.code;
  const resolvedCode = keyCode[monacoKeyName];
  if (typeof resolvedCode !== 'number') return null;

  let mask = 0;
  for (const mod of binding.modifiers) {
    if (mod === 'Mod') {
      mask |= keyMod.CtrlCmd;
    } else if (mod === 'Shift') {
      mask |= keyMod.Shift;
    } else if (mod === 'Alt') {
      mask |= keyMod.Alt;
    } else if (mod === 'Control') {
      mask |= platform === 'mac' ? keyMod.WinCtrl : keyMod.CtrlCmd;
    } else if (mod === 'Meta') {
      mask |= platform === 'mac' ? keyMod.CtrlCmd : keyMod.WinCtrl;
    }
  }
  return mask | resolvedCode;
}

function resolveActionKeybindings(
  customBinding: ShortcutBinding | null | undefined,
  defaultKeybinding: number,
  monaco: Pick<typeof Monaco, 'KeyMod' | 'KeyCode'>,
  platform: ShortcutPlatform,
): number[] {
  if (customBinding === null) return [];
  if (customBinding === undefined) return [defaultKeybinding];
  const converted = shortcutBindingToMonacoKeybinding(
    customBinding,
    monaco.KeyMod,
    monaco.KeyCode,
    platform,
  );
  return converted !== null ? [converted] : [];
}

export function registerGoToImplementationAction(
  editor: Pick<Monaco.editor.IStandaloneCodeEditor, 'addAction' | 'trigger'>,
  monaco: Pick<typeof Monaco, 'KeyMod' | 'KeyCode'>,
  label: string,
  customBinding?: ShortcutBinding | null,
  platform: ShortcutPlatform = 'other',
): Monaco.IDisposable {
  return editor.addAction({
    id: 'atelier.goToImplementation',
    label,
    keybindings: resolveActionKeybindings(
      customBinding,
      monaco.KeyMod.CtrlCmd | monaco.KeyCode.F12,
      monaco,
      platform,
    ),
    precondition: 'editorHasImplementationProvider',
    run(ed) {
      ed.trigger('atelier.lsp', 'editor.action.goToImplementation', null);
    },
  });
}

export function registerGoToTypeDefinitionAction(
  editor: Pick<Monaco.editor.IStandaloneCodeEditor, 'addAction' | 'trigger'>,
  monaco: Pick<typeof Monaco, 'KeyMod' | 'KeyCode'>,
  label: string,
  customBinding?: ShortcutBinding | null,
  platform: ShortcutPlatform = 'other',
): Monaco.IDisposable {
  return editor.addAction({
    id: 'atelier.goToTypeDefinition',
    label,
    keybindings: resolveActionKeybindings(
      customBinding,
      monaco.KeyMod.Alt | monaco.KeyMod.Shift | monaco.KeyCode.F12,
      monaco,
      platform,
    ),
    precondition: 'editorHasTypeDefinitionProvider',
    run(ed) {
      ed.trigger('atelier.lsp', 'editor.action.goToTypeDefinition', null);
    },
  });
}

export function registerDiagnosticNavigationActions(
  editor: Pick<Monaco.editor.IStandaloneCodeEditor, 'addAction' | 'trigger'>,
  monaco: Pick<typeof Monaco, 'KeyMod' | 'KeyCode'>,
  labels: { readonly nextLabel: string; readonly prevLabel: string },
  customBindings?: {
    readonly next?: ShortcutBinding | null;
    readonly prev?: ShortcutBinding | null;
  },
  platform: ShortcutPlatform = 'other',
): readonly Monaco.IDisposable[] {
  return [
    editor.addAction({
      id: 'atelier.nextDiagnostic',
      label: labels.nextLabel,
      keybindings: resolveActionKeybindings(
        customBindings?.next,
        monaco.KeyCode.F8,
        monaco,
        platform,
      ),
      run(ed) {
        ed.trigger('atelier.lsp', 'editor.action.marker.next', null);
      },
    }),
    editor.addAction({
      id: 'atelier.prevDiagnostic',
      label: labels.prevLabel,
      keybindings: resolveActionKeybindings(
        customBindings?.prev,
        monaco.KeyMod.Shift | monaco.KeyCode.F8,
        monaco,
        platform,
      ),
      run(ed) {
        ed.trigger('atelier.lsp', 'editor.action.marker.prev', null);
      },
    }),
  ];
}

export function registerQuickFixAction(
  editor: Pick<Monaco.editor.IStandaloneCodeEditor, 'addAction' | 'trigger'>,
  monaco: Pick<typeof Monaco, 'KeyMod' | 'KeyCode'>,
  label: string,
  customBinding?: ShortcutBinding | null,
  platform: ShortcutPlatform = 'other',
): Monaco.IDisposable {
  return editor.addAction({
    id: 'atelier.quickFix',
    label,
    keybindings: resolveActionKeybindings(
      customBinding,
      monaco.KeyMod.CtrlCmd | monaco.KeyCode.Period,
      monaco,
      platform,
    ),
    precondition: 'editorTextFocus && !editorReadonly',
    contextMenuGroupId: '1_modification',
    contextMenuOrder: 1.5,
    run(ed) {
      ed.trigger('atelier.lsp', 'editor.action.quickFix', null);
    },
  });
}

export function registerAutoFixAllAction(
  editor: Pick<Monaco.editor.IStandaloneCodeEditor, 'addAction' | 'trigger'>,
  monaco: Pick<typeof Monaco, 'KeyMod' | 'KeyCode'>,
  label: string,
  onAutoFixAll: (ed: Monaco.editor.ICodeEditor) => void,
  customBinding?: ShortcutBinding | null,
  platform: ShortcutPlatform = 'other',
): Monaco.IDisposable {
  return editor.addAction({
    id: 'atelier.autoFixAll',
    label,
    keybindings: resolveActionKeybindings(
      customBinding,
      monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Period,
      monaco,
      platform,
    ),
    precondition: 'editorTextFocus && !editorReadonly',
    contextMenuGroupId: '1_modification',
    contextMenuOrder: 1.6,
    run(ed) {
      onAutoFixAll(ed);
    },
  });
}
