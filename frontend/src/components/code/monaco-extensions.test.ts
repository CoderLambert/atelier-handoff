/**
 * @file 验证 Monaco 补全冲刷桥接（flushSyncNow）、MonacoExtensionHost 热插拔生命周期与 4 项内置前端扩展。
 * @implementation 覆盖 flushSyncNow 取消防抖/单调递增 version/未变更短路、Emmet TSX 展开、JSX 自动闭合标签边界、Path IntelliSense 路径补全与扩展热停用 dispose 清理。
 * @updated 2026-12-21T05:46:00-08:00
 */
import { isTailwindCompletionContext, TAILWIND_V3_V4_CSS_DATA } from './extensions/tailwindcss';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as Monaco from 'monaco-editor';
import {
  BUILTIN_EDITOR_EXTENSIONS,
  type EditorExtensionsSnapshot,
} from '@shared/editor-extensions';
import type { LspPathEntry } from '@shared/lsp';
import { MonacoExtensionHost } from '@/app/editor-extensions/monaco-extension-host';
import { attachModelToBackendLsp } from './monaco-lsp-bridge';
import {
  mapLspCompletionItemToMonaco,
  mapLspSignatureHelpToMonaco,
} from './monaco-lsp-completion-mappers';
import {
  detectEmbeddedBlockContext,
  detectHtmlEmbeddedMode,
  emmetExtension,
  expandEmmetAbbreviation,
  isInSuppressedContext,
  isInsideCssDeclarationBlock,
  resolveModelIndent,
  wrapSelectionWithEmmet,
} from './extensions/emmet';
import {
  computeBalanceInward,
  computeBalanceOutward,
  computeIncrementNumberAtCursor,
  computeMatchTagPairOffset,
  computeRemoveTagResult,
  computeSplitJoinTagResult,
  evaluateSafeMathExpression,
  extractMathExpressionBeforeCursor,
} from './extensions/emmet-actions';
import { detectOpeningTagForAutoClose, jsxAutoCloseExtension } from './extensions/jsx-auto-close';
import {
  PATH_INTELLISENSE_EXTENSION_ID,
  createPathIntellisenseExtension,
  extractRelativePathMatch,
  formatPathInsertText,
} from './extensions/path-intellisense';
import { reactSnippetsExtension } from './extensions/react-snippets';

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

  assert.equal(host.getActiveExtensionIds().length, 0);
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
    [
      '/* { fake open brace */',
      '.outside',
      '.card {',
      '  content: "}";',
      '  db!',
      '}',
    ].join('\n'),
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
  assert.equal(
    expandEmmetAbbreviation('frag', { isJsx: true, isStyle: false }),
    '<>${1}</>',
  );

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

  const editBatches: Array<{ source: string; edits: Monaco.editor.IIdentifiedSingleEditOperation[] }> = [];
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

  const joined = computeSplitJoinTagResult(markup, helloOffset);
  assert.ok(joined);
  assert.equal(joined.replacement, '<span />');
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
