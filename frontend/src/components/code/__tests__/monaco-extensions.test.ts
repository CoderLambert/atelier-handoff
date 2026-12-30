/**
 * @file 验证 Monaco 补全冲刷桥接（flushSyncNow）、MonacoExtensionHost 热插拔生命周期与 4 项内置前端扩展。
 * @implementation 覆盖 flushSyncNow 取消防抖/单调递增 version/未变更短路、Emmet TSX 展开、JSX 自动闭合标签边界、Path IntelliSense 路径补全与扩展热停用 dispose 清理。
 * @updated 2026-12-22T18:31:00-08:00
 */
import {
  BUILTIN_OFFLINE_JSON_SCHEMAS,
  buildJsonSchemaQuickFixes,
  parseValidValuesFromDiagnosticMessage,
} from '../extensions/json-schemas';
import {
  isTailwindCompletionContext,
  parseFrontendClassFunctions,
  TAILWIND_V3_V4_CSS_DATA,
  tailwindCssExtension,
} from '../extensions/tailwindcss';
import {
  runFormatOnSave,
  runSavePipeline,
  shouldAutoFixOnSave,
  shouldFormatOnSave,
  syncMonacoBuiltinFormattingCoordination,
} from '../monaco-mode-coordinator';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as Monaco from 'monaco-editor';
import {
  BUILTIN_EDITOR_EXTENSIONS,
  type EditorExtensionsSnapshot,
} from '@shared/editor-extensions';
import type { LspPathEntry } from '@shared/lsp';
import { MonacoExtensionHost } from '@/app/editor-extensions/monaco-extension-host';
import {
  attachModelToBackendLsp,
  partitionWorkspaceEditByOpenModels,
  isCompletionServerDelegated,
  syncLspCompletionTriggerCharacters,
} from '../monaco-lsp-bridge';
import {
  mapLspCompletionItemToMonaco,
  mapLspSignatureHelpToMonaco,
} from '../monaco-lsp-completion-mappers';
import {
  detectEmbeddedBlockContext,
  detectHtmlEmbeddedMode,
  emmetExtension,
  expandEmmetAbbreviation,
  isInSuppressedContext,
  isInsideCssDeclarationBlock,
  isLikelyJsxTextContext,
  resolveModelIndent,
  wrapSelectionWithEmmet,
} from '../extensions/emmet';
import {
  computeBalanceInward,
  computeBalanceOutward,
  computeIncrementNumberAtCursor,
  computeMatchTagPairOffset,
  computeRemoveTagResult,
  computeSplitJoinTagResult,
  evaluateSafeMathExpression,
  extractMathExpressionBeforeCursor,
} from '../extensions/emmet-actions';
import { detectOpeningTagForAutoClose, jsxAutoCloseExtension } from '../extensions/jsx-auto-close';
import {
  PATH_INTELLISENSE_EXTENSION_ID,
  createPathIntellisenseExtension,
  extractRelativePathMatch,
  formatPathInsertText,
} from '../extensions/path-intellisense';
import { reactSnippetsExtension } from '../extensions/react-snippets';

interface RegisteredCompletionProvider {
  readonly language: string;
  readonly provider: Monaco.languages.CompletionItemProvider;
  disposed: boolean;
}

function createFakeMonacoHarness() {
  const completionProviders: RegisteredCompletionProvider[] = [];
  const monacoStub = {
    MarkerSeverity: { Hint: 1, Info: 2, Warning: 4, Error: 8 },
    languages: {
      CompletionItemKind: {
        Method: 0,
        Function: 1,
        Constructor: 2,
        Field: 3,
        Variable: 4,
        Class: 5,
        Struct: 6,
        Interface: 7,
        Module: 8,
        Property: 9,
        Event: 10,
        Operator: 11,
        Unit: 12,
        Value: 13,
        Constant: 14,
        Enum: 15,
        EnumMember: 16,
        Keyword: 17,
        Text: 18,
        Color: 19,
        File: 20,
        Reference: 21,
        Folder: 23,
        TypeParameter: 24,
        Snippet: 27,
      },
      CompletionItemInsertTextRule: {
        InsertAsSnippet: 4,
      },
      registerDefinitionProvider: () => ({ dispose() {} }),
      registerReferenceProvider: () => ({ dispose() {} }),
      registerDocumentSymbolProvider: () => ({ dispose() {} }),
      registerHoverProvider: () => ({ dispose() {} }),
      registerSignatureHelpProvider: () => ({ dispose() {} }),
      registerCompletionItemProvider: (
        language: string,
        provider: Monaco.languages.CompletionItemProvider,
      ) => {
        const record: RegisteredCompletionProvider = { language, provider, disposed: false };
        completionProviders.push(record);
        return {
          dispose() {
            record.disposed = true;
          },
        };
      },
    },
    editor: {
      registerEditorOpener: () => ({ dispose() {} }),
      setModelMarkers: () => {},
    },
    Uri: {
      parse: (v: string) => ({ toString: () => v }),
    },
  };

  return {
    monaco: monacoStub as unknown as typeof Monaco,
    completionProviders,
  };
}

function createFakeModel(initialContent: string, languageId = 'typescript') {
  let content = initialContent;
  let disposed = false;
  const modelStub = {
    getValue: () => content,
    setValue: (next: string) => {
      content = next;
    },
    getLanguageId: () => languageId,
    isDisposed: () => disposed,
    getValueInRange: (range: Monaco.IRange) => {
      const lines = content.split('\n');
      const line = lines[range.startLineNumber - 1] ?? '';
      return line.slice(Math.max(0, range.startColumn - 1), Math.max(0, range.endColumn - 1));
    },
    getLineContent: (lineNumber: number) => content.split('\n')[lineNumber - 1] ?? '',
    uri: { toString: () => 'atelier://proj-1/src/App.tsx', path: '/src/App.tsx' },
  };
  return {
    model: modelStub as unknown as Monaco.editor.ITextModel,
    setContent: (next: string) => {
      content = next;
    },
    markDisposed: () => {
      disposed = true;
    },
  };
}

function createFakeEditor(model: Monaco.editor.ITextModel) {
  let contentListeners = 0;
  let disposedListeners = 0;
  const editorStub = {
    getModel: () => model,
    getPosition: () => ({ lineNumber: 1, column: 1 }),
    onDidChangeModelContent: () => {
      contentListeners += 1;
      return {
        dispose() {
          disposedListeners += 1;
        },
      };
    },
    executeEdits: () => true,
    setPosition: () => {},
  };
  return {
    editor: editorStub as unknown as Monaco.editor.IStandaloneCodeEditor,
    getCounts: () => ({ contentListeners, disposedListeners }),
  };
}

function buildSnapshot(
  enabledMap: Readonly<Record<string, boolean>>,
  settingsMap: Readonly<Record<string, Record<string, unknown>>> = {},
): EditorExtensionsSnapshot {
  return {
    projectId: 'proj-1',
    updatedAt: new Date().toISOString(),
    items: BUILTIN_EDITOR_EXTENSIONS.map((manifest) => ({
      manifest,
      installState: 'installed',
      globalEnabled: enabledMap[manifest.id] ?? manifest.defaultEnabled,
      projectOverride: null,
      effectiveEnabled: enabledMap[manifest.id] ?? manifest.defaultEnabled,
      effectiveSettings: settingsMap[manifest.id] ?? {},
      recommended: false,
      runtimeState: manifest.kind === 'lsp-server' ? 'idle' : undefined,
    })),
  };
}

test('flushSyncNow cancels pending debounce timer, shares monotonic version, and short-circuits unchanged content', async () => {
  const { monaco } = createFakeMonacoHarness();
  const { model, setContent } = createFakeModel('const a = 1;');
  const syncCalls: Array<{ content: string; version?: number }> = [];
  let closed = 0;

  const handle = attachModelToBackendLsp(
    monaco,
    model,
    { projectId: 'proj-1', filePath: 'src/App.tsx', manageDiagnostics: false },
    {
      syncDocument: async (_pid, req) => {
        syncCalls.push({ content: req.content, version: req.version });
      },
      closeDocument: async () => {
        closed += 1;
      },
    },
  );

  // Unchanged content short-circuits without sending a sync request.
  await handle.flushSyncNow();
  assert.equal(syncCalls.length, 0);

  // Schedule debounced sync, then edit and flush immediately before 250ms timer fires.
  setContent('const a = 2;');
  handle.scheduleSync('const a = 2;');
  await handle.flushSyncNow();
  assert.equal(syncCalls.length, 1);
  assert.equal(syncCalls[0]?.content, 'const a = 2;');
  assert.equal(syncCalls[0]?.version, 2);

  // Second flush with unchanged content short-circuits again.
  await handle.flushSyncNow();
  assert.equal(syncCalls.length, 1);

  // Another edit increments version monotonically.
  setContent('const a = 3;');
  await handle.flushSyncNow();
  assert.equal(syncCalls.length, 2);
  assert.equal(syncCalls[1]?.version, 3);

  // Wait beyond debounce window to prove cancelled timer never replays stale content.
  await new Promise((resolve) => setTimeout(resolve, 280));
  assert.equal(syncCalls.length, 2);

  handle.dispose();
  assert.equal(closed, 1);
});

test('emmet expands HTML and TSX abbreviations with className and ignores non-emmet tokens', () => {
  const htmlExpanded = expandEmmetAbbreviation('div.card>ul>li*2', {
    isJsx: false,
    isStyle: false,
  });
  assert.ok(htmlExpanded);
  assert.ok(htmlExpanded.includes('<div class="card">'));
  assert.ok(htmlExpanded.includes('<ul>'));
  assert.ok(htmlExpanded.includes('<li>'));

  const tsxExpanded = expandEmmetAbbreviation('div.hero#main>span.badge', {
    isJsx: true,
    isStyle: false,
  });
  assert.ok(tsxExpanded);
  assert.ok(tsxExpanded.includes('<div className="hero" id="main">'));
  const grouped = expandEmmetAbbreviation('div>(header>h1)+footer>p', {
    isJsx: false,
    isStyle: false,
  });
  assert.ok(grouped?.includes('<header>') && grouped.includes('<footer>'));
  const implicitList = expandEmmetAbbreviation('ul>.item$*3', { isJsx: true, isStyle: false });
  assert.ok(implicitList?.includes('<li className="item1">'));
  assert.ok(implicitList?.includes('<li className="item3">'));
  const customComp = expandEmmetAbbreviation('Card.p-4>Title', { isJsx: true, isStyle: false });
  assert.ok(customComp?.includes('<Card className="p-4">') && customComp.includes('<Title>'));
  assert.equal(
    expandEmmetAbbreviation('fz14', { isJsx: false, isStyle: true }),
    'font-size: 14px;',
  );
  assert.ok(tsxExpanded.includes('<span className="badge">'));

  const voidExpanded = expandEmmetAbbreviation('input.field', {
    isJsx: true,
    isStyle: false,
  });
  assert.ok(voidExpanded?.includes('className="field"') && voidExpanded.endsWith(' />'));

  assert.equal(expandEmmetAbbreviation('plainWord', { isJsx: true, isStyle: false }), null);
  assert.equal(expandEmmetAbbreviation('./relative/path', { isJsx: true, isStyle: false }), null);
});

test('jsx auto close detects unclosed JSX tags while skipping void tags, arrows, and TS generics', () => {
  assert.equal(detectOpeningTagForAutoClose('<div className="box">'), 'div');
  assert.equal(detectOpeningTagForAutoClose('<Card.Header title="Hi">'), 'Card.Header');
  assert.equal(detectOpeningTagForAutoClose('<input type="text">'), null);
  assert.equal(detectOpeningTagForAutoClose('<Avatar />'), null);
  assert.equal(detectOpeningTagForAutoClose('const fn = (a) =>'), null);
  assert.equal(detectOpeningTagForAutoClose('const list: Array<string>'), null);
});

test('path intellisense extracts relative paths and formats file/folder completions', async () => {
  const match = extractRelativePathMatch("import { Button } from '../components/bu");
  assert.deepEqual(match, {
    rawPath: '../components/bu',
    dirPrefix: '../components/',
    fragment: 'bu',
    isImportStatement: true,
  });

  const fileEntry: LspPathEntry = {
    name: 'Button.tsx',
    kind: 'file',
  };
  const dirEntry: LspPathEntry = {
    name: 'icons',
    kind: 'directory',
  };

  assert.equal(formatPathInsertText(fileEntry, 'typescript', true, false), 'Button');
  assert.equal(formatPathInsertText(fileEntry, 'typescript', true, true), 'Button.tsx');
  assert.equal(formatPathInsertText(fileEntry, 'html', false, false), 'Button.tsx');
  assert.equal(formatPathInsertText(dirEntry, 'typescript', true, false), 'icons/');

  const { monaco, completionProviders } = createFakeMonacoHarness();
  const { model } = createFakeModel("import x from './");
  const fetched: Array<{ projectId: string; fromPath: string; dirPrefix: string }> = [];

  const ext = createPathIntellisenseExtension(async (projectId, req) => {
    fetched.push({ projectId, fromPath: req.fromPath, dirPrefix: req.dirPrefix });
    return [dirEntry, fileEntry];
  });

  const host = new MonacoExtensionHost([ext], () => ({
    projectId: 'proj-1',
    filePath: 'src/App.tsx',
  }));
  host.syncSnapshot(monaco, buildSnapshot({ [PATH_INTELLISENSE_EXTENSION_ID]: true }));

  const tsProvider = completionProviders.find(
    (p) => p.language === 'typescript' && !p.disposed,
  )?.provider;
  assert.ok(tsProvider);

  const tokenStub = {
    isCancellationRequested: false,
    onCancellationRequested: () => ({ dispose() {} }),
  } as unknown as Monaco.CancellationToken;
  const result = await tsProvider.provideCompletionItems(
    model,
    { lineNumber: 1, column: 18 } as Monaco.Position,
    { triggerKind: 1, triggerCharacter: '/' } as Monaco.languages.CompletionContext,
    tokenStub,
  );
  assert.equal(fetched.length, 1);
  assert.equal(fetched[0]?.dirPrefix, './');
  assert.equal(result?.suggestions.length, 2);
  assert.equal(result?.suggestions[0]?.insertText, 'icons/');
  assert.equal(result?.suggestions[1]?.insertText, 'Button');
  host.disposeAll();
});

test('MonacoExtensionHost hot-activates, updates settings, and cleanly disposes all 4 built-in extensions', () => {
  const { monaco, completionProviders } = createFakeMonacoHarness();
  const { model } = createFakeModel('<div>');
  const { editor, getCounts } = createFakeEditor(model);

  const host = new MonacoExtensionHost(
    [
      emmetExtension,
      jsxAutoCloseExtension,
      reactSnippetsExtension,
      createPathIntellisenseExtension(async () => []),
    ],
    () => ({ projectId: 'proj-1', filePath: 'src/App.tsx' }),
  );

  const editorReg = host.registerEditor(editor);

  host.syncSnapshot(
    monaco,
    buildSnapshot({
      [emmetExtension.id]: true,
      [jsxAutoCloseExtension.id]: true,
      [reactSnippetsExtension.id]: true,
      [PATH_INTELLISENSE_EXTENSION_ID]: true,
    }),
  );

  assert.equal(host.isExtensionActive(emmetExtension.id), true);
  assert.equal(host.isExtensionActive(jsxAutoCloseExtension.id), true);
  assert.equal(host.isExtensionActive(reactSnippetsExtension.id), true);
  assert.equal(host.isExtensionActive(PATH_INTELLISENSE_EXTENSION_ID), true);
  assert.ok(completionProviders.length > 0);
  assert.equal(getCounts().contentListeners, 1);
  assert.equal(getCounts().disposedListeners, 0);

  // Disable JSX auto close and Emmet -> verify their disposables are cleaned up.
  host.syncSnapshot(
    monaco,
    buildSnapshot({
      [emmetExtension.id]: false,
      [jsxAutoCloseExtension.id]: false,
      [reactSnippetsExtension.id]: true,
      [PATH_INTELLISENSE_EXTENSION_ID]: true,
    }),
  );

  assert.equal(host.isExtensionActive(emmetExtension.id), false);
  assert.equal(host.isExtensionActive(jsxAutoCloseExtension.id), false);
  assert.equal(host.isExtensionActive(reactSnippetsExtension.id), true);
  assert.equal(getCounts().disposedListeners, 1);

  // Disable all remaining -> every registered provider must be marked disposed.
  host.syncSnapshot(
    monaco,
    buildSnapshot({
      [emmetExtension.id]: false,
      [jsxAutoCloseExtension.id]: false,
      [reactSnippetsExtension.id]: false,
      [PATH_INTELLISENSE_EXTENSION_ID]: false,
    }),
  );

  assert.deepEqual(
    host.getActiveExtensionIds().filter((id) => id !== 'atelier.dynamic-snippets'),
    [],
  );
  assert.equal(
    completionProviders.every((entry) => entry.disposed),
    true,
  );
  editorReg.dispose();
});

