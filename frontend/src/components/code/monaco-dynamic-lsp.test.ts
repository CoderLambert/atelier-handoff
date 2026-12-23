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
} from './monaco-dynamic-languages';
import {
  attachModelToBackendLsp,
  ensureMonacoLspProvidersForLanguage,
  isBackendLspFile,
  mapLspDocumentHighlightsToMonaco,
  syncLspCompletionTriggerCharacters,
} from './monaco-lsp-bridge';

function createMockMonaco() {
  const registeredLanguages: Array<{ id: string }> = [];
  const definitions = new Map<string, number>();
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
      registerDefinitionProvider: (lang: string) => inc(definitions, lang),
      registerReferenceProvider: (lang: string) => inc(references, lang),
      registerTypeDefinitionProvider: (lang: string) => inc(typeDefinitions, lang),
      registerImplementationProvider: (lang: string) => inc(implementations, lang),
      registerDocumentHighlightProvider: (lang: string) => inc(documentHighlights, lang),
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
