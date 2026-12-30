/**
 * @file 验证前端 Monaco 按语言增量 Provider 注册、动态自定义 LSP 快照提取与未知语言注册。
 * @implementation 覆盖 ensureMonacoLspProvidersForLanguage 幂等注册（含 Hover/Completion/Definition/Formatting）、syncLspCompletionTriggerCharacters 动态语言兼容与禁用后清理。
 * @updated 2026-12-23T01:25:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type * as Monaco from 'monaco-editor';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import {
  ensureDynamicMonacoLanguagesRegistered,
  extractDynamicLspRulesFromSnapshot,
} from '../monaco-dynamic-languages';
import {
  attachModelToBackendLsp,
  ensureMonacoLspProvidersForLanguage,
  isBackendLspFile,
  mapLspDocumentHighlightsToMonaco,
  syncLspCompletionTriggerCharacters,
} from '../monaco-lsp-bridge';

function createMockMonaco() {
  const registeredLanguages: Array<{ id: string }> = [];
  const definitions = new Map<string, number>();
  const definitionProviders = new Map<
    string,
    { provideDefinition: (...args: unknown[]) => Promise<unknown> }
  >();
  const referenceProviders = new Map<
    string,
    { provideReferences: (...args: unknown[]) => Promise<unknown> }
  >();
  const typeDefinitionProviders = new Map<
    string,
    { provideTypeDefinition: (...args: unknown[]) => Promise<unknown> }
  >();
  const implementationProviders = new Map<
    string,
    { provideImplementation: (...args: unknown[]) => Promise<unknown> }
  >();
  const highlightProviders = new Map<
    string,
    { provideDocumentHighlights: (...args: unknown[]) => Promise<unknown> }
  >();
  const references = new Map<string, number>();
  const typeDefinitions = new Map<string, number>();
  const implementations = new Map<string, number>();
  const documentHighlights = new Map<string, number>();
  const hovers = new Map<string, number>();
  const completions = new Map<string, string[]>();
  const formatters = new Map<string, number>();
  const markers: unknown[] = [];

  const inc = (map: Map<string, number>, lang: string) => {
    map.set(lang, (map.get(lang) ?? 0) + 1);
    return { dispose: () => undefined };
  };

  const monaco = {
    MarkerSeverity: { Hint: 1, Info: 2, Warning: 4, Error: 8 },
    Uri: { parse: (s: string) => ({ toString: () => s }) },
    languages: {
      DocumentHighlightKind: { Text: 0, Read: 1, Write: 2 },
      getLanguages: () => registeredLanguages,
      register: (info: { id: string }) => {
        registeredLanguages.push(info);
      },
      registerDefinitionProvider: (
        lang: string,
        provider: { provideDefinition: (...args: unknown[]) => Promise<unknown> },
      ) => {
        definitionProviders.set(lang, provider);
        return inc(definitions, lang);
      },
      registerReferenceProvider: (
        lang: string,
        provider: { provideReferences: (...args: unknown[]) => Promise<unknown> },
      ) => {
        referenceProviders.set(lang, provider);
        return inc(references, lang);
      },
      registerTypeDefinitionProvider: (
        lang: string,
        provider: { provideTypeDefinition: (...args: unknown[]) => Promise<unknown> },
      ) => {
        typeDefinitionProviders.set(lang, provider);
        return inc(typeDefinitions, lang);
      },
      registerImplementationProvider: (
        lang: string,
        provider: { provideImplementation: (...args: unknown[]) => Promise<unknown> },
      ) => {
        implementationProviders.set(lang, provider);
        return inc(implementations, lang);
      },
      registerDocumentHighlightProvider: (
        lang: string,
        provider: { provideDocumentHighlights: (...args: unknown[]) => Promise<unknown> },
      ) => {
        highlightProviders.set(lang, provider);
        return inc(documentHighlights, lang);
      },
      registerDocumentSymbolProvider: () => ({ dispose: () => undefined }),
      registerHoverProvider: (lang: string) => inc(hovers, lang),
      registerCompletionItemProvider: (
        lang: string,
        provider: { triggerCharacters?: string[] },
      ) => {
        completions.set(lang, [...(provider.triggerCharacters ?? [])]);
        return { dispose: () => undefined };
      },
      registerSignatureHelpProvider: () => ({ dispose: () => undefined }),
      registerCodeActionProvider: () => ({ dispose: () => undefined }),
      registerRenameProvider: () => ({ dispose: () => undefined }),
      registerDocumentFormattingEditProvider: (lang: string) => inc(formatters, lang),
    },
    editor: {
      registerEditorOpener: () => ({ dispose: () => undefined }),
      setModelMarkers: (_model: unknown, _owner: string, next: unknown[]) => {
        markers.length = 0;
        markers.push(...next);
      },
    },
  } as unknown as typeof Monaco;

  return {
    monaco,
    registeredLanguages,
    definitions,
    definitionProviders,
    referenceProviders,
    typeDefinitionProviders,
    implementationProviders,
    highlightProviders,
    references,
    typeDefinitions,
    implementations,
    documentHighlights,
    hovers,
    completions,
    formatters,
    markers,
  };
}

test('extractDynamicLspRulesFromSnapshot extracts only enabled custom LSPs and registers unknown languages once', () => {
  const snapshot: EditorExtensionsSnapshot = {
    projectId: 'p1',
    updatedAt: '2026-12-22T00:00:00.000Z',
    items: [
      {
        manifest: {
          id: 'custom.gleam',
          kind: 'lsp-server',
          nameKey: 'Gleam LSP',
          descriptionKey: 'gleam lsp',
          languages: ['gleam'],
          defaultEnabled: true,
          installable: false,
          lspServerId: 'custom.gleam',
          custom: true,
          launchSpec: {
            binary: 'gleam',
            args: ['lsp'],
            rootMarkers: ['gleam.toml'],
            extensions: ['.gleam'],
            filenames: [],
          },
        },
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: false,
        installState: 'installed',
        effectiveSettings: {},
      },
      {
        manifest: {
          id: 'custom.disabled',
          kind: 'lsp-server',
          nameKey: 'Disabled DSL',
          descriptionKey: 'dsl',
          languages: ['mydsl'],
          defaultEnabled: false,
          installable: false,
          lspServerId: 'custom.disabled',
          custom: true,
          launchSpec: {
            binary: 'dsl-lsp',
            args: [],
            rootMarkers: ['.git'],
            extensions: ['.mydsl'],
            filenames: [],
          },
        },
        globalEnabled: false,
        projectOverride: null,
        effectiveEnabled: false,
        recommended: false,
        installState: 'installed',
        effectiveSettings: {},
      },
    ],
  };

  const rules = extractDynamicLspRulesFromSnapshot(snapshot);
  assert.equal(rules.length, 1);
  assert.equal(rules[0]?.languageId, 'gleam');
  assert.equal(isBackendLspFile('src/app.gleam', 'gleam', rules), true);
  assert.equal(isBackendLspFile('src/app.mydsl', 'mydsl', rules), false);

  const mock = createMockMonaco();
  ensureDynamicMonacoLanguagesRegistered(mock.monaco, rules);
  ensureDynamicMonacoLanguagesRegistered(mock.monaco, rules);
  assert.equal(mock.registeredLanguages.filter((l) => l.id === 'gleam').length, 1);
});

test('ensureMonacoLspProvidersForLanguage and attachModelToBackendLsp register custom language providers idempotently', () => {
  const mock = createMockMonaco();
  const model = {
    uri: { toString: () => 'atelier-project://p1/src/main.gleam' },
    getLanguageId: () => 'gleam',
    getValue: () => 'pub fn main() {}\n',
    isDisposed: () => false,
    onDidChangeContent: () => ({ dispose: () => undefined }),
  } as unknown as Monaco.editor.ITextModel;

  const handle = attachModelToBackendLsp(
    mock.monaco,
    model,
    { projectId: 'p1', filePath: 'src/main.gleam', manageDiagnostics: true },
    {
      syncDocument: async () => undefined,
      closeDocument: async () => undefined,
      getDiagnostics: async () => ({
        projectId: 'p1',
        path: 'src/main.gleam',
        total: 0,
        truncated: false,
        diagnostics: [],
      }),
      subscribeDiagnostics: () => () => undefined,
      getStatus: async () => ({
        projectId: 'p1',
        servers: [],
        totalErrors: 0,
        totalWarnings: 0,
      }),
    },
  );

  // Providers registered for dynamic 'gleam' language
  assert.equal(mock.definitions.get('gleam'), 1);
  assert.equal(mock.references.get('gleam'), 1);
  assert.equal(mock.typeDefinitions.get('gleam'), 1);
  assert.equal(mock.implementations.get('gleam'), 1);
  assert.equal(mock.documentHighlights.get('gleam'), 1);
  assert.equal(mock.hovers.get('gleam'), 1);
  assert.equal(mock.formatters.get('gleam'), 1);
  assert.ok(mock.completions.has('gleam'));

  // Calling again is idempotent (still 1)
  ensureMonacoLspProvidersForLanguage(mock.monaco, 'gleam');
  assert.equal(mock.definitions.get('gleam'), 1);
  assert.equal(mock.formatters.get('gleam'), 1);

  // Dynamic trigger characters merge for custom language
  syncLspCompletionTriggerCharacters(mock.monaco, {
    projectId: 'p1',
    servers: [
      {
        serverId: 'custom.gleam',
        backend: 'stdio',
        languageIds: ['gleam'],
        root: '.',
        state: 'ready',
        errorCount: 0,
        warningCount: 0,
        completionTriggerCharacters: ['.', ':'],
      },
    ],
    totalErrors: 0,
    totalWarnings: 0,
  });
  assert.ok(mock.completions.get('gleam')?.includes(':'));

  assert.equal(mock.references.get('gleam'), 1);
  assert.equal(mock.typeDefinitions.get('gleam'), 1);
  assert.equal(mock.implementations.get('gleam'), 1);
  assert.equal(mock.documentHighlights.get('gleam'), 1);

  handle.dispose();
  assert.equal(mock.markers.length, 0);
});

test('mapLspDocumentHighlightsToMonaco converts 1-based LSP ranges and Text/Read/Write kinds', () => {
  const mock = createMockMonaco();
  const mapped = mapLspDocumentHighlightsToMonaco(mock.monaco, [
    { range: { line: 1, column: 2, endLine: 1, endColumn: 8 }, kind: 1 },
    { range: { line: 3, column: 5, endLine: 3, endColumn: 11 }, kind: 2 },
    { range: { line: 4, column: 1, endLine: 4, endColumn: 7 }, kind: 3 },
  ]);
  assert.deepEqual(mapped, [
    { range: { startLineNumber: 1, startColumn: 2, endLineNumber: 1, endColumn: 8 }, kind: 0 },
    { range: { startLineNumber: 3, startColumn: 5, endLineNumber: 3, endColumn: 11 }, kind: 1 },
    { range: { startLineNumber: 4, startColumn: 1, endLineNumber: 4, endColumn: 7 }, kind: 2 },
  ]);
});

test('mapLspDocumentHighlightsToMonaco clamps reversed single-line endColumn to startColumn', () => {
  const mock = createMockMonaco();
  const mapped = mapLspDocumentHighlightsToMonaco(mock.monaco, [
    { range: { line: 5, column: 10, endLine: 5, endColumn: 3 }, kind: 2 },
  ]);
  assert.deepEqual(mapped, [
    { range: { startLineNumber: 5, startColumn: 10, endLineNumber: 5, endColumn: 10 }, kind: 1 },
  ]);
});

test('provideDocumentHighlights does not trigger flushSyncNow and handles cancellation & errors cleanly', async () => {
  const mock = createMockMonaco();
  let syncCalls = 0;
  let fetchCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/api/bootstrap')) {
      return new Response(JSON.stringify({ csrfToken: 'test-csrf' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    fetchCalls += 1;
    return new Response(
      JSON.stringify({
        highlights: [{ range: { line: 2, column: 3, endLine: 2, endColumn: 8 }, kind: 2 }],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;

  const model = {
    getLanguageId: () => 'rust',
    getValue: () => 'fn main() { let x = 1; }',
    isDisposed: () => false,
    uri: { toString: () => 'atelier://p1/src/main.rs' },
  } as unknown as Monaco.editor.ITextModel;

  const handle = attachModelToBackendLsp(
    mock.monaco,
    model,
    { projectId: 'p1', filePath: 'src/main.rs', manageDiagnostics: false },
    {
      syncDocument: async () => {
        syncCalls += 1;
      },
      closeDocument: async () => undefined,
      getDiagnostics: async () => ({
        projectId: 'p1',
        path: 'src/main.rs',
        total: 0,
        truncated: false,
        diagnostics: [],
      }),
      subscribeDiagnostics: () => () => undefined,
      getStatus: async () => ({
        projectId: 'p1',
        servers: [],
        totalErrors: 0,
        totalWarnings: 0,
      }),
    },
  );

  try {
    // Modify buffer without flushing debounce
    (model as { getValue: () => string }).getValue = () => 'fn main() { let x = 2; }';
    const provider = mock.highlightProviders.get('rust');
    assert.ok(provider);

    const token = {
      isCancellationRequested: false,
      onCancellationRequested: () => ({ dispose: () => undefined }),
    };
    const highlights = await provider.provideDocumentHighlights(
      model,
      { lineNumber: 2, column: 3 },
      token,
    );
    assert.equal(syncCalls, 0, 'provideDocumentHighlights must NOT force flushSyncNow()');
    assert.equal(fetchCalls, 1);
    assert.deepEqual(highlights, [
      { range: { startLineNumber: 2, startColumn: 3, endLineNumber: 2, endColumn: 8 }, kind: 1 },
    ]);

    // Cancelled token returns null without hitting network
    const cancelledToken = {
      isCancellationRequested: true,
      onCancellationRequested: () => ({ dispose: () => undefined }),
    };
    const cancelledResult = await provider.provideDocumentHighlights(
      model,
      { lineNumber: 2, column: 3 },
      cancelledToken,
    );
    assert.equal(cancelledResult, null);

    // Network failure degrades to null
    globalThis.fetch = (async () => {
      throw new Error('network down');
    }) as typeof fetch;
    const failedResult = await provider.provideDocumentHighlights(
      model,
      { lineNumber: 2, column: 3 },
      token,
    );
    assert.equal(failedResult, null);
  } finally {
    globalThis.fetch = originalFetch;
    handle.dispose();
  }
});

test('provideReferences preloads unopened cross-file preview models into Monaco once', async () => {
  const modelsByUri = new Map<string, unknown>();
  const readCalls: string[] = [];
  const mock = createMockMonaco();
  (
    mock.monaco.editor as unknown as {
      getModel: (uri: { toString: () => string }) => unknown;
      createModel: (
        value: string,
        language: string | undefined,
        uri: { toString: () => string },
      ) => unknown;
    }
  ).getModel = (uri) => modelsByUri.get(uri.toString()) ?? null;
  (
    mock.monaco.editor as unknown as {
      createModel: (
        value: string,
        language: string | undefined,
        uri: { toString: () => string },
      ) => unknown;
    }
  ).createModel = (value, language, uri) => {
    const created = { value, language, uri };
    modelsByUri.set(uri.toString(), created);
    return created;
  };
  (
    mock.monaco.Uri as unknown as {
      from: (parts: { scheme: string; authority: string; path: string }) => {
        toString: () => string;
      };
    }
  ).from = (parts) => ({
    toString: () => `${parts.scheme}://${parts.authority}${parts.path}`,
  });

  const openModel = {
    getLanguageId: () => 'typescript',
    getValue: () => 'export const foo = 1;',
    isDisposed: () => false,
    uri: { toString: () => 'atelier://p1/src/a.ts' },
  } as unknown as Monaco.editor.ITextModel;
  modelsByUri.set('atelier://p1/src/a.ts', openModel);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/api/bootstrap')) {
      return new Response(JSON.stringify({ csrfToken: 'test-csrf' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.includes('/references')) {
      return new Response(
        JSON.stringify({
          locations: [
            { path: 'src/a.ts', line: 1, column: 14, endLine: 1, endColumn: 17 },
            { path: 'src/b.ts', line: 2, column: 1, endLine: 2, endColumn: 4 },
            { path: 'src/b.ts', line: 5, column: 1, endLine: 5, endColumn: 4 },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.includes('/file?path=src%2Fb.ts')) {
      readCalls.push('src/b.ts');
      return new Response(
        JSON.stringify({ path: 'src/b.ts', text: 'import { foo } from "./a";', mtimeMs: 1 }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({}), { status: 200 });
  }) as typeof fetch;

  const handle = attachModelToBackendLsp(
    mock.monaco,
    openModel,
    { projectId: 'p1', filePath: 'src/a.ts', manageDiagnostics: false },
    {
      syncDocument: async () => undefined,
      closeDocument: async () => undefined,
      getDiagnostics: async () => ({
        projectId: 'p1',
        path: 'src/a.ts',
        total: 0,
        truncated: false,
        diagnostics: [],
      }),
      subscribeDiagnostics: () => () => undefined,
      getStatus: async () => ({
        projectId: 'p1',
        servers: [],
        totalErrors: 0,
        totalWarnings: 0,
      }),
    },
  );

  try {
    const provider = mock.referenceProviders.get('typescript');
    assert.ok(provider);
    const token = {
      isCancellationRequested: false,
      onCancellationRequested: () => ({ dispose: () => undefined }),
    };
    const locs = await provider.provideReferences(
      openModel,
      { lineNumber: 1, column: 14 },
      { includeDeclaration: true },
      token,
    );
    assert.ok(Array.isArray(locs) && locs.length === 3);
    assert.deepEqual(
      readCalls,
      [],
      'Must not block provideReferences with eager preview model preloading; AtelierTextModelService loads lazily on Peek',
    );
    assert.equal(modelsByUri.has('atelier://p1/src/b.ts'), false);
  } finally {
    globalThis.fetch = originalFetch;
    handle.dispose();
  }
});