test('completion and signature help mappers preserve snippet rules and additionalTextEdits', () => {
  const { monaco } = createFakeMonacoHarness();
  const mapped = mapLspCompletionItemToMonaco(
    monaco,
    {
      label: 'useState',
      kind: 3,
      detail: 'React hook',
      documentation: 'Returns stateful value',
      insertText: 'useState($1)',
      insertTextFormat: 2,
      additionalTextEdits: [
        {
          range: { line: 1, column: 1, endLine: 1, endColumn: 1 },
          newText: "import { useState } from 'react';\n",
        },
      ],
    },
    { startLineNumber: 5, startColumn: 3, endLineNumber: 5, endColumn: 7 },
  );

  assert.equal(mapped.insertText, 'useState($1)');
  assert.equal(
    mapped.insertTextRules,
    monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
  );
  assert.equal(mapped.additionalTextEdits?.length, 1);
  assert.equal(mapped.additionalTextEdits?.[0]?.text, "import { useState } from 'react';\n");

  const sig = mapLspSignatureHelpToMonaco({
    signatures: [
      {
        label: 'useState<S>(initialState: S): [S, Dispatch<S>]',
        documentation: 'State hook',
        parameters: [{ label: 'initialState: S', documentation: 'Initial value' }],
      },
    ],
    activeSignature: 0,
    activeParameter: 0,
  });
  assert.equal(sig.signatures.length, 1);
  assert.equal(sig.signatures[0]?.parameters.length, 1);
});

test('tailwindcss lexical pre-filter gates trigger characters and CSSDataV1 includes v3/v4 directives', () => {
  assert.equal(isTailwindCompletionContext('<div className="flex ', 'typescriptreact', ' '), true);
  assert.equal(
    isTailwindCompletionContext('const cls = cn("px-4 hover:', 'typescriptreact', ':'),
    true,
  );
  assert.equal(isTailwindCompletionContext('const x = user -', 'typescriptreact', '-'), false);
  assert.equal(isTailwindCompletionContext('const obj: ', 'typescriptreact', ':'), false);
  assert.equal(isTailwindCompletionContext('@apply flex items-', 'css', '-'), true);
  assert.equal(isTailwindCompletionContext('margin: 10', 'css', '-'), false);

  const directiveNames = new Set<string>(TAILWIND_V3_V4_CSS_DATA.atDirectives.map((d) => d.name));
  for (const name of [
    '@tailwind',
    '@apply',
    '@theme',
    '@utility',
    '@custom-variant',
    '@source',
    '@plugin',
    '@reference',
  ]) {
    assert.equal(directiveNames.has(name), true, `missing ${name}`);
  }
});

test('emmet expands h1>.css>li*3, includes digit triggerCharacters, and ignores JS globals like Math.floor', () => {
  const expanded = expandEmmetAbbreviation('h1>.css>li*3', { isJsx: true, isStyle: false });
  assert.ok(expanded);
  assert.ok(expanded.includes('<h1>'));
  assert.ok(
    expanded.includes('<span className="css">') || expanded.includes('<div className="css">'),
  );
  assert.equal((expanded.match(/<li>/gu) ?? []).length, 3);

  assert.equal(expandEmmetAbbreviation('Math.floor', { isJsx: true, isStyle: false }), null);
  assert.equal(expandEmmetAbbreviation('Promise.all', { isJsx: true, isStyle: false }), null);
  assert.equal(expandEmmetAbbreviation('Object.keys', { isJsx: true, isStyle: false }), null);

  const { monaco, completionProviders } = createFakeMonacoHarness();
  const host = new MonacoExtensionHost([emmetExtension], () => ({
    projectId: 'proj-1',
    filePath: 'src/App.tsx',
  }));
  host.syncSnapshot(monaco, buildSnapshot({ [emmetExtension.id]: true }));
  const tsxProvider = completionProviders.find(
    (entry) => entry.language === 'typescript' && !entry.disposed,
  )?.provider;
  assert.ok(tsxProvider);
  assert.ok(tsxProvider.triggerCharacters?.includes('3'));
  assert.ok(tsxProvider.triggerCharacters?.includes('*'));
  host.disposeAll();
});

test('MonacoExtensionHost skips uninstalled installable extensions and isolates activation failures', () => {
  const { monaco } = createFakeMonacoHarness();
  let tailwindActivated = 0;
  const fakeTailwindExt = {
    id: 'lsp.tailwindcss',
    activate() {
      tailwindActivated += 1;
      return { dispose() {} };
    },
  };
  const brokenExt = {
    id: 'builtin.jsx-auto-close',
    activate() {
      throw new Error('simulated activation failure');
    },
  };
  const host = new MonacoExtensionHost([fakeTailwindExt, brokenExt, emmetExtension], () => ({
    projectId: 'proj-1',
    filePath: 'src/App.tsx',
  }));

  const snap = buildSnapshot({
    'lsp.tailwindcss': true,
    'builtin.jsx-auto-close': true,
    [emmetExtension.id]: true,
  });
  const notInstalledSnap: EditorExtensionsSnapshot = {
    ...snap,
    items: snap.items.map((item) =>
      item.manifest.id === 'lsp.tailwindcss' ? { ...item, installState: 'not-installed' } : item,
    ),
  };

  host.syncSnapshot(monaco, notInstalledSnap);
  assert.equal(tailwindActivated, 0);
  assert.equal(host.isExtensionActive('lsp.tailwindcss'), false);
  assert.equal(host.isExtensionActive('builtin.jsx-auto-close'), false);
  assert.equal(host.isExtensionActive(emmetExtension.id), true);
  host.disposeAll();
});

test('emmet P0: context guards, HTML embedded <style>/<script> routing, dynamic indent, and settings toggles', async () => {
  function makeMultilineModel(
    content: string,
    languageId: string,
    path: string,
    options: { insertSpaces: boolean; tabSize: number } = { insertSpaces: true, tabSize: 2 },
  ): Monaco.editor.ITextModel {
    const lines = content.split('\n');
    const stub = {
      getLanguageId: () => languageId,
      getOptions: () => options,
      getLineContent: (lineNumber: number) => lines[lineNumber - 1] ?? '',
      getValueInRange: (range: Monaco.IRange) => {
        const out: string[] = [];
        for (let ln = range.startLineNumber; ln <= range.endLineNumber; ln += 1) {
          const raw = lines[ln - 1] ?? '';
          const s = ln === range.startLineNumber ? Math.max(0, range.startColumn - 1) : 0;
          const e = ln === range.endLineNumber ? Math.max(0, range.endColumn - 1) : raw.length;
          out.push(raw.slice(s, e));
        }
        return out.join('\n');
      },
      uri: { toString: () => `atelier://proj-1${path}`, path },
    };
    return stub as unknown as Monaco.editor.ITextModel;
  }

  // 1. Lexical context guards: comments, strings, open tag attributes suppressed; JSX children allowed
  const tsxModel = makeMultilineModel(
    [
      'export function Demo() {',
      '  // ul>li*2',
      '  const s = "div.card";',
      '  return (',
      '    <div className="a.b">',
      '      h1>li*3',
      '    </div>',
      '  );',
      '}',
    ].join('\n'),
    'typescript',
    '/src/Demo.tsx',
  );
  assert.equal(isInSuppressedContext(tsxModel, 2, 6, { isJsx: true, isStyle: false }), true);
  assert.equal(isInSuppressedContext(tsxModel, 3, 14, { isJsx: true, isStyle: false }), true);
  assert.equal(isInSuppressedContext(tsxModel, 5, 21, { isJsx: true, isStyle: false }), true);
  assert.equal(isInSuppressedContext(tsxModel, 6, 7, { isJsx: true, isStyle: false }), false);

  // 2. CSS block guard ignores braces inside comments and strings
  const cssModel = makeMultilineModel(
    ['/* { fake open brace */', '.outside', '.card {', '  content: "}";', '  db!', '}'].join('\n'),
    'css',
    '/src/app.css',
  );
  assert.equal(
    isInsideCssDeclarationBlock(cssModel, { lineNumber: 2, column: 9 } as Monaco.Position),
    false,
  );
  assert.equal(
    isInsideCssDeclarationBlock(cssModel, { lineNumber: 5, column: 6 } as Monaco.Position),
    true,
  );
  assert.equal(
    expandEmmetAbbreviation('db!', { isJsx: false, isStyle: true, language: 'css' }),
    'display: block !important;',
  );
  assert.equal(
    expandEmmetAbbreviation('w100%', { isJsx: false, isStyle: true, language: 'css' }),
    'width: 100%;',
  );

  // 3. HTML embedded <style> / <script> detection
  const htmlModel = makeMultilineModel(
    [
      '<html>',
      '  <style>',
      '    .box { df }',
      '  </style>',
      '  <script>',
      '    const x = ul>li;',
      '  </script>',
      '  <body>',
      '    div.ok',
      '  </body>',
      '</html>',
    ].join('\n'),
    'html',
    '/index.html',
  );
  assert.equal(
    detectHtmlEmbeddedMode(htmlModel, { lineNumber: 3, column: 14 } as Monaco.Position),
    'style',
  );
  assert.equal(
    detectHtmlEmbeddedMode(htmlModel, { lineNumber: 6, column: 20 } as Monaco.Position),
    'script',
  );
  assert.equal(
    detectHtmlEmbeddedMode(htmlModel, { lineNumber: 9, column: 11 } as Monaco.Position),
    'markup',
  );

  // 4. Dynamic model indent (4 spaces & Tab)
  const fourSpaceModel = makeMultilineModel('div>span', 'html', '/a.html', {
    insertSpaces: true,
    tabSize: 4,
  });
  const tabModel = makeMultilineModel('div>span', 'html', '/b.html', {
    insertSpaces: false,
    tabSize: 2,
  });
  assert.equal(resolveModelIndent(fourSpaceModel), '    ');
  assert.equal(resolveModelIndent(tabModel), '\t');
  const expanded4 = expandEmmetAbbreviation('ul>li*2', {
    isJsx: false,
    isStyle: false,
    indent: resolveModelIndent(fourSpaceModel),
  });
  assert.ok(expanded4?.includes('\n    <li>'));

  // 5. showAbbreviationSuggestions setting toggle disables completion suggestions live
  const { monaco, completionProviders } = createFakeMonacoHarness();
  let currentSettings: Record<string, unknown> = {
    triggerExpansionOnTab: true,
    showAbbreviationSuggestions: true,
  };
  let settingsListener: ((next: Readonly<Record<string, unknown>>) => void) | undefined;
  const disposable = emmetExtension.activate({
    monaco,
    getActiveModelContext: () => undefined,
    getSettings: () => currentSettings,
    onDidChangeSettings: (fn) => {
      settingsListener = fn;
      return { dispose() {} };
    },
    onDidMountEditor: () => ({ dispose() {} }),
  });

  const tsProvider = completionProviders.find((p) => p.language === 'typescript')?.provider;
  assert.ok(tsProvider);
  const resOn = await tsProvider.provideCompletionItems(
    tsxModel,
    { lineNumber: 6, column: 14 } as Monaco.Position,
    {} as Monaco.languages.CompletionContext,
    {} as Monaco.CancellationToken,
  );
  assert.equal(resOn?.suggestions.length, 1);

  currentSettings = { triggerExpansionOnTab: true, showAbbreviationSuggestions: false };
  settingsListener?.(currentSettings);
  const resOff = await tsProvider.provideCompletionItems(
    tsxModel,
    { lineNumber: 6, column: 14 } as Monaco.Position,
    {} as Monaco.languages.CompletionContext,
    {} as Monaco.CancellationToken,
  );
  assert.equal(resOff, null);

  disposable.dispose();
});

test('emmet P1: multi-cursor atomic Tab expansion, JSX bare tag Tab, wrapSelection, and JSX attribute normalization', () => {
  // P1-2: bare known tag allowed on explicit Tab (allowBareKnownTag: true), blocked in autocomplete
  assert.equal(
    expandEmmetAbbreviation('div', { isJsx: true, isStyle: false, allowBareKnownTag: false }),
    null,
  );
  const bareDiv = expandEmmetAbbreviation('div', {
    isJsx: true,
    isStyle: false,
    allowBareKnownTag: true,
  });
  assert.equal(bareDiv, '<div>${1}</div>');

  // P1-4: JSX attribute camelCasing + Fragment shorthand
  const jsxAttrs = expandEmmetAbbreviation('label[for=email]+input[tabindex=0 readonly]', {
    isJsx: true,
    isStyle: false,
  });
  assert.ok(jsxAttrs?.includes('htmlFor="email"'));
  assert.ok(jsxAttrs?.includes('tabIndex="0"'));
  assert.ok(jsxAttrs?.includes('readOnly'));
  assert.equal(expandEmmetAbbreviation('frag', { isJsx: true, isStyle: false }), '<>${1}</>');

  // P1-3: wrapSelectionWithEmmet preserves indentation & JSX className
  const jsxSource = ['function App() {', '  return (', '    <span>Hi</span>', '  );', '}'].join(
    '\n',
  );
  const wrapModel = {
    getLanguageId: () => 'typescript',
    getLineContent: (ln: number) => jsxSource.split('\n')[ln - 1] ?? '',
    getLineCount: () => jsxSource.split('\n').length,
    getValueInRange: (r: Monaco.IRange) => {
      const lines = jsxSource.split('\n');
      return (lines[r.startLineNumber - 1] ?? '').slice(r.startColumn - 1, r.endColumn - 1);
    },
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/src/App.tsx', path: '/src/App.tsx' },
  } as unknown as Monaco.editor.ITextModel;
  const wrapped = wrapSelectionWithEmmet(
    wrapModel,
    { startLineNumber: 3, startColumn: 5, endLineNumber: 3, endColumn: 20 } as Monaco.IRange,
    'section.card',
  );
  assert.ok(wrapped?.includes('<section className="card">'));
  assert.ok(wrapped?.includes('<span>Hi</span>'));

  // P1-1: multi-cursor Tab expansion issues a single atomic executeEdits call
  const { monaco } = createFakeMonacoHarness();
  const monacoWithRange = {
    ...monaco,
    KeyCode: { Tab: 2 },
    Range: class {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    },
  } as unknown as typeof Monaco;

  const actions: Array<{ id: string; run: (ed: Monaco.editor.ICodeEditor) => void }> = [];
  let mountCb: ((ed: Monaco.editor.IStandaloneCodeEditor) => Monaco.IDisposable) | undefined;
  const disposable = emmetExtension.activate({
    monaco: monacoWithRange,
    getActiveModelContext: () => undefined,
    getSettings: () => ({ triggerExpansionOnTab: true, showAbbreviationSuggestions: true }),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => {
      mountCb = cb;
      return { dispose() {} };
    },
  });

  const multiLines = ['<ul>', '  li.a', '  li.b', '  li.c', '</ul>'];
  const multiModel = {
    getLanguageId: () => 'html',
    getLineContent: (ln: number) => multiLines[ln - 1] ?? '',
    getLineCount: () => multiLines.length,
    getValueInRange: (r: Monaco.IRange) =>
      multiLines.slice(r.startLineNumber - 1, r.endLineNumber).join('\n'),
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/index.html', path: '/index.html' },
  } as unknown as Monaco.editor.ITextModel;

  const editBatches: Array<{
    source: string;
    edits: Monaco.editor.IIdentifiedSingleEditOperation[];
  }> = [];
  const fakeMultiEditor = {
    addAction: (desc: { id: string; run: (ed: Monaco.editor.ICodeEditor) => void }) => {
      actions.push(desc);
      return { dispose() {} };
    },
    getModel: () => multiModel,
    getSelections: () => [
      { isEmpty: () => true, getPosition: () => ({ lineNumber: 2, column: 7 }) },
      { isEmpty: () => true, getPosition: () => ({ lineNumber: 3, column: 7 }) },
      { isEmpty: () => true, getPosition: () => ({ lineNumber: 4, column: 7 }) },
    ],
    getSelection: () => null,
    getContribution: () => null,
    executeEdits: (source: string, edits: Monaco.editor.IIdentifiedSingleEditOperation[]) => {
      editBatches.push({ source, edits });
      return true;
    },
    trigger: () => {},
  } as unknown as Monaco.editor.IStandaloneCodeEditor;

  const mounted = mountCb?.(fakeMultiEditor);
  const tabAction = actions.find((a) => a.id === 'atelier.emmet.expandAbbreviation');
  assert.ok(tabAction);
  tabAction.run(fakeMultiEditor);

  assert.equal(editBatches.length, 1);
  assert.equal(editBatches[0]?.source, 'atelier.emmet');
  assert.equal(editBatches[0]?.edits.length, 3);
  assert.equal(editBatches[0]?.edits[0]?.text, '<li class="a"></li>');
  assert.equal(editBatches[0]?.edits[1]?.text, '<li class="b"></li>');
  assert.equal(editBatches[0]?.edits[2]?.text, '<li class="c"></li>');

  mounted?.dispose();
  disposable.dispose();
});

