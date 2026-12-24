/**
 * @file 验证 LSP 精准跳转（Peek 嵌入式子编辑器 Opener、源光标提取、自动关闭 Peek、预览模型复用）与 Monaco pendingReveal 定位契约。
 * @implementation 按严格 TDD 覆盖 registerEditorOpener 从 Peek 子编辑器触发、同文件重复跳转 nonce 触发、跨文件异步加载延迟定位以及 atelier:// 预览模型复用。
 * @updated 2026-12-23T02:35:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type * as Monaco from 'monaco-editor';
import type { LspLocation } from '@shared/lsp';
import { attachModelToBackendLsp, type OpenLocationMeta } from './monaco-lsp-bridge';
import {
  resolveEffectiveRevealTarget,
  resolvePreloadedModelValue,
  tryApplyPendingReveal,
} from './monaco-reveal';

function createOpenerTestMonaco() {
  let registeredOpener: {
    openCodeEditor: (
      source: Monaco.editor.ICodeEditor,
      resource: Monaco.Uri,
      selectionOrPosition?: Monaco.IRange | Monaco.IPosition,
    ) => boolean | Promise<boolean>;
  } | null = null;
  const models = new Map<string, Monaco.editor.ITextModel>();

  const parseUri = (raw: string): Monaco.Uri => {
    const match = /^([a-z0-9+.-]+):\/\/([^/]*)(\/.*)?$/iu.exec(raw);
    const scheme = match?.[1] ?? 'atelier';
    const authority = match?.[2] ?? '';
    const path = match?.[3] ?? '';
    return {
      scheme,
      authority,
      path,
      toString: () => raw,
    } as unknown as Monaco.Uri;
  };

  const monaco = {
    MarkerSeverity: { Hint: 1, Info: 2, Warning: 4, Error: 8 },
    Uri: { parse: parseUri },
    Selection: class {
      constructor(
        public selectionStartLineNumber: number,
        public selectionStartColumn: number,
        public positionLineNumber: number,
        public positionColumn: number,
      ) {}
    },
    languages: {
      DocumentHighlightKind: { Text: 0, Read: 1, Write: 2 },
      getLanguages: () => [],
      register: () => undefined,
      registerDefinitionProvider: () => ({ dispose: () => undefined }),
      registerReferenceProvider: () => ({ dispose: () => undefined }),
      registerTypeDefinitionProvider: () => ({ dispose: () => undefined }),
      registerImplementationProvider: () => ({ dispose: () => undefined }),
      registerDocumentHighlightProvider: () => ({ dispose: () => undefined }),
      registerDocumentSymbolProvider: () => ({ dispose: () => undefined }),
      registerHoverProvider: () => ({ dispose: () => undefined }),
      registerCompletionItemProvider: () => ({ dispose: () => undefined }),
      registerSignatureHelpProvider: () => ({ dispose: () => undefined }),
      registerCodeActionProvider: () => ({ dispose: () => undefined }),
      registerRenameProvider: () => ({ dispose: () => undefined }),
      registerDocumentFormattingEditProvider: () => ({ dispose: () => undefined }),
    },
    editor: {
      registerEditorOpener: (opener: NonNullable<typeof registeredOpener>) => {
        registeredOpener = opener;
        return { dispose: () => undefined };
      },
      setModelMarkers: () => undefined,
      getModel: (uri: Monaco.Uri) => models.get(uri.toString()) ?? null,
      getModels: () => [...models.values()],
      createModel: (text: string, lang: string, uri: Monaco.Uri) => {
        const model = {
          uri,
          getLanguageId: () => lang,
          getValue: () => text,
          isDisposed: () => false,
        } as unknown as Monaco.editor.ITextModel;
        models.set(uri.toString(), model);
        return model;
      },
    },
  } as unknown as typeof Monaco;

  return {
    monaco,
    models,
    getOpener: () => registeredOpener,
    parseUri,
  };
}

test('registerEditorOpener resolves host callback, origin cursor, full range, and closes Peek when invoked from embedded Peek sub-editor', () => {
  const { monaco, models, getOpener, parseUri } = createOpenerTestMonaco();

  const hostUri = parseUri('atelier://proj-nav/src/caller.ts');
  const hostModel = {
    uri: hostUri,
    getLanguageId: () => 'typescript',
    getValue: () => 'export function caller() { return target(); }\n',
    isDisposed: () => false,
  } as unknown as Monaco.editor.ITextModel;
  models.set(hostUri.toString(), hostModel);

  let peekClosedCount = 0;
  let triggerCalls: Array<{ source: string; handlerId: string }> = [];
  const hostEditor = {
    getModel: () => hostModel,
    getPosition: () => ({ lineNumber: 27, column: 14 }),
    getContribution: (id: string) =>
      id === 'editor.contrib.referencesController'
        ? {
            closeWidget: () => {
              peekClosedCount += 1;
            },
          }
        : null,
    trigger: (source: string, handlerId: string) => {
      triggerCalls.push({ source, handlerId });
    },
  } as unknown as Monaco.editor.IStandaloneCodeEditor;

  const received: Array<{ location: LspLocation; meta?: OpenLocationMeta }> = [];
  const handle = attachModelToBackendLsp(
    monaco,
    hostModel,
    {
      projectId: 'proj-nav',
      filePath: 'src/caller.ts',
      editor: hostEditor,
      manageDiagnostics: false,
      onOpenLocation: (location, meta) => {
        received.push({ location, meta });
      },
    },
    {
      syncDocument: async () => undefined,
      closeDocument: async () => undefined,
      getDiagnostics: async () => ({
        projectId: 'proj-nav',
        path: 'src/caller.ts',
        total: 0,
        truncated: false,
        diagnostics: [],
      }),
      subscribeDiagnostics: () => () => undefined,
      getStatus: async () => ({
        projectId: 'proj-nav',
        servers: [],
        totalErrors: 0,
        totalWarnings: 0,
      }),
    },
  );

  try {
    // Embedded Peek sub-editor holds a preloaded preview model NOT in modelContexts.
    const previewUri = parseUri('atelier://proj-nav/src/target.ts');
    const previewModel = monaco.editor.createModel(
      'export function target() {}\n',
      'typescript',
      previewUri,
    );
    const peekSubEditor = {
      getModel: () => previewModel,
      getPosition: () => ({ lineNumber: 3, column: 2 }),
      getParentEditor: () => hostEditor,
    } as unknown as Monaco.editor.ICodeEditor;

    const opener = getOpener();
    assert.ok(opener, 'editor opener should be registered');
    const handled = opener.openCodeEditor(peekSubEditor, previewUri, {
      startLineNumber: 42,
      startColumn: 9,
      endLineNumber: 42,
      endColumn: 15,
    });

    assert.equal(handled, true);
    assert.equal(received.length, 1);
    assert.deepEqual(received[0]?.location, {
      path: 'src/target.ts',
      line: 42,
      column: 9,
      endLine: 42,
      endColumn: 15,
    });
    assert.deepEqual(received[0]?.meta?.origin, {
      path: 'src/caller.ts',
      line: 27,
      column: 14,
    });
    assert.equal(received[0]?.meta?.fromPeek, true);
    assert.ok(
      peekClosedCount > 0 || triggerCalls.some((c) => c.handlerId === 'closeReferenceSearch'),
      'Peek widget should be automatically closed after jumping from Peek',
    );
  } finally {
    handle.dispose();
  }
});

test('tryApplyPendingReveal defers during async cross-file load and applies once when model & content are ready', () => {
  const { monaco, parseUri } = createOpenerTestMonaco();

  const selections: unknown[] = [];
  const reveals: unknown[] = [];
  let focusCalls = 0;

  let currentModel = {
    uri: parseUri('atelier://p1/src/old.ts'),
    isDisposed: () => false,
    getLineCount: () => 20,
    getLineMaxColumn: () => 40,
  } as unknown as Monaco.editor.ITextModel;

  const editor = {
    getModel: () => currentModel,
    setSelection: (sel: unknown) => selections.push(sel),
    revealPositionInCenterIfOutsideViewport: (pos: unknown) => reveals.push(pos),
    focus: () => {
      focusCalls += 1;
    },
  } as unknown as Monaco.editor.IStandaloneCodeEditor;

  const target = resolveEffectiveRevealTarget({
    filePath: 'src/new.ts',
    revealTarget: {
      path: 'src/new.ts',
      line: 35,
      column: 8,
      endLine: 35,
      endColumn: 14,
      requestId: 7,
    },
  });
  assert.ok(target);

  // 1. Model not switched yet -> must defer
  const attempt1 = tryApplyPendingReveal({
    monaco,
    editor,
    pending: target,
    expectedModelUri: 'atelier://p1/src/new.ts',
    contentReady: false,
    lastAppliedRequestId: 0,
  });
  assert.equal(attempt1.applied, false);
  assert.equal(selections.length, 0);

  // 2. Model switched, but content still loading (empty "") -> must defer, NOT clamp to (1,1)
  currentModel = {
    uri: parseUri('atelier://p1/src/new.ts'),
    isDisposed: () => false,
    getLineCount: () => 1,
    getLineMaxColumn: () => 1,
  } as unknown as Monaco.editor.ITextModel;

  const attempt2 = tryApplyPendingReveal({
    monaco,
    editor,
    pending: target,
    expectedModelUri: 'atelier://p1/src/new.ts',
    contentReady: false,
    lastAppliedRequestId: 0,
  });
  assert.equal(attempt2.applied, false);
  assert.equal(selections.length, 0);

  // 3. Content loaded -> applies ONCE with setSelection + revealPositionInCenterIfOutsideViewport + focus
  currentModel = {
    uri: parseUri('atelier://p1/src/new.ts'),
    isDisposed: () => false,
    getLineCount: () => 100,
    getLineMaxColumn: () => 50,
  } as unknown as Monaco.editor.ITextModel;

  const attempt3 = tryApplyPendingReveal({
    monaco,
    editor,
    pending: target,
    expectedModelUri: 'atelier://p1/src/new.ts',
    contentReady: true,
    lastAppliedRequestId: 0,
  });
  assert.equal(attempt3.applied, true);
  assert.equal(attempt3.appliedRequestId, 7);
  assert.equal(selections.length, 1);
  assert.deepEqual(reveals, [{ lineNumber: 35, column: 8 }]);
  assert.equal(focusCalls, 1);

  // 4. Same requestId must not re-apply
  const attempt4 = tryApplyPendingReveal({
    monaco,
    editor,
    pending: target,
    expectedModelUri: 'atelier://p1/src/new.ts',
    contentReady: true,
    lastAppliedRequestId: 7,
  });
  assert.equal(attempt4.applied, false);

  // 5. Same-file repeated jump to same (35, 8) with bumped requestId=8 MUST re-apply!
  const repeatTarget = { ...target, requestId: 8 };
  const attempt5 = tryApplyPendingReveal({
    monaco,
    editor,
    pending: repeatTarget,
    expectedModelUri: 'atelier://p1/src/new.ts',
    contentReady: true,
    lastAppliedRequestId: 7,
  });
  assert.equal(attempt5.applied, true);
  assert.equal(attempt5.appliedRequestId, 8);
  assert.equal(selections.length, 2);
  assert.equal(focusCalls, 2);
});

test('resolvePreloadedModelValue preserves preloaded atelier:// preview model content while tab is loading', () => {
  const { monaco, parseUri } = createOpenerTestMonaco();
  const uri = parseUri('atelier://p1/src/preloaded.ts');
  monaco.editor.createModel('const x = 42;\n', 'typescript', uri);

  // While loading with empty value, preserve preloaded preview model content
  assert.equal(resolvePreloadedModelValue(monaco, uri, '', false), 'const x = 42;\n');
  // Once contentReady is true, honor real value (even if empty file)
  assert.equal(resolvePreloadedModelValue(monaco, uri, '', true), '');
  assert.equal(resolvePreloadedModelValue(monaco, uri, 'updated', true), 'updated');
});

test('tryApplyPendingReveal rejects pending target whose path does not match active currentFilePath (rapid tab switch)', () => {
  let setSelectionCount = 0;
  const model = {
    isDisposed: () => false,
    uri: { toString: () => 'atelier://proj-1/src/fileA.ts' },
    getLineCount: () => 100,
    getLineMaxColumn: () => 40,
  };
  const editor = {
    getModel: () => model,
    setSelection: () => {
      setSelectionCount += 1;
    },
    revealPositionInCenterIfOutsideViewport: () => {},
    focus: () => {},
  };

  const monaco = {
    Selection: class {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    },
  };
  const result = tryApplyPendingReveal({
    monaco: monaco as never,
    editor: editor as never,
    pending: { path: 'src/fileB.ts', line: 50, column: 3, requestId: 2 },
    expectedModelUri: 'atelier://proj-1/src/fileA.ts',
    currentFilePath: 'src/fileA.ts',
    contentReady: true,
    lastAppliedRequestId: 1,
  });

  assert.equal(result.applied, false);
  assert.equal(setSelectionCount, 0);
});

test('resolveEffectiveRevealTarget legacy revealLine without revealSeq does not collide with requestId 1', () => {
  const target = resolveEffectiveRevealTarget({
    filePath: 'src/a.ts',
    revealLine: 12,
    revealColumn: 4,
  });
  assert.ok(target);
  assert.notEqual(target.requestId, 1);
});

test('registerGoToImplementationAction binds Cmd/Ctrl+F12 and triggers Monaco editor.action.goToImplementation', async () => {
  const { registerGoToImplementationAction } = await import('./monaco-reveal');

  const registered: Array<{
    readonly id: string;
    readonly label: string;
    readonly keybindings?: readonly number[];
    readonly contextMenuGroupId?: string;
    readonly precondition?: string;
    readonly run: (ed: Monaco.editor.ICodeEditor) => void;
  }> = [];
  const triggered: Array<{ readonly source: string; readonly handlerId: string }> = [];

  const mockMonaco = {
    KeyMod: { CtrlCmd: 2048 },
    KeyCode: { F12: 70 },
  } as unknown as Pick<typeof Monaco, 'KeyMod' | 'KeyCode'>;

  const mockEditor = {
    addAction: (desc: (typeof registered)[number]) => {
      registered.push(desc);
      return { dispose: () => undefined };
    },
    trigger: (source: string, handlerId: string) => {
      triggered.push({ source, handlerId });
    },
  } as unknown as Pick<Monaco.editor.IStandaloneCodeEditor, 'addAction' | 'trigger'>;

  registerGoToImplementationAction(mockEditor, mockMonaco, 'Go to Implementation');

  assert.equal(registered.length, 1);
  assert.equal(registered[0]?.id, 'atelier.goToImplementation');
  assert.equal(registered[0]?.label, 'Go to Implementation');
  assert.deepEqual(registered[0]?.keybindings, [2048 | 70]);
  assert.equal(registered[0]?.contextMenuGroupId, undefined);
  assert.equal(registered[0]?.precondition, 'editorHasImplementationProvider');

  registered[0]?.run(mockEditor as unknown as Monaco.editor.ICodeEditor);
  assert.deepEqual(triggered, [
    { source: 'atelier.lsp', handlerId: 'editor.action.goToImplementation' },
  ]);
});

test('registerGoToTypeDefinitionAction and registerDiagnosticNavigationActions bind Alt+Shift+F12, F8, and Shift+F8 cleanly', async () => {
  const { registerGoToTypeDefinitionAction, registerDiagnosticNavigationActions } = await import(
    './monaco-reveal'
  );

  const registered: Array<{
    readonly id: string;
    readonly label: string;
    readonly keybindings?: readonly number[];
    readonly contextMenuGroupId?: string;
    readonly precondition?: string;
    readonly run: (ed: Monaco.editor.ICodeEditor) => void;
  }> = [];
  const triggered: Array<{ readonly source: string; readonly handlerId: string }> = [];

  const mockMonaco = {
    KeyMod: { CtrlCmd: 2048, Shift: 1024, Alt: 512 },
    KeyCode: { F8: 66, F12: 70 },
  } as unknown as Pick<typeof Monaco, 'KeyMod' | 'KeyCode'>;

  const mockEditor = {
    addAction: (desc: (typeof registered)[number]) => {
      registered.push(desc);
      return { dispose: () => undefined };
    },
    trigger: (source: string, handlerId: string) => {
      triggered.push({ source, handlerId });
    },
  } as unknown as Pick<Monaco.editor.IStandaloneCodeEditor, 'addAction' | 'trigger'>;

  registerGoToTypeDefinitionAction(mockEditor, mockMonaco, 'Go to Type Definition');
  registerDiagnosticNavigationActions(mockEditor, mockMonaco, {
    nextLabel: 'Next Problem',
    prevLabel: 'Previous Problem',
  });

  assert.equal(registered.length, 3);
  assert.equal(registered[0]?.id, 'atelier.goToTypeDefinition');
  assert.deepEqual(registered[0]?.keybindings, [512 | 1024 | 70]);
  assert.equal(registered[0]?.precondition, 'editorHasTypeDefinitionProvider');

  assert.equal(registered[1]?.id, 'atelier.nextDiagnostic');
  assert.deepEqual(registered[1]?.keybindings, [66]);
  assert.equal(registered[2]?.id, 'atelier.prevDiagnostic');
  assert.deepEqual(registered[2]?.keybindings, [1024 | 66]);

  for (const act of registered) {
    act.run(mockEditor as unknown as Monaco.editor.ICodeEditor);
  }
  assert.deepEqual(triggered, [
    { source: 'atelier.lsp', handlerId: 'editor.action.goToTypeDefinition' },
    { source: 'atelier.lsp', handlerId: 'editor.action.marker.next' },
    { source: 'atelier.lsp', handlerId: 'editor.action.marker.prev' },
  ]);
});

test('shortcutBindingToMonacoKeybinding converts custom ShortcutBinding to Monaco keybinding mask', async () => {
  const mod = (await import('./monaco-reveal')) as Record<string, unknown>;
  assert.equal(typeof mod.shortcutBindingToMonacoKeybinding, 'function');
  const convert = mod.shortcutBindingToMonacoKeybinding as (
    binding: { code: string; modifiers: readonly string[] } | null,
    keyMod: { CtrlCmd: number; Shift: number; Alt: number; WinCtrl: number },
    keyCode: Record<string, number>,
    platform: 'mac' | 'other',
  ) => number | null;

  const keyMod = { CtrlCmd: 2048, Shift: 1024, Alt: 512, WinCtrl: 256 };
  const keyCode = { F12: 70, F8: 66, KeyG: 37, Minus: 83 };

  assert.equal(convert(null, keyMod, keyCode, 'mac'), null);
  assert.equal(convert({ code: 'F8', modifiers: [] }, keyMod, keyCode, 'mac'), 66);
  assert.equal(
    convert({ code: 'F8', modifiers: ['Shift'] }, keyMod, keyCode, 'other'),
    1024 | 66,
  );
  assert.equal(
    convert({ code: 'F12', modifiers: ['Mod'] }, keyMod, keyCode, 'mac'),
    2048 | 70,
  );
  assert.equal(
    convert({ code: 'KeyG', modifiers: ['Mod', 'Shift'] }, keyMod, keyCode, 'other'),
    2048 | 1024 | 37,
  );
  // Control on mac maps to WinCtrl in Monaco
  assert.equal(
    convert({ code: 'Minus', modifiers: ['Control'] }, keyMod, keyCode, 'mac'),
    256 | 83,
  );
});

test('registerQuickFixAction and registerAutoFixAllAction bind Cmd/Ctrl+. and Cmd/Ctrl+Shift+. in context menu and command palette', async () => {
  const { registerQuickFixAction, registerAutoFixAllAction } = await import('./monaco-reveal');

  const registered: Array<{
    readonly id: string;
    readonly label: string;
    readonly keybindings?: readonly number[];
    readonly contextMenuGroupId?: string;
    readonly contextMenuOrder?: number;
    readonly precondition?: string;
    readonly run: (ed: Monaco.editor.ICodeEditor) => void;
  }> = [];
  const triggered: Array<{ readonly source: string; readonly handlerId: string }> = [];
  let autoFixCalls = 0;

  const mockMonaco = {
    KeyMod: { CtrlCmd: 2048, Shift: 1024, Alt: 512, WinCtrl: 256 },
    KeyCode: { Period: 84 },
  } as unknown as Pick<typeof Monaco, 'KeyMod' | 'KeyCode'>;

  const mockEditor = {
    addAction: (desc: (typeof registered)[number]) => {
      registered.push(desc);
      return { dispose: () => undefined };
    },
    trigger: (source: string, handlerId: string) => {
      triggered.push({ source, handlerId });
    },
  } as unknown as Pick<Monaco.editor.IStandaloneCodeEditor, 'addAction' | 'trigger'>;

  registerQuickFixAction(mockEditor, mockMonaco, 'Quick Fix...');
  registerAutoFixAllAction(mockEditor, mockMonaco, 'Auto Fix All in Current File', () => {
    autoFixCalls += 1;
  });

  assert.equal(registered.length, 2);
  assert.equal(registered[0]?.id, 'atelier.quickFix');
  assert.equal(registered[0]?.label, 'Quick Fix...');
  assert.deepEqual(registered[0]?.keybindings, [2048 | 84]);
  assert.equal(registered[0]?.contextMenuGroupId, '1_modification');
  assert.equal(registered[0]?.precondition, 'editorTextFocus && !editorReadonly');

  assert.equal(registered[1]?.id, 'atelier.autoFixAll');
  assert.equal(registered[1]?.label, 'Auto Fix All in Current File');
  assert.deepEqual(registered[1]?.keybindings, [2048 | 1024 | 84]);
  assert.equal(registered[1]?.contextMenuGroupId, '1_modification');
  assert.equal(registered[1]?.precondition, 'editorTextFocus && !editorReadonly');

  registered[0]?.run(mockEditor as unknown as Monaco.editor.ICodeEditor);
  registered[1]?.run(mockEditor as unknown as Monaco.editor.ICodeEditor);
  assert.deepEqual(triggered, [{ source: 'atelier.lsp', handlerId: 'editor.action.quickFix' }]);
  assert.equal(autoFixCalls, 1);
});
