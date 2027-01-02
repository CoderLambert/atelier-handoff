/**
 * @file 验证 MonacoExtensionHost 生命周期、片段包/离线 Schema 热挂载及内置前端扩展。
 * @implementation 覆盖 MonacoExtensionHost 热启停与故障隔离、contributed snippet-pack/schema-catalog、Path IntelliSense、TailwindCSS、JSON Schema 与 TODO 高亮。
 * @updated 2027-01-01T22:50:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as Monaco from 'monaco-editor';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import type { LspPathEntry } from '@shared/lsp';
import { MonacoExtensionHost } from '@/app/editor-extensions/monaco-extension-host';
import { emmetExtension } from '@components/code/extensions/emmet';
import {
  BUILTIN_OFFLINE_JSON_SCHEMAS,
  buildJsonSchemaQuickFixes,
  parseValidValuesFromDiagnosticMessage,
} from '@components/code/extensions/json-schemas';
import { jsxAutoCloseExtension } from '@components/code/extensions/jsx-auto-close';
import {
  PATH_INTELLISENSE_EXTENSION_ID,
  createPathIntellisenseExtension,
  extractRelativePathMatch,
  formatPathInsertText,
} from '@components/code/extensions/path-intellisense';
import { reactSnippetsExtension } from '@components/code/extensions/react-snippets';
import {
  isTailwindCompletionContext,
  parseFrontendClassFunctions,
  TAILWIND_V3_V4_CSS_DATA,
  tailwindCssExtension,
} from '@components/code/extensions/tailwindcss';
import {
  buildSnapshot,
  createFakeEditor,
  createFakeMonacoHarness,
  createFakeModel,
} from './monaco-extensions-helpers';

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

test('M4: scanTodoHighlights detects comment markers accurately without false positives or scope mis-highlighting', async () => {
  const { scanTodoHighlights, todoHighlightExtension } =
    await import('@components/code/extensions/todo-highlight');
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
    await import('@components/code/extensions/json-schemas');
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

test('M4: contributed snippet-pack and offline schema-catalog hot-mount and dispose cleanly on MonacoExtensionHost', async () => {
  const { validatePluginEditorExtensions } =
    await import('@shared/editor-extensions/contributions');
  const { MonacoExtensionHost } = await import('@/app/editor-extensions/monaco-extension-host');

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

test('M4 wiring: contributed-store cold-mounts onto MonacoExtensionHost.bindProject with dual-editor refcounting', async () => {
  const { setPluginContributedExtensions, removePluginContributedExtensions } =
    await import('@/app/editor-extensions/contributed-store');
  const { MonacoExtensionHost } = await import('@/app/editor-extensions/monaco-extension-host');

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