test('emmet P2: structural tag actions, safe math & numeric increment, defaultLang, and Vue SFC routing', () => {
  // P2-1: Balance Outward / Inward, Match Tag Pair, Remove Tag, Split/Join Tag
  const markup = '<div class="card"><span>Hello</span></div>';
  const helloOffset = markup.indexOf('Hello') + 2;
  const out1 = computeBalanceOutward(markup, helloOffset, helloOffset);
  assert.ok(out1);
  assert.equal(markup.slice(out1.start, out1.end), 'Hello');
  const out2 = computeBalanceOutward(markup, out1.start, out1.end);
  assert.ok(out2);
  assert.equal(markup.slice(out2.start, out2.end), '<span>Hello</span>');
  const out3 = computeBalanceOutward(markup, out2.start, out2.end);
  assert.ok(out3);
  assert.equal(markup.slice(out3.start, out3.end), markup);

  const in1 = computeBalanceInward(markup, out3.start, out3.end);
  assert.ok(in1);
  assert.equal(markup.slice(in1.start, in1.end), '<span>Hello</span>');

  const pairOffset = computeMatchTagPairOffset(markup, 2);
  assert.equal(pairOffset, markup.indexOf('</div>'));

  const removed = computeRemoveTagResult(markup, helloOffset);
  assert.ok(removed);
  assert.equal(
    markup.slice(0, removed.start) + removed.replacement + markup.slice(removed.end),
    '<div class="card">Hello</div>',
  );

  // Non-empty tag must NOT be silently emptied by Split/Join; empty paired tag joins cleanly.
  assert.equal(computeSplitJoinTagResult(markup, helloOffset), null);
  const emptyJoined = computeSplitJoinTagResult('<div class="card"><span></span></div>', 22);
  assert.ok(emptyJoined);
  assert.equal(emptyJoined.replacement, '<span />');
  const split = computeSplitJoinTagResult('<Box className="a" />', 3);
  assert.ok(split);
  assert.equal(split.replacement, '<Box className="a"></Box>');

  // P2-2: Safe math evaluator & numeric increment/decrement
  assert.equal(evaluateSafeMathExpression('16*3+2'), 50);
  assert.equal(evaluateSafeMathExpression('(10 + 2) / 4'), 3);
  assert.equal(evaluateSafeMathExpression('10 / 0'), null);
  assert.equal(evaluateSafeMathExpression('alert(1)'), null);

  const extractedMath = extractMathExpressionBeforeCursor('width: 16*3', 12);
  assert.ok(extractedMath);
  assert.equal(extractedMath.expr, '16*3');

  const inc1 = computeIncrementNumberAtCursor('font-size: 14px;', 14, 1);
  assert.ok(inc1);
  assert.equal(inc1.replacement, '15');
  const dec01 = computeIncrementNumberAtCursor('opacity: 0.5;', 12, -0.1);
  assert.ok(dec01);
  assert.equal(dec01.replacement, '0.4');
  const inc10 = computeIncrementNumberAtCursor('width: 100px;', 10, 10);
  assert.ok(inc10);
  assert.equal(inc10.replacement, '110');

  // P2-3: defaultLang variable injected into ! boilerplate
  const zhDoc = expandEmmetAbbreviation('!', {
    isJsx: false,
    isStyle: false,
    defaultLang: 'zh-CN',
  });
  assert.ok(zhDoc?.includes('<html lang="zh-CN">'));

  // P2-4: Vue SFC multi-block routing (<template>, <style lang="scss">, <script lang="ts">)
  const vueLines = [
    '<template>',
    '  div.hero',
    '</template>',
    '<script setup lang="ts">',
    '  const x = ul>li;',
    '</script>',
    '<style scoped lang="scss">',
    '  .hero { df }',
    '</style>',
  ];
  const vueModel = {
    getLanguageId: () => 'html',
    getLineContent: (ln: number) => vueLines[ln - 1] ?? '',
    getLineCount: () => vueLines.length,
    getValueInRange: (r: Monaco.IRange) =>
      vueLines.slice(r.startLineNumber - 1, r.endLineNumber).join('\n'),
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/src/Hero.vue', path: '/src/Hero.vue' },
  } as unknown as Monaco.editor.ITextModel;

  assert.deepEqual(
    detectEmbeddedBlockContext(vueModel, { lineNumber: 2, column: 11 } as Monaco.Position),
    { mode: 'markup', styleLanguage: 'css' },
  );
  assert.deepEqual(
    detectEmbeddedBlockContext(vueModel, { lineNumber: 5, column: 18 } as Monaco.Position),
    { mode: 'script', styleLanguage: 'css' },
  );
  assert.deepEqual(
    detectEmbeddedBlockContext(vueModel, { lineNumber: 8, column: 13 } as Monaco.Position),
    { mode: 'style', styleLanguage: 'scss' },
  );
});

test('emmet audit regressions: split/join safety, JSX Tab context, JSX attrs, wrap sentinel, multi-cursor overlap, deep SFC, regex/template/generic guards, and math boundaries', () => {
  // 1. Critical #1: Split/Join rejects non-empty tags and JSX fragments.
  assert.equal(computeSplitJoinTagResult('<span>Keep me</span>', 8), null);
  assert.equal(computeSplitJoinTagResult('<></>', 2), null);
  const joinedEmpty = computeSplitJoinTagResult('<section className="x">   </section>', 10);
  assert.ok(joinedEmpty);
  assert.equal(joinedEmpty.replacement, '<section className="x" />');

  // 2. Critical #2: TSX bare-tag Tab guard (reject JS positions, allow JSX text positions).
  const tsxLines = [
    'const a = 1;',
    'return div',
    'function p() {}',
    'const fn = () => div;',
    'const ok = x > div;',
    'export function Demo() {',
    '  return (',
    '    <div>',
    '      p',
    '      <span>{ p }</span>',
    '    </div>',
    '  );',
    '}',
  ];
  const tsxModel = {
    getLanguageId: () => 'typescript',
    getLineContent: (ln: number) => tsxLines[ln - 1] ?? '',
    getLineCount: () => tsxLines.length,
    getValueInRange: (r: Monaco.IRange) => {
      const slice = tsxLines.slice(r.startLineNumber - 1, r.endLineNumber);
      if (slice.length === 0) return '';
      const lastIdx = slice.length - 1;
      const last = slice[lastIdx] ?? '';
      slice[lastIdx] = last.slice(0, Math.max(0, r.endColumn - 1));
      if (r.startColumn > 1 && slice[0] !== undefined) {
        slice[0] = slice[0].slice(r.startColumn - 1);
      }
      return slice.join('\n');
    },
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/src/Demo.tsx', path: '/src/Demo.tsx' },
  } as unknown as Monaco.editor.ITextModel;

  // JS positions must be false (including arrow `=>` and comparison `>`)
  assert.equal(isLikelyJsxTextContext(tsxModel, 1, 7), false); // const |a
  assert.equal(isLikelyJsxTextContext(tsxModel, 2, 8), false); // return |div
  assert.equal(isLikelyJsxTextContext(tsxModel, 3, 10), false); // function |p
  assert.equal(isLikelyJsxTextContext(tsxModel, 4, 18), false); // const fn = () => |div
  assert.equal(isLikelyJsxTextContext(tsxModel, 5, 16), false); // const ok = x > |div
  assert.equal(isLikelyJsxTextContext(tsxModel, 10, 15), false); // <span>{ |p }</span>
  // JSX text position inside <div> must be true
  assert.equal(isLikelyJsxTextContext(tsxModel, 9, 7), true); // inside <div>: |p

  // 3. Important #3: normalizeJsxAttributes only rewrites exact attribute names, never data-* or quoted values.
  const dataReadonly = expandEmmetAbbreviation('div[data-readonly=true]', {
    isJsx: true,
    isStyle: false,
  });
  assert.ok(dataReadonly?.includes('data-readonly="true"'));
  assert.ok(!dataReadonly?.includes('data-readOnly'));

  const classReadonly = expandEmmetAbbreviation('div.readonly[title="tabindex=1"][readonly]', {
    isJsx: true,
    isStyle: false,
  });
  assert.ok(classReadonly?.includes('className="readonly"'));
  assert.ok(classReadonly?.includes('title="tabindex=1"'));
  assert.ok(classReadonly?.includes('readOnly'));

  // 4. Important #4: wrapSelectionWithEmmet preserves user `${1:hi}` verbatim & refuses CSS/script.
  const wrapTsxLines = ['  const s = `${1:hi}`;'];
  const wrapTsxModel = {
    getLanguageId: () => 'typescript',
    getLineContent: (ln: number) => wrapTsxLines[ln - 1] ?? '',
    getLineCount: () => 1,
    getValueInRange: () => wrapTsxLines[0] ?? '',
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/src/App.tsx', path: '/src/App.tsx' },
  } as unknown as Monaco.editor.ITextModel;
  const wrappedCode = wrapSelectionWithEmmet(
    wrapTsxModel,
    { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 23 },
    'div.box',
  );
  assert.ok(wrappedCode?.includes('const s = `${1:hi}`;'));

  const cssWrapModel = {
    getLanguageId: () => 'css',
    getLineContent: () => 'color: red;',
    getLineCount: () => 1,
    getValueInRange: () => 'color: red;',
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/app.css', path: '/app.css' },
  } as unknown as Monaco.editor.ITextModel;
  assert.equal(
    wrapSelectionWithEmmet(
      cssWrapModel,
      { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 12 },
      'div',
    ),
    null,
  );

  // 5. Important #5: Multi-cursor Tab deduplicates identical ranges & falls back on overlapping ranges.
  const actions: Array<{ id: string; run: (ed: Monaco.editor.ICodeEditor) => void }> = [];
  let mountCb:
    | ((editor: Monaco.editor.IStandaloneCodeEditor) => Monaco.IDisposable | void)
    | undefined;
  const mockMonaco = {
    KeyCode: { Tab: 2 },
    Range: class {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    },
    Selection: class {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    },
    languages: {
      CompletionItemKind: { Snippet: 27 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      registerCompletionItemProvider: () => ({ dispose() {} }),
    },
  } as unknown as typeof Monaco;

  const extDisp = emmetExtension.activate({
    monaco: mockMonaco,
    getActiveModelContext: () => undefined,
    getSettings: () => ({ triggerExpansionOnTab: true, showAbbreviationSuggestions: true }),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => {
      mountCb = cb;
      return { dispose() {} };
    },
  });

  const overlapLines = ['div>span'];
  const overlapModel = {
    getLanguageId: () => 'html',
    getLineContent: (ln: number) => overlapLines[ln - 1] ?? '',
    getLineCount: () => 1,
    getValueInRange: () => '',
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/index.html', path: '/index.html' },
  } as unknown as Monaco.editor.ITextModel;

  let nativeTabCalls = 0;
  const multiEditBatches: Monaco.editor.IIdentifiedSingleEditOperation[][] = [];
  let activeSelections = [
    { isEmpty: () => true, getPosition: () => ({ lineNumber: 1, column: 4 }) }, // `div` (1..4)
    { isEmpty: () => true, getPosition: () => ({ lineNumber: 1, column: 9 }) }, // `div>span` (1..9) -> overlaps!
  ];
  const fakeOverlapEditor = {
    addAction: (desc: { id: string; run: (ed: Monaco.editor.ICodeEditor) => void }) => {
      actions.push(desc);
      return { dispose() {} };
    },
    getModel: () => overlapModel,
    getSelections: () => activeSelections,
    getSelection: () => null,
    getContribution: () => null,
    executeEdits: (_source: string, edits: Monaco.editor.IIdentifiedSingleEditOperation[]) => {
      multiEditBatches.push(edits);
      return true;
    },
    trigger: (_src: string, handlerId: string) => {
      if (handlerId === 'tab') nativeTabCalls += 1;
    },
  } as unknown as Monaco.editor.IStandaloneCodeEditor;

  const mounted = mountCb?.(fakeOverlapEditor);
  const tabAction = actions.find((a) => a.id === 'atelier.emmet.expandAbbreviation');
  assert.ok(tabAction);
  tabAction.run(fakeOverlapEditor);
  assert.equal(multiEditBatches.length, 0);
  assert.equal(nativeTabCalls, 1);

  // Duplicate identical cursors should deduplicate into 1 edit
  activeSelections = [
    { isEmpty: () => true, getPosition: () => ({ lineNumber: 1, column: 9 }) },
    { isEmpty: () => true, getPosition: () => ({ lineNumber: 1, column: 9 }) },
  ];
  tabAction.run(fakeOverlapEditor);
  assert.equal(multiEditBatches.length, 1);
  assert.equal(multiEditBatches[0]?.length, 1);
  mounted?.dispose();
  extDisp.dispose();

  // 6. Important #6: detectEmbeddedBlockContext handles >60 lines, HTML comments, and string literals in <script>.
  const deepLines = [
    '<!-- <script> -->',
    '<div>ok</div>',
    '<script>',
    "  const fakeClose = '</script>';",
    ...Array.from({ length: 80 }, (_, idx) => `  const line${idx} = ${idx};`),
    '  const x = ul>li;',
    '</script>',
  ];
  const deepModel = {
    getLanguageId: () => 'html',
    getLineContent: (ln: number) => deepLines[ln - 1] ?? '',
    getLineCount: () => deepLines.length,
    getValueInRange: (r: Monaco.IRange) =>
      deepLines.slice(r.startLineNumber - 1, r.endLineNumber).join('\n'),
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/deep.html', path: '/deep.html' },
  } as unknown as Monaco.editor.ITextModel;

  assert.equal(
    detectEmbeddedBlockContext(deepModel, { lineNumber: 2, column: 6 } as Monaco.Position).mode,
    'markup',
  );
  assert.equal(
    detectEmbeddedBlockContext(deepModel, { lineNumber: 85, column: 18 } as Monaco.Position).mode,
    'script',
  );

  // 7. Important #7: isInSuppressedContext handles nested template literals, regex with backtick, and TS generics.
  const complexTsx = [
    "const s = `a ${b ? `c` : 'd'}`;",
    'const re = /`/;',
    'const list: Array<string> = [];',
    'if (a < b && c > d) {}',
    'return (',
    '  div.ok',
    ');',
  ];
  const complexModel = {
    getLanguageId: () => 'typescript',
    getLineContent: (ln: number) => complexTsx[ln - 1] ?? '',
    getLineCount: () => complexTsx.length,
    getValueInRange: (r: Monaco.IRange) => {
      const slice = complexTsx.slice(r.startLineNumber - 1, r.endLineNumber);
      const lastIdx = slice.length - 1;
      if (lastIdx >= 0) {
        slice[lastIdx] = (slice[lastIdx] ?? '').slice(0, Math.max(0, r.endColumn - 1));
      }
      return slice.join('\n');
    },
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/src/Complex.tsx', path: '/src/Complex.tsx' },
  } as unknown as Monaco.editor.ITextModel;
  assert.equal(isInSuppressedContext(complexModel, 6, 3, { isJsx: true, isStyle: false }), false);

  // 8. Important #8: SCSS/LESS // { line comments do not fool isInsideCssDeclarationBlock.
  const scssLines = ['// .fake {', '.real', '  df'];
  const scssModel = {
    getLanguageId: () => 'scss',
    getLineContent: (ln: number) => scssLines[ln - 1] ?? '',
    getLineCount: () => scssLines.length,
    getValueInRange: (r: Monaco.IRange) =>
      scssLines.slice(r.startLineNumber - 1, r.endLineNumber).join('\n'),
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/styles.scss', path: '/styles.scss' },
  } as unknown as Monaco.editor.ITextModel;
  assert.equal(
    isInsideCssDeclarationBlock(scssModel, { lineNumber: 3, column: 5 } as Monaco.Position, {
      allowLineComments: true,
    }),
    false,
  );

  // 9. Important #9: tokenizeMarkupTags handles JSX fragments and ignores TS generics/comparisons.
  const fragSource =
    'const m: Record<string, number> = {}; if (a < b && c > d) {} <><span>Hi</span></>';
  const hiOffset = fragSource.indexOf('Hi') + 1;
  const b1 = computeBalanceOutward(fragSource, hiOffset, hiOffset);
  assert.ok(b1);
  assert.equal(fragSource.slice(b1.start, b1.end), 'Hi');
  const b2 = computeBalanceOutward(fragSource, b1.start, b1.end);
  assert.ok(b2);
  assert.equal(fragSource.slice(b2.start, b2.end), '<span>Hi</span>');
  const b3 = computeBalanceOutward(fragSource, b2.start, b2.end);
  assert.ok(b3);
  assert.equal(fragSource.slice(b3.start, b3.end), '<><span>Hi</span></>');

  // 10. Important #10: Math extraction rejects ISO dates & identifiers, supports leading unary minus; increment ignores date hyphen.
  assert.equal(extractMathExpressionBeforeCursor('const d = 2026-12-21', 21), null);
  assert.equal(extractMathExpressionBeforeCursor('const v1-2', 11), null);
  const unaryMath = extractMathExpressionBeforeCursor('offset: -5+3', 13);
  assert.ok(unaryMath);
  assert.equal(unaryMath.expr, '-5+3');
  assert.equal(evaluateSafeMathExpression(unaryMath.expr), -2);
  assert.equal(evaluateSafeMathExpression('-5'), null);

  const dateInc = computeIncrementNumberAtCursor('2026-12-21', 7, 1);
  assert.ok(dateInc);
  assert.equal(dateInc.replacement, '13');
  const negInc = computeIncrementNumberAtCursor('margin: -10px;', 11, 1);
  assert.ok(negInc);
  assert.equal(negInc.replacement, '-9');
});

test('M3: MonacoModeCoordinator yields builtin formatting and runFormatOnSave enforces version guard & timeout fallback', async () => {
  const prettierManifest = BUILTIN_EDITOR_EXTENSIONS.find((m) => m.id === 'formatter.prettier');
  assert.ok(prettierManifest);

  const makeSnapshot = (enabled: boolean, formatOnSave = true): EditorExtensionsSnapshot => ({
    projectId: 'proj-1',
    updatedAt: '2026-12-21T06:15:00Z',
    items: [
      {
        manifest: prettierManifest,
        globalEnabled: enabled,
        projectOverride: null,
        effectiveEnabled: enabled,
        recommended: true,
        installState: 'workspace-local',
        effectiveSettings: { formatOnSave },
      },
    ],
  });

  // 1. Built-in CSS/HTML/JSON formatting yields when Prettier is enabled, restores when disabled.
  const cssConfig: Record<string, unknown> = {
    documentFormattingEdits: true,
    documentRangeFormattingEdits: true,
  };
  const htmlConfig: Record<string, unknown> = {
    documentFormattingEdits: true,
    documentRangeFormattingEdits: true,
  };
  const jsonConfig: Record<string, unknown> = {
    documentFormattingEdits: true,
    documentRangeFormattingEdits: true,
  };
  const fakeMonaco = {
    css: {
      cssDefaults: {
        modeConfiguration: cssConfig,
        setModeConfiguration: (next: Record<string, unknown>) => Object.assign(cssConfig, next),
      },
      scssDefaults: { modeConfiguration: { ...cssConfig }, setModeConfiguration: () => {} },
      lessDefaults: { modeConfiguration: { ...cssConfig }, setModeConfiguration: () => {} },
    },
    html: {
      htmlDefaults: {
        modeConfiguration: htmlConfig,
        setModeConfiguration: (next: Record<string, unknown>) => Object.assign(htmlConfig, next),
      },
    },
    json: {
      jsonDefaults: {
        modeConfiguration: jsonConfig,
        setModeConfiguration: (next: Record<string, unknown>) => Object.assign(jsonConfig, next),
      },
    },
  } as unknown as typeof Monaco;

  syncMonacoBuiltinFormattingCoordination(fakeMonaco, makeSnapshot(true));
  assert.equal(cssConfig.documentFormattingEdits, false);
  assert.equal(htmlConfig.documentFormattingEdits, false);
  assert.equal(jsonConfig.documentFormattingEdits, false);

  syncMonacoBuiltinFormattingCoordination(fakeMonaco, makeSnapshot(false));
  assert.equal(cssConfig.documentFormattingEdits, true);
  assert.equal(htmlConfig.documentFormattingEdits, true);
  assert.equal(jsonConfig.documentFormattingEdits, true);

  assert.equal(shouldFormatOnSave(makeSnapshot(true, true), 'src/App.tsx', 'typescript'), true);
  assert.equal(shouldFormatOnSave(makeSnapshot(true, false), 'src/App.tsx', 'typescript'), false);

  // 2. runFormatOnSave happy path: flushes sync, applies edits via executeEdits, returns formatted value.
  let buffer = 'const a=1\n';
  let version = 1;
  let flushed = 0;
  let editSources: string[] = [];
  const fakeModel = {
    isDisposed: () => false,
    getVersionId: () => version,
    getValue: () => buffer,
    getOptions: () => ({ tabSize: 2, insertSpaces: true }),
  } as unknown as Monaco.editor.ITextModel;
  const fakeEditor = {
    getModel: () => fakeModel,
    getValue: () => buffer,
    executeEdits: (source: string, edits: Monaco.editor.IIdentifiedSingleEditOperation[]) => {
      editSources.push(source);
      if (typeof edits[0]?.text === 'string') {
        buffer = edits[0].text;
        version += 1;
      }
      return true;
    },
  };

  const saved1 = await runFormatOnSave({
    editor: fakeEditor,
    projectId: 'proj-1',
    filePath: 'src/App.tsx',
    snapshot: makeSnapshot(true, true),
    monacoLanguage: 'typescript',
    flushSyncNow: async () => {
      flushed += 1;
    },
    formatRequest: async () => ({
      formatted: true,
      formatterId: 'formatter.prettier',
      edits: [
        { range: { line: 1, column: 1, endLine: 2, endColumn: 1 }, newText: 'const a = 1;\n' },
      ],
    }),
  });
  assert.equal(flushed, 1);
  assert.equal(saved1, 'const a = 1;\n');
  assert.deepEqual(editSources, ['atelier.formatOnSave']);

  // 3. Stale-response race protection: user edits while format is in flight -> edits discarded!
  buffer = 'const b=2\n';
  editSources = [];
  const savedStale = await runFormatOnSave({
    editor: fakeEditor,
    projectId: 'proj-1',
    filePath: 'src/App.tsx',
    snapshot: makeSnapshot(true, true),
    monacoLanguage: 'typescript',
    formatRequest: async () => {
      // Simulate user typing while request is in flight
      buffer = 'const b=200\n';
      version += 1;
      return {
        formatted: true,
        formatterId: 'formatter.prettier',
        edits: [
          { range: { line: 1, column: 1, endLine: 2, endColumn: 1 }, newText: 'const b = 2;\n' },
        ],
      };
    },
  });
  assert.equal(editSources.length, 0);
  assert.equal(savedStale, 'const b=200\n');

  // 4. Hard timeout fallback: never blocks save.
  buffer = 'const c=3\n';
  const savedTimeout = await runFormatOnSave({
    editor: fakeEditor,
    projectId: 'proj-1',
    filePath: 'src/App.tsx',
    snapshot: makeSnapshot(true, true),
    monacoLanguage: 'typescript',
    timeoutMs: 25,
    formatRequest: (_pid, _req, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
  });
  assert.equal(savedTimeout, 'const c=3\n');
});

test('M3: partitionWorkspaceEditByOpenModels separates open Monaco tabs from closed disk files', () => {
  const openUri = 'atelier://proj-1/src/open.ts';
  const fakeMonaco = {
    Uri: {
      from: (parts: { scheme: string; authority?: string; path?: string }) => ({
        toString: () => `${parts.scheme}://${parts.authority ?? ''}${parts.path ?? ''}`,
      }),
    },
    editor: {
      getModels: () => [{ uri: { toString: () => openUri } }],
    },
  } as unknown as Pick<typeof Monaco, 'Uri' | 'editor'>;

  const { openEdits, closedChanges } = partitionWorkspaceEditByOpenModels(fakeMonaco, 'proj-1', {
    changes: [
      {
        path: 'src/open.ts',
        edits: [{ range: { line: 2, column: 3, endLine: 2, endColumn: 6 }, newText: 'nextName' }],
      },
      {
        path: 'src/closed.ts',
        edits: [{ range: { line: 5, column: 1, endLine: 5, endColumn: 4 }, newText: 'nextName' }],
      },
    ],
  });

  assert.equal(openEdits.length, 1);
  assert.equal(openEdits[0]?.resource.toString(), openUri);
  assert.equal(openEdits[0]?.textEdit.text, 'nextName');
  assert.equal(closedChanges.length, 1);
  assert.equal(closedChanges[0]?.path, 'src/closed.ts');
});

test('M4: scanTodoHighlights detects comment markers accurately without false positives or scope mis-highlighting', async () => {
  const { scanTodoHighlights, todoHighlightExtension } =
    await import('../extensions/todo-highlight');
  const sample = [
    '// TODO(todo): wire retry backoff',
    '/* FIXME(auth): handle expired token */',
    '# NOTE: python comment',
    'const total = count * price; const note = "hello";',
    'const url = "https://example.com/bug fix";',
    'const color = "#fff"; const todo = 1;',
    '/** @param x BUG(bug-123): off by one */',
  ].join('\n');
  const hits = scanTodoHighlights(sample);
  assert.equal(hits.length, 4);
  assert.equal(hits[0]?.kind, 'todo');
  assert.equal(hits[0]?.lineNumber, 1);
  // '// TODO(todo):' -> TODO starts at column 4, ends at column 8 (not inside '(todo)')
  assert.equal(hits[0]?.startColumn, 4);
  assert.equal(hits[0]?.endColumn, 8);
  assert.equal(hits[1]?.kind, 'fixme');
  assert.equal(hits[1]?.lineNumber, 2);
  assert.equal(hits[2]?.kind, 'note');
  assert.equal(hits[2]?.lineNumber, 3);
  assert.equal(hits[3]?.kind, 'fixme');
  assert.equal(hits[3]?.lineNumber, 7);
  assert.equal(hits[3]?.startColumn, 14);
  assert.equal(hits[3]?.endColumn, 17);

  // Verify extension activation & clean disposal clears editor decorations.
  const appliedCounts: number[] = [];
  let mountCb:
    | ((
        editor: import('monaco-editor').editor.IStandaloneCodeEditor,
      ) => import('monaco-editor').IDisposable)
    | undefined;
  const extSub = todoHighlightExtension.activate({
    monaco: {} as typeof import('monaco-editor'),
    getActiveModelContext: () => undefined,
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => {
      mountCb = cb;
      return { dispose() {} };
    },
  });
  const fakeEditor = {
    getModel: () => ({
      isDisposed: () => false,
      getLineCount: () => 1,
      getValue: () => '// TODO: test decoration',
      onDidChangeContent: () => ({ dispose() {} }),
    }),
    createDecorationsCollection: () => ({
      set: (next: unknown[]) => {
        appliedCounts.push(next.length);
      },
      clear: () => {
        appliedCounts.push(0);
      },
    }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;
  const editorSub = mountCb?.(fakeEditor);
  assert.deepEqual(
    appliedCounts,
    [],
    'model switch must debounce TODO scan off the synchronous path',
  );
  await new Promise((resolve) => setTimeout(resolve, 260));
  assert.deepEqual(appliedCounts, [1]);
  editorSub?.dispose();
  assert.deepEqual(appliedCounts, [1, 0]);
  extSub.dispose();
});

test('M4: jsonSchemasExtension registers offline schemas on monaco.json.jsonDefaults and restores on dispose', async () => {
  const { jsonSchemasExtension, BUILTIN_OFFLINE_JSON_SCHEMAS } =
    await import('../extensions/json-schemas');
  const customSchema = {
    uri: 'https://example.com/custom.json',
    fileMatch: ['custom.json'],
    schema: { type: 'object' },
  };
  let options: {
    validate?: boolean;
    allowComments?: boolean;
    schemas?: readonly (typeof customSchema)[];
  } = {
    validate: true,
    allowComments: false,
    schemas: [customSchema],
  };
  const mockMonaco = {
    json: {
      jsonDefaults: {
        get diagnosticsOptions() {
          return options;
        },
        setDiagnosticsOptions(next: typeof options) {
          options = next;
        },
      },
    },
  };

  const disposable = jsonSchemasExtension.activate({
    monaco: mockMonaco as typeof import('monaco-editor'),
    getActiveModelContext: () => undefined,
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: () => ({ dispose() {} }),
  });

  assert.equal(options.schemas?.length, 1 + BUILTIN_OFFLINE_JSON_SCHEMAS.length);
  assert.equal(options.schemas?.[0]?.uri, customSchema.uri);
  assert.equal(options.allowComments, false);

  disposable.dispose();
  assert.equal(options.schemas?.length, 1);
  assert.equal(options.schemas?.[0]?.uri, customSchema.uri);
});

test('M4: inlineGitBlameExtension formats blame concisely, renders cursor decoration, and cleans up on dispose', async () => {
  const { createInlineGitBlameExtension, formatInlineGitBlame } =
    await import('../extensions/inline-git-blame');
  const now = 1_700_000_000_000 + 3 * 86_400_000;
  assert.equal(
    formatInlineGitBlame(
      {
        oid: 'a'.repeat(40),
        shortOid: 'aaaaaaa',
        author: 'Alice',
        authorTimeMs: 1_700_000_000_000,
        summary: 'feat: add inline blame',
        uncommitted: false,
      },
      now,
    ),
    'Alice, 3d ago • feat: add inline blame',
  );
  assert.equal(
    formatInlineGitBlame(
      {
        oid: '0'.repeat(40),
        shortOid: '0000000',
        author: 'Not Committed Yet',
        authorTimeMs: now,
        summary: '',
        uncommitted: true,
      },
      now,
    ),
    'You, Uncommitted changes',
  );

  const rendered: string[][] = [];
  let mountCb:
    | ((
        editor: import('monaco-editor').editor.IStandaloneCodeEditor,
      ) => import('monaco-editor').IDisposable)
    | undefined;
  const ext = createInlineGitBlameExtension({
    debounceMs: 5,
    fetchBlame: async (_pid, _path, line) => ({
      oid: 'b'.repeat(40),
      shortOid: 'bbbbbbb',
      author: 'Bob',
      authorTimeMs: Date.now() - 120_000,
      summary: `line ${line} update`,
      uncommitted: false,
    }),
  });
  const extSub = ext.activate({
    monaco: {} as typeof import('monaco-editor'),
    getActiveModelContext: () => ({ projectId: 'p1', filePath: 'src/app.ts' }),
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => {
      mountCb = cb;
      return { dispose() {} };
    },
  });
  const fakeModel = {
    isDisposed: () => false,
    getVersionId: () => 1,
    getLineCount: () => 10,
    getLineMaxColumn: () => 20,
    onDidChangeContent: () => ({ dispose() {} }),
  };
  const fakeEditor = {
    getModel: () => fakeModel,
    getPosition: () => ({ lineNumber: 4, column: 1 }),
    createDecorationsCollection: () => ({
      set: (next: Array<{ options?: { after?: { content?: string } } }>) => {
        rendered.push(next.map((d) => d.options?.after?.content ?? ''));
      },
      clear: () => {
        rendered.push([]);
      },
    }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const editorSub = mountCb?.(fakeEditor);
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(rendered.some((items) => items.length === 1 && items[0]?.includes('Bob')));
  editorSub?.dispose();
  assert.deepEqual(rendered[rendered.length - 1], []);
  extSub.dispose();
});

test('M4: contributed snippet-pack and offline schema-catalog hot-mount and dispose cleanly on MonacoExtensionHost', async () => {
  const { validatePluginEditorExtensions } =
    await import('../../../../../shared/editor-extensions/contributions');
  const { MonacoExtensionHost } =
    await import('../../../app/editor-extensions/monaco-extension-host');

  const validated = validatePluginEditorExtensions('demo.pack', 'sandboxed', [
    {
      id: 'ts-snips',
      kind: 'snippet-pack',
      name: 'Demo Snippets',
      languages: ['typescript'],
      snippets: [{ prefix: 'dlog', body: 'console.debug($1);', description: 'Debug log' }],
    },
    {
      id: 'cfg-schema',
      kind: 'schema-catalog',
      name: 'Demo Schema',
      fileMatch: ['demo.config.json'],
      schema: { type: 'object', properties: { mode: { type: 'string' } } },
    },
  ]);
  assert.equal(validated.accepted.length, 2);

  let snippetDisposed = 0;
  let schemaOptions: { validate?: boolean; schemas?: readonly { uri: string }[] } = { schemas: [] };
  const mockMonaco = {
    languages: {
      CompletionItemKind: { Snippet: 27 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      registerCompletionItemProvider: () => ({
        dispose() {
          snippetDisposed += 1;
        },
      }),
    },
    json: {
      jsonDefaults: {
        get diagnosticsOptions() {
          return schemaOptions;
        },
        setDiagnosticsOptions(next: typeof schemaOptions) {
          schemaOptions = next;
        },
      },
    },
  } as unknown as typeof import('monaco-editor');

  const host = new MonacoExtensionHost([]);
  const sub = host.registerContributedExtensions(mockMonaco, validated.accepted);
  assert.equal(host.isExtensionActive('plugin:demo.pack:ts-snips'), true);
  assert.equal(host.isExtensionActive('plugin:demo.pack:cfg-schema'), true);
  assert.equal(schemaOptions.schemas?.length, 1);

  sub.dispose();
  assert.equal(snippetDisposed, 1);
  assert.equal(schemaOptions.schemas?.length, 0);
  assert.equal(host.getActiveExtensionIds().length, 0);
});

test('M4 audit: syncSnapshot preserves dynamic plugin:* extensions and inlineGitBlame only blacklists GIT_NOT_REPOSITORY 404', async () => {
  const { validatePluginEditorExtensions } =
    await import('../../../../../shared/editor-extensions/contributions');
  const { MonacoExtensionHost } =
    await import('../../../app/editor-extensions/monaco-extension-host');
  const { createInlineGitBlameExtension, formatInlineGitBlame } =
    await import('../extensions/inline-git-blame');

  // 1. syncSnapshot must NOT deactivate dynamically mounted plugin:* contributions
  const validated = validatePluginEditorExtensions('demo.keep', 'sandboxed', [
    {
      id: 'snips',
      kind: 'snippet-pack',
      name: 'Keep Snippets',
      languages: ['typescript'],
      snippets: [{ prefix: 'klog', body: 'console.log($1);' }],
    },
  ]);
  const mockMonaco = {
    languages: {
      CompletionItemKind: { Snippet: 27 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      registerCompletionItemProvider: () => ({ dispose() {} }),
    },
  } as unknown as typeof import('monaco-editor');

  const host = new MonacoExtensionHost([]);
  const sub = host.registerContributedExtensions(mockMonaco, validated.accepted);
  assert.equal(host.isExtensionActive('plugin:demo.keep:snips'), true);
  host.syncSnapshot(mockMonaco, {
    projectId: 'p1',
    items: [],
    updatedAt: new Date().toISOString(),
  });
  assert.equal(host.isExtensionActive('plugin:demo.keep:snips'), true);
  sub.dispose();
  assert.equal(host.isExtensionActive('plugin:demo.keep:snips'), false);

  // 2. Chinese locale formatting
  assert.equal(
    formatInlineGitBlame(
      {
        oid: '0'.repeat(40),
        shortOid: '0000000',
        author: 'Not Committed Yet',
        authorTimeMs: Date.now(),
        summary: '',
        uncommitted: true,
      },
      Date.now(),
      'zh-CN',
    ),
    '你，未提交更改',
  );

  // 3. FILE_UNAVAILABLE 404 must NOT poison projectId; GIT_NOT_REPOSITORY 404 MUST stop further calls
  const calls: string[] = [];
  let mountCb:
    | ((
        editor: import('monaco-editor').editor.IStandaloneCodeEditor,
      ) => import('monaco-editor').IDisposable)
    | undefined;
  let currentFile = 'deleted.ts';
  const ext = createInlineGitBlameExtension({
    debounceMs: 5,
    fetchBlame: async (_pid, path) => {
      calls.push(path);
      if (path === 'deleted.ts') {
        throw Object.assign(new Error('missing'), { status: 404, code: 'FILE_UNAVAILABLE' });
      }
      if (path === 'nongit.ts') {
        throw Object.assign(new Error('not repo'), { status: 404, code: 'GIT_NOT_REPOSITORY' });
      }
      return null;
    },
  });
  const extSub = ext.activate({
    monaco: {} as typeof import('monaco-editor'),
    getActiveModelContext: () => ({ projectId: 'p-blame', filePath: currentFile }),
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => {
      mountCb = cb;
      return { dispose() {} };
    },
  });
  let cursorHandler: (() => void) | undefined;
  const fakeEditor = {
    getModel: () => ({
      isDisposed: () => false,
      getVersionId: () => 1,
      getLineCount: () => 5,
      getLineMaxColumn: () => 10,
      onDidChangeContent: () => ({ dispose() {} }),
    }),
    getPosition: () => ({ lineNumber: 1, column: 1 }),
    onDidChangeCursorPosition: (fn: () => void) => {
      cursorHandler = fn;
      return { dispose() {} };
    },
    createDecorationsCollection: () => ({ set: () => {}, clear: () => {} }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const edSub = mountCb?.(fakeEditor);
  await new Promise((r) => setTimeout(r, 25));
  currentFile = 'existing.ts';
  cursorHandler?.();
  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(calls, ['deleted.ts', 'existing.ts']);

  currentFile = 'nongit.ts';
  cursorHandler?.();
  await new Promise((r) => setTimeout(r, 25));
  currentFile = 'after-nongit.ts';
  cursorHandler?.();
  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(calls, ['deleted.ts', 'existing.ts', 'nongit.ts']);

  edSub?.dispose();
  extSub.dispose();
});

test('M4 wiring: contributed-store cold-mounts onto MonacoExtensionHost.bindProject with dual-editor refcounting', async () => {
  const { setPluginContributedExtensions, removePluginContributedExtensions } =
    await import('../../../app/editor-extensions/contributed-store');
  const { MonacoExtensionHost } =
    await import('../../../app/editor-extensions/monaco-extension-host');

  setPluginContributedExtensions('demo.cold', 'sandboxed', [
    {
      id: 'cold-snips',
      kind: 'snippet-pack',
      name: 'Cold Snippets',
      languages: ['typescript'],
      snippets: [{ prefix: 'clog', body: 'console.log($1);' }],
    },
  ]);

  let registered = 0;
  let disposed = 0;
  const mockMonaco = {
    languages: {
      CompletionItemKind: { Snippet: 27 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      registerCompletionItemProvider: () => {
        registered += 1;
        return {
          dispose() {
            disposed += 1;
          },
        };
      },
    },
  } as unknown as typeof import('monaco-editor');

  const host = new MonacoExtensionHost([]);
  const subA = host.bindProject(mockMonaco, 'p-cold');
  const subB = host.bindProject(mockMonaco, 'p-cold');
  try {
    // Only a single shared registration despite two mounted editors.
    assert.equal(registered, 1);
    assert.equal(host.isExtensionActive('plugin:demo.cold:cold-snips'), true);

    // Unmounting editor A must NOT tear down editor B's active plugin extensions (and double dispose is idempotent).
    subA.dispose();
    subA.dispose();
    assert.equal(disposed, 0);
    assert.equal(host.isExtensionActive('plugin:demo.cold:cold-snips'), true);

    // Unloading the plugin removes the contribution cleanly.
    removePluginContributedExtensions('demo.cold');
    assert.equal(host.isExtensionActive('plugin:demo.cold:cold-snips'), false);
    assert.equal(disposed, 1);
  } finally {
    removePluginContributedExtensions('demo.cold');
    subA.dispose();
    subB.dispose();
  }
});

test('P0-3: syncLspCompletionTriggerCharacters keeps Rust minimal and dynamically merges Tailwind triggers for TypeScript', async () => {
  const { getDefaultCompletionTriggerCharacters, syncLspCompletionTriggerCharacters } =
    await import('../monaco-lsp-bridge');

  assert.deepEqual(getDefaultCompletionTriggerCharacters('rust'), ['.', ':', '<']);
  assert.ok(!getDefaultCompletionTriggerCharacters('rust').includes(' '));
  assert.ok(!getDefaultCompletionTriggerCharacters('typescript').includes(' '));

  const registered = new Map<string, readonly string[]>();
  let disposedCount = 0;
  const fakeMonaco = {
    languages: {
      registerCompletionItemProvider: (
        lang: string,
        provider: { triggerCharacters?: readonly string[] },
      ) => {
        registered.set(lang, provider.triggerCharacters ?? []);
        return {
          dispose() {
            disposedCount += 1;
          },
        };
      },
    },
  } as unknown as typeof import('monaco-editor');

  syncLspCompletionTriggerCharacters(fakeMonaco, {
    projectId: 'p1',
    totalErrors: 0,
    totalWarnings: 0,
    servers: [
      {
        serverId: 'tailwindcss',
        backend: 'stdio',
        languageIds: ['typescriptreact', 'html'],
        root: '.',
        state: 'ready',
        errorCount: 0,
        warningCount: 0,
        completionTriggerCharacters: [' ', '-', '[', '"'],
      },
      {
        serverId: 'rust-analyzer',
        backend: 'stdio',
        languageIds: ['rust'],
        root: '.',
        state: 'ready',
        errorCount: 0,
        warningCount: 0,
        completionTriggerCharacters: [':', '.'],
      },
    ],
  });

  assert.ok(registered.get('typescript')?.includes(' '));
  assert.ok(registered.get('typescript')?.includes('-'));
  assert.ok(registered.get('typescript')?.includes('['));
  assert.ok(!registered.get('rust')?.includes(' '));
  assert.ok(registered.get('rust')?.includes(':'));

  // Re-syncing identical triggers does not churn providers; changing triggers disposes the old one.
  syncLspCompletionTriggerCharacters(fakeMonaco, {
    projectId: 'p1',
    totalErrors: 0,
    totalWarnings: 0,
    servers: [
      {
        serverId: 'rust-analyzer',
        backend: 'stdio',
        languageIds: ['rust'],
        root: '.',
        state: 'ready',
        errorCount: 0,
        warningCount: 0,
        completionTriggerCharacters: [':', '.', '!'],
      },
    ],
  });
  // Switching to a project without Tailwind resets TypeScript triggers back to defaults.
  assert.ok(disposedCount >= 2);
  assert.ok(registered.get('rust')?.includes('!'));
  assert.ok(!registered.get('typescript')?.includes(' '));
});

test('P0-4: @emmetio/html-matcher preserves inline tags preceded by text/parens while ignoring TS generics', async () => {
  const { parseMatchedTags } = await import('../extensions/emmet-actions');

  const inlineTags = parseMatchedTags('<p>Hello<span>world</span></p>');
  assert.deepEqual(
    inlineTags.map((n) => n.name),
    ['span', 'p'],
  );

  const parenSelfClose = parseMatchedTags('<div>item(1)<br /></div>');
  assert.deepEqual(
    parenSelfClose.map((n) => n.name),
    ['br', 'div'],
  );

  const tsGeneric = parseMatchedTags('const m: Record<string, number> = {}; return <div>ok</div>;');
  assert.deepEqual(
    tsGeneric.map((n) => n.name),
    ['div'],
  );
});

test('tsconfig offline schema accepts case-insensitive compilerOptions values and JSON quickfix ranks closest match', () => {
  const tsconfigEntry = BUILTIN_OFFLINE_JSON_SCHEMAS.find((entry) =>
    entry.uri.endsWith('tsconfig.json'),
  );
  assert.ok(tsconfigEntry);
  const rootProps = tsconfigEntry.schema.properties as Record<
    string,
    { properties: Record<string, unknown> }
  >;
  const compilerProps = rootProps.compilerOptions?.properties;
  assert.ok(compilerProps);
  const moduleResSchema = compilerProps.moduleResolution as {
    anyOf: Array<{ enum?: string[]; pattern?: string }>;
  };
  assert.ok(Array.isArray(moduleResSchema.anyOf));
  assert.ok(moduleResSchema.anyOf[0]?.enum?.includes('nodenext'));
  const pattern = new RegExp(moduleResSchema.anyOf[1]?.pattern ?? '');
  assert.equal(pattern.test('NodeNext'), true);
  assert.equal(pattern.test('Bundler'), true);
  assert.equal(pattern.test('invalid-mode'), false);

  const parsed = parseValidValuesFromDiagnosticMessage(
    'Value is not accepted. Valid values: "bundler", "nodenext", "node16", "node". (1)',
  );
  assert.deepEqual(parsed, ['"bundler"', '"nodenext"', '"node16"', '"node"']);

  const actions = buildJsonSchemaQuickFixes(
    {
      uri: { toString: () => 'file:///tsconfig.json' } as never,
      getValueInRange: () => '"NodeNext"',
    },
    [
      {
        message:
          'Value is not accepted. Valid values: "bundler", "nodenext", "node16", "node". (1)',
        severity: 4,
        startLineNumber: 5,
        startColumn: 25,
        endLineNumber: 5,
        endColumn: 35,
      },
    ],
  );
  assert.equal(actions.length, 4);
  assert.equal(actions[0]?.title, 'Replace with "nodenext"');
  assert.equal(actions[0]?.isPreferred, true);
  assert.equal(actions[0]?.kind, 'quickfix');
});

test('tailwindcss extension registers and disposes DocumentColorProvider and recognizes twJoin', () => {
  assert.equal(isTailwindCompletionContext('twJoin("flex", "p-', 'typescript', '-'), true);

  let registeredColorLangs: string[] = [];
  let colorDisposed = false;
  let completionDisposed = false;
  const fakeMonaco = {
    languages: {
      registerCompletionItemProvider: () => ({
        dispose: () => {
          completionDisposed = true;
        },
      }),
      registerColorProvider: (langs: string[]) => {
        registeredColorLangs = [...langs];
        return {
          dispose: () => {
            colorDisposed = true;
          },
        };
      },
    },
  };

  const handle = tailwindCssExtension.activate({
    monaco: fakeMonaco as never,
    getActiveModelContext: () => undefined,
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: () => ({ dispose() {} }),
  });

  assert.ok(registeredColorLangs.includes('typescript'));
  assert.ok(registeredColorLangs.includes('typescriptreact'));
  handle.dispose();
  assert.equal(completionDisposed, true);
  assert.equal(colorDisposed, true);
});

test('Tailwind context supports multi-line cva objects and custom classFunctions', () => {
  const multilineCva = [
    'const buttonVariants = cva(',
    "  // don't break on apostrophes in comments",
    '  "inline-flex\\",',
    '  {',
    '    variants: {',
    '      size: {',
    "        sm: 'px-2 py-",
  ].join('\n');
  assert.equal(isTailwindCompletionContext(multilineCva, 'typescriptreact', '-'), true);

  const customFns = parseFrontendClassFunctions('cn, cx, myTw');
  assert.equal(
    isTailwindCompletionContext('const cls = cx("bg-blue-', 'typescriptreact', '-', customFns),
    true,
  );
  assert.equal(
    isTailwindCompletionContext(
      'const cls = unknownFn("bg-blue-',
      'typescriptreact',
      '-',
      customFns,
    ),
    false,
  );
});

test('generic LSP bridge skips tailwindcss completions while tailwindCssExtension is active (no 2x duplicates)', async () => {
  assert.equal(isCompletionServerDelegated('tailwindcss'), false);

  const harness = createFakeMonacoHarness();
  const { model } = createFakeModel('<div className="accent-" />', 'typescript');
  (
    model as unknown as { getWordUntilPosition: () => { startColumn: number; endColumn: number } }
  ).getWordUntilPosition = () => ({ startColumn: 17, endColumn: 24 });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/api/bootstrap')) {
      return new Response(JSON.stringify({ csrfToken: 'test-csrf' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.includes('/api/projects/') && url.includes('/lsp/completion')) {
      return new Response(
        JSON.stringify({
          isIncomplete: false,
          items: [
            { label: 'accent-fuchsia-400', kind: 16, serverId: 'tailwindcss' },
            { label: 'Array', kind: 8, serverId: 'typescript' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.includes('/lsp/sync')) {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ diagnostics: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  syncLspCompletionTriggerCharacters(harness.monaco, {
    projectId: 'proj-dedupe',
    totalErrors: 0,
    totalWarnings: 0,
    servers: [],
  });
  const bridgeHandle = attachModelToBackendLsp(
    harness.monaco,
    model,
    {
      projectId: 'proj-dedupe',
      filePath: 'src/App.tsx',
      manageDiagnostics: false,
    },
    {
      syncDocument: async () => {},
      closeDocument: async () => {},
    },
  );

  const twHandle = tailwindCssExtension.activate({
    monaco: harness.monaco,
    getActiveModelContext: () => undefined,
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: () => ({ dispose() {} }),
  });

  try {
    assert.equal(isCompletionServerDelegated('tailwindcss'), true);
    const bridgeProvider = harness.completionProviders.find(
      (entry) => entry.language === 'typescript' && !entry.disposed,
    )?.provider;
    assert.ok(bridgeProvider, 'bridge provider should be registered for typescript');

    const token = {
      isCancellationRequested: false,
      onCancellationRequested: () => ({ dispose() {} }),
    } as unknown as Monaco.CancellationToken;
    const position = { lineNumber: 1, column: 24 } as Monaco.Position;
    const context = { triggerKind: 0 } as Monaco.languages.CompletionContext;

    const whileActive = await bridgeProvider.provideCompletionItems(
      model,
      position,
      context,
      token,
    );
    assert.ok(whileActive);
    assert.deepEqual(
      whileActive.suggestions.map((s) => s.label),
      ['Array'],
      'bridge must filter out serverId=tailwindcss items when tailwindCssExtension is active',
    );

    twHandle.dispose();
    twHandle.dispose(); // idempotent double-dispose
    assert.equal(isCompletionServerDelegated('tailwindcss'), false);

    const afterDispose = await bridgeProvider.provideCompletionItems(
      model,
      position,
      context,
      token,
    );
    assert.ok(afterDispose);
    assert.deepEqual(
      afterDispose.suggestions.map((s) => s.label),
      ['accent-fuchsia-400', 'Array'],
      'bridge should pass through all items once tailwindCssExtension is disposed',
    );
  } finally {
    twHandle.dispose();
    bridgeHandle.dispose();
    globalThis.fetch = originalFetch;
  }
});

test('review regression: mapFilePathToMonacoLanguage maps C/C++/Java and coordinator yields built-in HTML/CSS/JSON workers when backend LSPs are active', async () => {
  const { mapFilePathToMonacoLanguage } = await import('../monaco-lsp-bridge');
  assert.equal(mapFilePathToMonacoLanguage('src/main.c'), 'c');
  assert.equal(mapFilePathToMonacoLanguage('include/core.h'), 'c');
  assert.equal(mapFilePathToMonacoLanguage('src/engine.cpp'), 'cpp');
  assert.equal(mapFilePathToMonacoLanguage('src/engine.hpp'), 'cpp');
  assert.equal(mapFilePathToMonacoLanguage('src/Main.java'), 'java');

  const { syncMonacoBuiltinFormattingCoordination } = await import('../monaco-mode-coordinator');
  const configs: Record<string, Record<string, unknown>> = {
    html: {
      documentFormattingEdits: true,
      diagnostics: true,
      completionItems: true,
      hovers: true,
      documentSymbols: true,
    },
    css: {
      documentFormattingEdits: true,
      diagnostics: true,
      completionItems: true,
      hovers: true,
      documentSymbols: true,
    },
    scss: {
      documentFormattingEdits: true,
      diagnostics: true,
      completionItems: true,
      hovers: true,
      documentSymbols: true,
    },
    less: {
      documentFormattingEdits: true,
      diagnostics: true,
      completionItems: true,
      hovers: true,
      documentSymbols: true,
    },
    json: {
      documentFormattingEdits: true,
      diagnostics: true,
      completionItems: true,
      hovers: true,
      documentSymbols: true,
    },
  };
  const makeDefaults = (key: string) => ({
    get modeConfiguration() {
      return configs[key];
    },
    setModeConfiguration(next: Record<string, unknown>) {
      configs[key] = next;
    },
  });
  const fakeMonaco = {
    html: { htmlDefaults: makeDefaults('html') },
    css: {
      cssDefaults: makeDefaults('css'),
      scssDefaults: makeDefaults('scss'),
      lessDefaults: makeDefaults('less'),
    },
    json: { jsonDefaults: makeDefaults('json') },
  } as unknown as Parameters<typeof syncMonacoBuiltinFormattingCoordination>[0];

  const makeLspItem = (
    id: string,
    languages: string[],
    enabled: boolean,
    installState: 'installed' | 'not-installed',
  ) => ({
    manifest: {
      id,
      kind: 'lsp-server' as const,
      languages,
      installable: false,
      nameKey: id,
      descriptionKey: id,
      lspServerId: id.replace('lsp.', ''),
    },
    effectiveEnabled: enabled,
    installState,
    effectiveSettings: {},
  });

  // When lsp.html, lsp.css, lsp.json are active -> built-in diagnostics/completions/hovers/symbols yield
  syncMonacoBuiltinFormattingCoordination(fakeMonaco, {
    projectId: 'p1',
    items: [
      makeLspItem('lsp.html', ['html'], true, 'installed'),
      makeLspItem('lsp.css', ['css', 'scss', 'less'], true, 'installed'),
      makeLspItem('lsp.json', ['json', 'jsonc'], true, 'installed'),
    ],
  } as unknown as Parameters<typeof syncMonacoBuiltinFormattingCoordination>[1]);

  for (const key of ['html', 'css', 'scss', 'less', 'json']) {
    assert.equal(
      configs[key]?.diagnostics,
      false,
      `${key} built-in diagnostics must yield to backend LSP`,
    );
    assert.equal(
      configs[key]?.completionItems,
      false,
      `${key} built-in completions must yield to backend LSP`,
    );
    assert.equal(configs[key]?.hovers, false, `${key} built-in hovers must yield to backend LSP`);
    assert.equal(
      configs[key]?.documentSymbols,
      false,
      `${key} built-in symbols must yield to backend LSP`,
    );
  }

  // When backend LSPs are disabled/not-installed -> built-in workers restore automatically
  syncMonacoBuiltinFormattingCoordination(fakeMonaco, {
    projectId: 'p1',
    items: [
      makeLspItem('lsp.html', ['html'], false, 'installed'),
      makeLspItem('lsp.css', ['css', 'scss', 'less'], true, 'not-installed'),
      makeLspItem('lsp.json', ['json', 'jsonc'], false, 'not-installed'),
    ],
  } as unknown as Parameters<typeof syncMonacoBuiltinFormattingCoordination>[1]);

  for (const key of ['html', 'css', 'scss', 'less', 'json']) {
    assert.equal(configs[key]?.diagnostics, true, `${key} built-in diagnostics must restore`);
    assert.equal(configs[key]?.completionItems, true, `${key} built-in completions must restore`);
    assert.equal(configs[key]?.hovers, true, `${key} built-in hovers must restore`);
    assert.equal(configs[key]?.documentSymbols, true, `${key} built-in symbols must restore`);
  }
});

test('T5.1: syncMonacoBuiltinFormattingCoordination restores built-in workers when backend LSP runtimeState is broken or unavailable', () => {
  const configs: Record<string, Record<string, unknown>> = {
    html: {
      documentFormattingEdits: true,
      diagnostics: false,
      completionItems: false,
      hovers: false,
      documentSymbols: false,
    },
    css: {
      documentFormattingEdits: true,
      diagnostics: false,
      completionItems: false,
      hovers: false,
      documentSymbols: false,
    },
    scss: {
      documentFormattingEdits: true,
      diagnostics: false,
      completionItems: false,
      hovers: false,
      documentSymbols: false,
    },
    less: {
      documentFormattingEdits: true,
      diagnostics: false,
      completionItems: false,
      hovers: false,
      documentSymbols: false,
    },
    json: {
      documentFormattingEdits: true,
      diagnostics: true,
      completionItems: true,
      hovers: true,
      documentSymbols: true,
    },
  };
  const makeDefaults = (key: string) => ({
    get modeConfiguration() {
      return configs[key];
    },
    setModeConfiguration(next: Record<string, unknown>) {
      configs[key] = next;
    },
  });
  const fakeMonaco = {
    html: { htmlDefaults: makeDefaults('html') },
    css: {
      cssDefaults: makeDefaults('css'),
      scssDefaults: makeDefaults('scss'),
      lessDefaults: makeDefaults('less'),
    },
    json: { jsonDefaults: makeDefaults('json') },
  } as unknown as Parameters<typeof syncMonacoBuiltinFormattingCoordination>[0];

  const makeLspItem = (
    id: string,
    languages: string[],
    runtimeState: 'idle' | 'starting' | 'ready' | 'unavailable' | 'broken',
  ) => ({
    manifest: {
      id,
      kind: 'lsp-server' as const,
      languages,
      installable: false,
      nameKey: id,
      descriptionKey: id,
      lspServerId: id.replace('lsp.', ''),
    },
    effectiveEnabled: true,
    installState: 'installed' as const,
    runtimeState,
    effectiveSettings: {},
  });

  syncMonacoBuiltinFormattingCoordination(fakeMonaco, {
    projectId: 'p1',
    items: [
      makeLspItem('lsp.css', ['css', 'scss', 'less'], 'broken'),
      makeLspItem('lsp.html', ['html'], 'unavailable'),
      makeLspItem('lsp.json', ['json', 'jsonc'], 'ready'),
    ],
  } as unknown as Parameters<typeof syncMonacoBuiltinFormattingCoordination>[1]);

  for (const key of ['css', 'scss', 'less', 'html']) {
    assert.equal(
      configs[key]?.diagnostics,
      true,
      `${key} built-in diagnostics must restore when backend LSP is broken/unavailable`,
    );
    assert.equal(
      configs[key]?.completionItems,
      true,
      `${key} built-in completions must restore when backend LSP is broken/unavailable`,
    );
    assert.equal(
      configs[key]?.hovers,
      true,
      `${key} built-in hovers must restore when backend LSP is broken/unavailable`,
    );
    assert.equal(
      configs[key]?.documentSymbols,
      true,
      `${key} built-in symbols must restore when backend LSP is broken/unavailable`,
    );
  }
  assert.equal(
    configs.json?.diagnostics,
    false,
    'ready backend lsp.json should keep built-in worker yielded',
  );
});

test('T5.2: mapFilePathToMonacoLanguage and inferExtensionLanguageFromPath derive from shared/lsp including extensionless filenames', async () => {
  const { mapFilePathToMonacoLanguage, getDefaultCompletionTriggerCharacters } =
    await import('../monaco-lsp-bridge');
  const { inferExtensionLanguageFromPath } = await import('../monaco-mode-coordinator');

  assert.equal(mapFilePathToMonacoLanguage('deploy/Dockerfile'), 'dockerfile');
  assert.equal(mapFilePathToMonacoLanguage('build/Makefile'), 'makefile');
  assert.equal(mapFilePathToMonacoLanguage('CMakeLists.txt'), 'cmake');
  assert.equal(mapFilePathToMonacoLanguage('src/main.zig'), 'zig');
  assert.equal(inferExtensionLanguageFromPath('deploy/Dockerfile'), 'dockerfile');
  assert.equal(inferExtensionLanguageFromPath('src/App.tsx'), 'typescriptreact');
  assert.ok(getDefaultCompletionTriggerCharacters('rust').includes(':'));
});

test('runFormatOnSave formats .sh via shfmt without blocking on slow or hung LSP flushSyncNow', async () => {
  const shfmtManifest = BUILTIN_EDITOR_EXTENSIONS.find((m) => m.id === 'formatter.shfmt');
  assert.ok(shfmtManifest);

  const snapshot: EditorExtensionsSnapshot = {
    projectId: 'proj-sh',
    updatedAt: '2026-12-22T05:40:00Z',
    items: [
      {
        manifest: shfmtManifest,
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: false,
        installState: 'installed',
        resolvedSource: 'system-path',
        effectiveSettings: { formatOnSave: true },
      },
    ],
  };

  assert.equal(
    shouldFormatOnSave(snapshot, '.agents/skills/agy-review/scripts/agy-review.sh', 'shell'),
    true,
  );

  let buffer = 'usage(  ) { echo hi; }\n';
  let version = 1;
  let flushCalled = 0;
  let formatCalled = 0;
  const fakeModel = {
    isDisposed: () => false,
    getVersionId: () => version,
    getValue: () => buffer,
    getOptions: () => ({ tabSize: 2, insertSpaces: true }),
  } as unknown as Monaco.editor.ITextModel;
  const fakeEditor = {
    getModel: () => fakeModel,
    getValue: () => buffer,
    executeEdits: (_source: string, edits: Monaco.editor.IIdentifiedSingleEditOperation[]) => {
      if (typeof edits[0]?.text === 'string') {
        buffer = edits[0].text;
        version += 1;
      }
      return true;
    },
  };

  const saved = await runFormatOnSave({
    editor: fakeEditor,
    projectId: 'proj-sh',
    filePath: '.agents/skills/agy-review/scripts/agy-review.sh',
    snapshot,
    monacoLanguage: 'shell',
    timeoutMs: 80,
    // Simulate a cold-starting or hung bash-language-server sync that never resolves within timeoutMs.
    flushSyncNow: () => {
      flushCalled += 1;
      return new Promise<void>(() => {
        // intentionally pending longer than timeoutMs
      });
    },
    formatRequest: async (_pid, req) => {
      formatCalled += 1;
      assert.equal(req.path, '.agents/skills/agy-review/scripts/agy-review.sh');
      assert.equal(req.content, 'usage(  ) { echo hi; }\n');
      return {
        formatted: true,
        formatterId: 'formatter.shfmt',
        edits: [
          {
            range: { line: 1, column: 1, endLine: 2, endColumn: 1 },
            newText: 'usage() {\n  echo hi\n}\n',
          },
        ],
      };
    },
  });

  assert.equal(flushCalled, 1);
  assert.equal(formatCalled, 1);
  assert.equal(saved, 'usage() {\n  echo hi\n}\n');
});

test('inlineGitBlame reschedules after async model content hydration and getModelLspContext resolves non-LSP atelier URIs', async () => {
  const { createInlineGitBlameExtension } = await import('../extensions/inline-git-blame');
  const { getModelLspContext } = await import('../monaco-lsp-bridge');

  // 1. Non-LSP model (never passed to attachModelToBackendLsp) still resolves projectId & filePath via atelier:// URI
  const nonLspModel = {
    uri: {
      scheme: 'atelier',
      authority: encodeURIComponent('proj-docs'),
      path: '/docs/README.md',
    },
  } as unknown as import('monaco-editor').editor.ITextModel;
  assert.deepEqual(getModelLspContext(nonLspModel), {
    projectId: 'proj-docs',
    filePath: 'docs/README.md',
  });

  // 2. Async file load triggers onDidChangeContent right after mount; blame must reschedule and render
  const contentListeners: Array<() => void> = [];
  let versionId = 1;
  let rendered: unknown[] = [];
  let fetchCalls = 0;

  const model = {
    uri: { scheme: 'atelier', authority: 'proj-1', path: '/src/app.ts' },
    isDisposed: () => false,
    getVersionId: () => versionId,
    getLineCount: () => 20,
    getLineMaxColumn: () => 24,
    onDidChangeContent: (cb: () => void) => {
      contentListeners.push(cb);
      return { dispose() {} };
    },
  };
  const editor = {
    getModel: () => model,
    getPosition: () => ({ lineNumber: 12, column: 1 }),
    onDidChangeCursorPosition: () => ({ dispose() {} }),
    onDidChangeModel: () => ({ dispose() {} }),
    createDecorationsCollection: () => ({
      set(next: unknown[]) {
        rendered = next;
      },
      clear() {
        rendered = [];
      },
    }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const ext = createInlineGitBlameExtension({
    debounceMs: 15,
    fetchBlame: async () => {
      fetchCalls += 1;
      return {
        oid: '1234567890abcdef1234567890abcdef12345678',
        shortOid: '1234567',
        author: 'Alice',
        authorTimeMs: Date.now() - 3600_000,
        summary: 'fix: hydrate blame',
        uncommitted: false,
      };
    },
  });

  const disposable = ext.activate({
    monaco: {
      editor: { TrackedRangeStickiness: { NeverGrowsWhenTypingAtEdges: 1 } },
    } as unknown as typeof import('monaco-editor'),
    getActiveModelContext: (m) => getModelLspContext(m),
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => cb(editor),
  });

  try {
    // Simulate async file content arriving 5ms after mount (canceling initial timer)
    await new Promise((r) => setTimeout(r, 5));
    versionId += 1;
    for (const fn of contentListeners) fn();

    // Wait for rescheduled debounced query to finish
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(fetchCalls, 1);
    assert.equal(rendered.length, 1);
    assert.equal(
      (rendered[0] as { options?: { showIfCollapsed?: boolean } }).options?.showIfCollapsed,
      true,
    );
  } finally {
    disposable.dispose();
  }
});

test('inlineGitBlame caches non-Git project on 200 { blame: null, isRepository: false } and skips further cursor requests', async () => {
  const { createInlineGitBlameExtension } = await import('../extensions/inline-git-blame');
  const { getModelLspContext } = await import('../monaco-lsp-bridge');

  const cursorListeners: Array<() => void> = [];
  let lineNumber = 1;
  let fetchCalls = 0;

  const model = {
    uri: { scheme: 'atelier', authority: 'proj-nongit', path: '/index.ts' },
    isDisposed: () => false,
    getVersionId: () => 1,
    getLineCount: () => 20,
    getLineMaxColumn: () => 24,
    onDidChangeContent: () => ({ dispose() {} }),
  };
  const editor = {
    getModel: () => model,
    getPosition: () => ({ lineNumber, column: 1 }),
    onDidChangeCursorPosition: (cb: () => void) => {
      cursorListeners.push(cb);
      return { dispose() {} };
    },
    onDidChangeModel: () => ({ dispose() {} }),
    createDecorationsCollection: () => ({
      set() {},
      clear() {},
    }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const ext = createInlineGitBlameExtension({
    debounceMs: 10,
    fetchBlame: async () => {
      fetchCalls += 1;
      return { blame: null, isRepository: false };
    },
  });

  const disposable = ext.activate({
    monaco: {
      editor: { TrackedRangeStickiness: { NeverGrowsWhenTypingAtEdges: 1 } },
    } as unknown as typeof import('monaco-editor'),
    getActiveModelContext: (m) => getModelLspContext(m),
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => cb(editor),
  });

  try {
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(fetchCalls, 1);

    // Move cursor to another line; non-Git project must not trigger a second request
    lineNumber = 5;
    for (const fn of cursorListeners) fn();
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(fetchCalls, 1);
  } finally {
    disposable.dispose();
  }
});

test('inlineGitBlame provides hover commit card at end-of-line with copy-hash command and disposes cleanly', async () => {
  const mod = (await import('../extensions/inline-git-blame')) as Record<string, unknown>;
  const { createInlineGitBlameExtension } = await import('../extensions/inline-git-blame');
  const { getModelLspContext } = await import('../monaco-lsp-bridge');

  assert.equal(
    typeof mod.formatInlineGitBlameHoverMarkdown,
    'function',
    'formatInlineGitBlameHoverMarkdown should be exported',
  );
  const formatHover = mod.formatInlineGitBlameHoverMarkdown as (
    blame: {
      oid: string;
      shortOid: string;
      author: string;
      authorTimeMs: number;
      summary: string;
      uncommitted: boolean;
    },
    nowMs?: number,
    locale?: string,
    options?: { copyCommandId?: string },
  ) => string;

  const sampleBlame = {
    oid: 'abcdef1234567890abcdef1234567890abcdef12',
    shortOid: 'abcdef1',
    author: 'Alice [Core]',
    authorTimeMs: Date.UTC(2026, 11, 22, 10, 0, 0),
    summary: 'fix(ide): handle `non-git` [repo]',
    uncommitted: false,
  };
  const zhCard = formatHover(sampleBlame, Date.UTC(2026, 11, 22, 12, 0, 0), 'zh-CN', {
    copyCommandId: 'atelier.inlineGitBlame.copyOid',
  });
  assert.match(zhCard, /abcdef1/);
  assert.match(zhCard, /abcdef1234567890abcdef1234567890abcdef12/);
  assert.match(zhCard, /复制 Hash/);
  assert.match(zhCard, /command:atelier\.inlineGitBlame\.copyOid/);
  assert.ok(!zhCard.includes('[repo]'), 'brackets in summary should be escaped');

  const uncommittedZh = formatHover(
    { ...sampleBlame, uncommitted: true },
    Date.UTC(2026, 11, 22, 12, 0, 0),
    'zh-CN',
  );
  assert.match(uncommittedZh, /未提交更改/);

  let hoverDisposed = false;
  let cmdDisposed = false;
  let registeredProvider:
    | {
        provideHover: (
          m: unknown,
          pos: { lineNumber: number; column: number },
        ) => { contents: Array<{ value: string; isTrusted?: boolean }> } | null;
      }
    | undefined;

  const model = {
    uri: { scheme: 'atelier', authority: 'proj-hover', path: '/src/app.ts' },
    isDisposed: () => false,
    getVersionId: () => 1,
    getLineCount: () => 10,
    getLineMaxColumn: () => 25,
    onDidChangeContent: () => ({ dispose() {} }),
  };
  const editor = {
    getModel: () => model,
    getPosition: () => ({ lineNumber: 3, column: 1 }),
    onDidChangeCursorPosition: () => ({ dispose() {} }),
    onDidChangeModel: () => ({ dispose() {} }),
    createDecorationsCollection: () => ({
      set() {},
      clear() {},
    }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const ext = createInlineGitBlameExtension({
    debounceMs: 10,
    fetchBlame: async () => ({ blame: sampleBlame, isRepository: true }),
  });

  const disposable = ext.activate({
    monaco: {
      editor: {
        TrackedRangeStickiness: { NeverGrowsWhenTypingAtEdges: 1 },
        registerCommand: () => ({
          dispose() {
            cmdDisposed = true;
          },
        }),
      },
      languages: {
        registerHoverProvider: (_lang: string, provider: typeof registeredProvider) => {
          registeredProvider = provider;
          return {
            dispose() {
              hoverDisposed = true;
            },
          };
        },
      },
    } as unknown as typeof import('monaco-editor'),
    getActiveModelContext: (m) => getModelLspContext(m),
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => cb(editor),
  });

  try {
    await new Promise((r) => setTimeout(r, 35));
    assert.ok(registeredProvider, 'hover provider should be registered');
    // Hovering mid-line should not clutter normal symbol hovers
    assert.equal(registeredProvider.provideHover(model, { lineNumber: 3, column: 5 }), null);
    // Hovering on another line should return null
    assert.equal(registeredProvider.provideHover(model, { lineNumber: 4, column: 25 }), null);
    // Hovering at end of line (where inline blame hint sits) returns commit card
    const hover = registeredProvider.provideHover(model, { lineNumber: 3, column: 25 });
    assert.ok(hover && hover.contents.length === 1);
    const firstContent = hover.contents[0];
    assert.ok(firstContent);
    assert.equal(firstContent.isTrusted, true);
    assert.match(firstContent.value, /abcdef1/);
  } finally {
    disposable.dispose();
  }
  assert.equal(hoverDisposed, true);
  assert.equal(cmdDisposed, true);
});

test('inlineGitBlame hover card includes View Commit Diff command and invokes onOpenCommitDiff', async () => {
  const {
    createInlineGitBlameExtension,
    formatInlineGitBlameHoverMarkdown,
    OPEN_COMMIT_DIFF_COMMAND_ID,
  } = await import('../extensions/inline-git-blame');
  const { getModelLspContext } = await import('../monaco-lsp-bridge');

  const sampleBlame = {
    oid: 'abcdef1234567890abcdef1234567890abcdef12',
    shortOid: 'abcdef1',
    author: 'Alice',
    authorTimeMs: Date.UTC(2026, 11, 22, 10, 0, 0),
    summary: 'feat(ide): add commit diff link',
    uncommitted: false,
  };

  const zhCard = formatInlineGitBlameHoverMarkdown(
    sampleBlame,
    Date.UTC(2026, 11, 22, 12, 0, 0),
    'zh-CN',
    {
      copyCommandId: 'atelier.inlineGitBlame.copyOid',
      openDiffCommandId: OPEN_COMMIT_DIFF_COMMAND_ID,
    },
  );
  assert.match(zhCard, /查看提交 Diff/);
  assert.match(zhCard, /command:atelier\.inlineGitBlame\.openCommitDiff/);

  const enCard = formatInlineGitBlameHoverMarkdown(
    sampleBlame,
    Date.UTC(2026, 11, 22, 12, 0, 0),
    'en-US',
    {
      copyCommandId: 'atelier.inlineGitBlame.copyOid',
      openDiffCommandId: OPEN_COMMIT_DIFF_COMMAND_ID,
    },
  );
  assert.match(enCard, /View Commit Diff/);

  const uncommittedCard = formatInlineGitBlameHoverMarkdown(
    { ...sampleBlame, uncommitted: true },
    Date.UTC(2026, 11, 22, 12, 0, 0),
    'zh-CN',
    { openDiffCommandId: OPEN_COMMIT_DIFF_COMMAND_ID },
  );
  assert.doesNotMatch(uncommittedCard, /查看提交 Diff/);

  const registeredCommands = new Map<string, (accessor: unknown, ...args: unknown[]) => void>();
  let openDiffDisposed = false;
  let openedOid: string | null = null;
  let registeredProvider:
    | {
        provideHover: (
          m: unknown,
          pos: { lineNumber: number; column: number },
        ) => { contents: Array<{ value: string; isTrusted?: boolean }> } | null;
      }
    | undefined;

  const model = {
    uri: { scheme: 'atelier', authority: 'proj-diff', path: '/src/app.ts' },
    isDisposed: () => false,
    getVersionId: () => 1,
    getLineCount: () => 10,
    getLineMaxColumn: () => 25,
    onDidChangeContent: () => ({ dispose() {} }),
  };
  const editor = {
    getModel: () => model,
    getPosition: () => ({ lineNumber: 2, column: 1 }),
    onDidChangeCursorPosition: () => ({ dispose() {} }),
    onDidChangeModel: () => ({ dispose() {} }),
    createDecorationsCollection: () => ({ set() {}, clear() {} }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const ext = createInlineGitBlameExtension({
    debounceMs: 10,
    fetchBlame: async () => ({ blame: sampleBlame, isRepository: true }),
    onOpenCommitDiff: (oid) => {
      openedOid = oid;
    },
  });

  const disposable = ext.activate({
    monaco: {
      editor: {
        TrackedRangeStickiness: { NeverGrowsWhenTypingAtEdges: 1 },
        registerCommand: (id: string, handler: (accessor: unknown, ...args: unknown[]) => void) => {
          registeredCommands.set(id, handler);
          return {
            dispose() {
              if (id === OPEN_COMMIT_DIFF_COMMAND_ID) openDiffDisposed = true;
            },
          };
        },
      },
      languages: {
        registerHoverProvider: (_lang: string, provider: typeof registeredProvider) => {
          registeredProvider = provider;
          return { dispose() {} };
        },
      },
    } as unknown as typeof import('monaco-editor'),
    getActiveModelContext: (m) => getModelLspContext(m),
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => cb(editor),
  });

  try {
    await new Promise((r) => setTimeout(r, 35));
    assert.ok(registeredProvider);
    const hover = registeredProvider.provideHover(model, { lineNumber: 2, column: 25 });
    assert.ok(hover && hover.contents[0]);
    assert.match(hover.contents[0].value, /atelier\.inlineGitBlame\.openCommitDiff/);

    const handler = registeredCommands.get(OPEN_COMMIT_DIFF_COMMAND_ID);
    assert.ok(handler, 'openCommitDiff command should be registered');
    handler(null, sampleBlame.oid);
    assert.equal(openedOid, sampleBlame.oid);
  } finally {
    disposable.dispose();
  }
  assert.equal(openDiffDisposed, true);
});

test('shouldFormatOnSave allows enabled non-installable system formatters like shfmt even when cached installState is stale not-installed', () => {
  const shfmtManifest = BUILTIN_EDITOR_EXTENSIONS.find((item) => item.id === 'formatter.shfmt');
  assert.ok(shfmtManifest, 'formatter.shfmt manifest must exist');
  assert.equal(shfmtManifest.installable, false);

  const makeShfmtSnapshot = (
    overrides: Partial<EditorExtensionsSnapshot['items'][number]>,
  ): EditorExtensionsSnapshot => ({
    projectId: 'proj-sh-stale',
    updatedAt: new Date().toISOString(),
    items: [
      {
        manifest: shfmtManifest,
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: false,
        installState: 'not-installed',
        effectiveSettings: { formatOnSave: true },
        ...overrides,
      },
    ],
  });

  // Newly installed system CLI on PATH should not be blocked by stale not-installed cache.
  assert.equal(
    shouldFormatOnSave(
      makeShfmtSnapshot({ installState: 'not-installed' }),
      '.agents/skills/agy-review/scripts/agy-review.sh',
      'shell',
    ),
    true,
  );
  // Respects explicit opt-out and failure states.
  assert.equal(
    shouldFormatOnSave(
      makeShfmtSnapshot({ effectiveEnabled: false }),
      '.agents/skills/agy-review/scripts/agy-review.sh',
      'shell',
    ),
    false,
  );
  assert.equal(
    shouldFormatOnSave(
      makeShfmtSnapshot({ effectiveSettings: { formatOnSave: false } }),
      '.agents/skills/agy-review/scripts/agy-review.sh',
      'shell',
    ),
    false,
  );
  assert.equal(
    shouldFormatOnSave(
      makeShfmtSnapshot({ installState: 'failed' }),
      '.agents/skills/agy-review/scripts/agy-review.sh',
      'shell',
    ),
    false,
  );
});

test('runFormatOnSave reports formatter error via onFormatError without blocking save', async () => {
  const original = 'MODEL   =   "x"\n';
  const model = {
    isDisposed: () => false,
    getVersionId: () => 1,
    getValue: () => original,
    getOptions: () => ({ tabSize: 2, insertSpaces: true }),
  };
  let editsApplied = 0;
  const editor = {
    getModel: () => model,
    getValue: () => original,
    executeEdits: () => {
      editsApplied += 1;
      return true;
    },
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const shfmtManifest = BUILTIN_EDITOR_EXTENSIONS.find((m) => m.id === 'formatter.shfmt');
  assert.ok(shfmtManifest);
  const snapshot: EditorExtensionsSnapshot = {
    projectId: 'p-mise',
    updatedAt: '2026-12-22T00:00:00Z',
    items: [
      {
        manifest: shfmtManifest,
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: false,
        installState: 'installed',
        effectiveSettings: { formatOnSave: true },
      },
    ],
  };

  const reported: Array<{ formatterId?: string; message: string }> = [];
  const finalValue = await runFormatOnSave({
    editor,
    projectId: 'p-mise',
    filePath: '.agents/skills/agy-review/scripts/agy-review.sh',
    snapshot,
    monacoLanguage: 'shell',
    formatRequest: async () => ({
      formatted: false,
      formatterId: 'formatter.shfmt',
      edits: [],
      error: 'mise ERROR No version is set for shim: shfmt.',
    }),
    onFormatError: (info) => reported.push(info),
  });

  assert.equal(finalValue, original);
  assert.equal(editsApplied, 0);
  assert.deepEqual(reported, [
    {
      formatterId: 'formatter.shfmt',
      message: 'mise ERROR No version is set for shim: shfmt.',
    },
  ]);
});

test('config & unknown files: single-source descriptor maps Dockerfile variants to lsp.dockerfile, routes config files without backend LSP, and degrades unknown files to plaintext', async () => {
  const { mapFilePathToMonacoLanguage, isBackendLspFile } = await import('../monaco-lsp-bridge');
  const { resolveLanguageDescriptor, resolveLspLanguageId } = await import('@shared/lsp/languages');

  // 1. Dockerfile variants must all resolve to dockerfile AND trigger backend lsp.dockerfile
  for (const dockerPath of [
    'Dockerfile',
    'deploy/Dockerfile',
    'prod.dockerfile',
    'infra/.dockerfile',
    '.dockerfile',
    'Dockerfile.dev',
    'docker/Dockerfile.prod',
    'Containerfile',
    'Containerfile.ci',
  ]) {
    assert.equal(
      mapFilePathToMonacoLanguage(dockerPath),
      'dockerfile',
      `monaco language for ${dockerPath}`,
    );
    assert.equal(resolveLspLanguageId(dockerPath), 'dockerfile', `lspLanguageId for ${dockerPath}`);
    assert.equal(
      isBackendLspFile(dockerPath, 'dockerfile'),
      true,
      `isBackendLspFile for ${dockerPath}`,
    );
  }

  // 2. Common config files must resolve to their highlight language and NEVER trigger backend LSP
  const configCases: ReadonlyArray<readonly [string, string]> = [
    ['nginx.conf', 'nginx'],
    ['etc/nginx/nginx.conf', 'nginx'],
    ['deploy/site.nginx.conf', 'nginx'],
    ['redis.conf', 'ini'],
    ['etc/supervisord.conf', 'ini'],
    ['app.ini', 'ini'],
    ['setup.cfg', 'ini'],
    ['.editorconfig', 'ini'],
    ['.gitconfig', 'ini'],
    ['.env', 'dotenv'],
    ['.env.local', 'dotenv'],
    ['.env.production', 'dotenv'],
    ['config/.env.development.local', 'dotenv'],
    ['deploy/prod.env', 'dotenv'],
    ['.gitignore', 'ignore'],
    ['.dockerignore', 'ignore'],
    ['.npmignore', 'ignore'],
    ['.eslintignore', 'ignore'],
    ['Makefile', 'makefile'],
    ['GNUmakefile', 'makefile'],
    ['build/rules.mk', 'makefile'],
    ['Makefile.dev', 'makefile'],
    ['application.properties', 'properties'],
    ['gradle.properties', 'properties'],
    ['Caddyfile', 'caddyfile'],
    ['deploy/caddyfile', 'caddyfile'],
    ['Caddyfile.prod', 'caddyfile'],
    ['ssh_config', 'ssh-config'],
    ['etc/ssh/sshd_config', 'ssh-config'],
    ['~/.ssh/work.sshconfig', 'ssh-config'],
    ['httpd.conf', 'apache'],
    ['etc/apache2/apache2.conf', 'apache'],
    ['public/.htaccess', 'apache'],
    ['sites/blog.apache.conf', 'apache'],
    ['etc/systemd/system/app.service', 'systemd'],
    ['backup.timer', 'systemd'],
    ['api.socket', 'systemd'],
  ];

  for (const [filePath, expectedLang] of configCases) {
    assert.equal(
      mapFilePathToMonacoLanguage(filePath),
      expectedLang,
      `monaco language for ${filePath}`,
    );
    assert.equal(
      resolveLspLanguageId(filePath),
      null,
      `config file ${filePath} must not have backend LSP`,
    );
    assert.equal(
      isBackendLspFile(filePath, expectedLang),
      false,
      `isBackendLspFile must be false for ${filePath}`,
    );
  }

  // Compound extension guard: Makefile.toml must remain toml, not makefile
  assert.equal(mapFilePathToMonacoLanguage('Makefile.toml'), 'toml');
  assert.equal(resolveLanguageDescriptor('Makefile.toml')?.lspLanguageId, 'toml');

  // 3. Truly unknown plain-text files degrade cleanly to plaintext without LSP
  for (const unknownPath of [
    'README.unknownext',
    'notes.xyz123',
    'LICENSE',
    'randomfile',
    '.unknownrc',
  ]) {
    assert.equal(
      mapFilePathToMonacoLanguage(unknownPath),
      'plaintext',
      `unknown file ${unknownPath} should degrade to plaintext`,
    );
    assert.equal(resolveLspLanguageId(unknownPath), null);
    assert.equal(isBackendLspFile(unknownPath, 'plaintext'), false);
  }
});

test('Auto-Fix on Save: shouldAutoFixOnSave honors fixOnSave toggle and runSavePipeline executes Auto-Fix before Format on Save with timeout degradation', async () => {
  const tsLspManifest = BUILTIN_EDITOR_EXTENSIONS.find((m) => m.id === 'lsp.typescript');
  const prettierManifest = BUILTIN_EDITOR_EXTENSIONS.find((m) => m.id === 'formatter.prettier');
  assert.ok(tsLspManifest);
  assert.ok(prettierManifest);

  const makeCombinedSnapshot = (
    fixOnSave: boolean,
    formatOnSave = true,
  ): EditorExtensionsSnapshot => ({
    projectId: 'proj-save',
    updatedAt: '2026-12-30T05:30:00Z',
    items: [
      {
        manifest: tsLspManifest,
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: true,
        installState: 'installed',
        effectiveSettings: { fixOnSave },
      },
      {
        manifest: prettierManifest,
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: true,
        installState: 'workspace-local',
        effectiveSettings: { formatOnSave },
      },
    ],
  });

  assert.equal(shouldAutoFixOnSave(makeCombinedSnapshot(true), 'src/App.tsx', 'typescript'), true);
  assert.equal(
    shouldAutoFixOnSave(makeCombinedSnapshot(false), 'src/App.tsx', 'typescript'),
    false,
  );

  // 1. Strict order: Auto-Fix mutates buffer -> Format on Save receives mutated content & fresh versionId
  let buffer = 'const x=useState(0)\n';
  let version = 1;
  const order: string[] = [];
  let formattedInput = '';
  const fakeModel = {
    uri: { toString: () => 'atelier-lsp://proj-save/src/App.tsx' },
    isDisposed: () => false,
    getVersionId: () => version,
    getValue: () => buffer,
    getLineCount: () => buffer.split('\n').length,
    getLineMaxColumn: (ln: number) => (buffer.split('\n')[ln - 1]?.length ?? 0) + 1,
    getOptions: () => ({ tabSize: 2, insertSpaces: true }),
  } as unknown as Monaco.editor.ITextModel;
  const fakeEditor = {
    getModel: () => fakeModel,
    getValue: () => buffer,
    pushUndoStop: () => true,
    executeEdits: (source: string, edits: ReadonlyArray<{ readonly text: string | null }>) => {
      order.push(source);
      if (source === 'atelier.autoFixOnSave' && typeof edits[0]?.text === 'string') {
        buffer = edits[0].text + buffer;
        version += 1;
      } else if (source === 'atelier.formatOnSave' && typeof edits[0]?.text === 'string') {
        buffer = edits[0].text;
        version += 1;
      }
      return true;
    },
  };

  const finalSaved = await runSavePipeline({
    editor: fakeEditor,
    projectId: 'proj-save',
    filePath: 'src/App.tsx',
    snapshot: makeCombinedSnapshot(true, true),
    monacoLanguage: 'typescript',
    autoFixDeps: {
      flushSyncNow: async () => undefined,
      getModelMarkers: () => [],
      getCodeActions: async (_pid, req) => {
        order.push(`codeActions:${(req.only ?? []).join(',')}`);
        return [
          {
            title: 'Add missing import',
            kind: 'source.addMissingImports',
            edit: {
              changes: [
                {
                  path: 'src/App.tsx',
                  edits: [
                    {
                      range: { line: 1, column: 1, endLine: 1, endColumn: 1 },
                      newText: "import { useState } from 'react';\n",
                    },
                  ],
                },
              ],
            },
          },
        ];
      },
      applyClosedEdits: async () => undefined,
      executeCommand: async () => undefined,
    },
    formatRequest: async (_pid, req) => {
      order.push('formatRequest');
      formattedInput = req.content;
      return {
        formatted: true,
        formatterId: 'formatter.prettier',
        edits: [
          {
            range: { line: 1, column: 1, endLine: 3, endColumn: 1 },
            newText: "import { useState } from 'react';\n\nconst x = useState(0);\n",
          },
        ],
      };
    },
  });

  assert.deepEqual(order, [
    'codeActions:source.addMissingImports,source.fixAll',
    'atelier.autoFixOnSave',
    'formatRequest',
    'atelier.formatOnSave',
  ]);
  assert.equal(formattedInput, "import { useState } from 'react';\nconst x=useState(0)\n");
  assert.equal(finalSaved, "import { useState } from 'react';\n\nconst x = useState(0);\n");

  // 2. Auto-Fix timeout degrades silently and still runs Format on Save + returns content
  buffer = 'const y=2\n';
  version = 10;
  const savedAfterTimeout = await runSavePipeline({
    editor: fakeEditor,
    projectId: 'proj-save',
    filePath: 'src/App.tsx',
    snapshot: makeCombinedSnapshot(true, true),
    monacoLanguage: 'typescript',
    autoFixTimeoutMs: 20,
    autoFixDeps: {
      flushSyncNow: async () => undefined,
      getModelMarkers: () => [],
      getCodeActions: (_pid, _req, signal) =>
        new Promise((resolve) => {
          const t = setTimeout(() => resolve([]), 500);
          signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(t);
              resolve([]);
            },
            { once: true },
          );
        }),
      applyClosedEdits: async () => undefined,
      executeCommand: async () => undefined,
    },
    formatRequest: async () => ({
      formatted: true,
      formatterId: 'formatter.prettier',
      edits: [
        { range: { line: 1, column: 1, endLine: 2, endColumn: 1 }, newText: 'const y = 2;\n' },
      ],
    }),
  });
  assert.equal(savedAfterTimeout, 'const y = 2;\n');

  // 3. Auto-Fix on Save must NOT fall back to destructive quickfix actions (e.g. removing unused newly inserted snippets)
  //    and must cancel any active snippetController2 session before mutating the buffer.
  buffer = "import { useState } from 'react';\nconst [state, setState] = useState(0);\n";
  version = 20;
  let snippetSessionActive = true;
  let snippetCancelCount = 0;
  const requestedActionKinds: Array<readonly string[] | undefined> = [];
  const editorWithSnippetSession = {
    ...fakeEditor,
    getContribution: (id: string) =>
      id === 'snippetController2'
        ? {
            isInSnippet: () => snippetSessionActive,
            cancel: () => {
              snippetSessionActive = false;
              snippetCancelCount += 1;
            },
          }
        : null,
  };

  const savedWithoutDeletion = await runSavePipeline({
    editor: editorWithSnippetSession,
    projectId: 'proj-save',
    filePath: 'src/App.tsx',
    snapshot: makeCombinedSnapshot(true, false),
    monacoLanguage: 'typescript',
    autoFixDeps: {
      flushSyncNow: async () => undefined,
      getModelMarkers: () => [
        { startLineNumber: 2, startColumn: 8, endLineNumber: 2, endColumn: 13 },
      ],
      getCodeActions: async (_pid, req) => {
        requestedActionKinds.push(req.only);
        if (req.only?.includes('quickfix')) {
          return [
            {
              title: "Remove unused declaration for: 'state'",
              kind: 'quickfix',
              isPreferred: true,
              edit: {
                changes: [
                  {
                    path: 'src/App.tsx',
                    edits: [
                      {
                        range: { line: 2, column: 1, endLine: 3, endColumn: 1 },
                        newText: '',
                      },
                    ],
                  },
                ],
              },
            },
          ];
        }
        return [];
      },
      applyClosedEdits: async () => undefined,
      executeCommand: async () => undefined,
    },
  });

  assert.equal(snippetCancelCount, 1);
  assert.equal(snippetSessionActive, false);
  assert.deepEqual(requestedActionKinds, [['source.addMissingImports', 'source.fixAll']]);
  assert.equal(
    savedWithoutDeletion,
    "import { useState } from 'react';\nconst [state, setState] = useState(0);\n",
  );
});
