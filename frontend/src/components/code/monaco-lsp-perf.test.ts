/**
 * @file 验证 LSP 性能优化关键回归不变量：dynamicLspRules 引用稳定性与 O(1) getAlternativeVersionId 脏检查。
 * @implementation 覆盖空/同签名快照引用复用以及 altVersion 未变化时跳过 model.getValue() 全文序列化。
 * @updated 2026-12-23T07:35:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type * as Monaco from 'monaco-editor';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import { extractDynamicLspRulesFromSnapshot } from './monaco-dynamic-languages';
import { attachModelToBackendLsp } from './monaco-lsp-bridge';

function createCustomSnapshot(extensions: string[]): EditorExtensionsSnapshot {
  return {
    projectId: 'proj-1',
    items: [
      {
        manifest: {
          id: 'custom.foo',
          name: 'Foo',
          description: 'Foo LSP',
          kind: 'lsp-server',
          category: 'language-server',
          languages: ['foo'],
          custom: true,
          launchSpec: {
            command: 'foo-lsp',
            args: [],
            extensions,
          },
        },
        globalEnabled: true,
        projectEnabled: null,
        effectiveEnabled: true,
      },
    ],
  } as unknown as EditorExtensionsSnapshot;
}

test('extractDynamicLspRulesFromSnapshot keeps referential identity when empty or unchanged', () => {
  const emptyA = extractDynamicLspRulesFromSnapshot(null);
  const emptyB = extractDynamicLspRulesFromSnapshot({
    projectId: null,
    items: [],
  } as unknown as EditorExtensionsSnapshot);
  assert.equal(emptyA, emptyB, 'empty rule arrays must reuse the same frozen reference');

  const snap1 = createCustomSnapshot(['.foo']);
  const snap2 = createCustomSnapshot(['.foo']);
  const rules1 = extractDynamicLspRulesFromSnapshot(snap1);
  const rules2 = extractDynamicLspRulesFromSnapshot(snap2);
  assert.equal(rules1, rules2, 'identical rule signatures must reuse previous reference');

  const snap3 = createCustomSnapshot(['.foo', '.bar']);
  const rules3 = extractDynamicLspRulesFromSnapshot(snap3);
  assert.notEqual(rules1, rules3, 'changed rule signature must produce a new reference');
  assert.deepEqual(rules3[0]?.extensions, ['.foo', '.bar']);
});

test('attachModelToBackendLsp skips model.getValue() on unchanged getAlternativeVersionId during definition lookup', async () => {
  let getValueCalls = 0;
  let altVersion = 1;
  let text = 'const x = 1;';
  let syncCalls = 0;
  const captured: {
    fn: ((model: unknown, pos: unknown, token: unknown) => Promise<unknown>) | null;
  } = { fn: null };

  const fakeModel = {
    uri: { toString: () => 'atelier://proj-1/src/index.ts' },
    isDisposed: () => false,
    getLanguageId: () => 'typescript',
    getAlternativeVersionId: () => altVersion,
    getVersionId: () => altVersion,
    getValue: () => {
      getValueCalls += 1;
      return text;
    },
    onDidChangeContent: () => ({ dispose: () => undefined }),
  };

  const fakeMonaco = {
    MarkerSeverity: { Hint: 1, Info: 2, Warning: 4, Error: 8 },
    Uri: { parse: (s: string) => ({ toString: () => s }) },
    languages: {
      DocumentHighlightKind: { Text: 0, Read: 1, Write: 2 },
      getLanguages: () => [{ id: 'typescript' }],
      registerDefinitionProvider: (
        _lang: string,
        provider: {
          provideDefinition: (model: unknown, pos: unknown, token: unknown) => Promise<unknown>;
        },
      ) => {
        captured.fn = provider.provideDefinition;
        return { dispose: () => undefined };
      },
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
      registerEditorOpener: () => ({ dispose: () => undefined }),
      setModelMarkers: () => undefined,
      getModel: () => null,
    },
  } as unknown as typeof Monaco;

  const handle = attachModelToBackendLsp(
    fakeMonaco,
    fakeModel as unknown as Monaco.editor.ITextModel,
    {
      projectId: 'proj-1',
      filePath: 'src/index.ts',
      manageDiagnostics: false,
    },
    {
      syncDocument: async () => {
        syncCalls += 1;
      },
      closeDocument: async () => undefined,
      getDiagnostics: async () => ({
        diagnostics: [],
        total: 0,
        truncated: false,
        projectId: 'proj-1',
      }),
      subscribeDiagnostics: () => () => undefined,
      getStatus: async () => ({
        projectId: 'proj-1',
        servers: [],
        totalErrors: 0,
        totalWarnings: 0,
      }),
    },
  );

  // Initial attach reads content once (or skips on subsequent flush when altVersion unchanged).
  const baselineGetValueCalls = getValueCalls;
  assert.ok(captured.fn, 'definition provider should be registered');

  const fakeToken = {
    isCancellationRequested: false,
    onCancellationRequested: () => ({ dispose: () => undefined }),
  };
  await captured.fn(fakeModel, { lineNumber: 1, column: 7 }, fakeToken);

  assert.equal(
    getValueCalls,
    baselineGetValueCalls,
    'flushSyncNow must not call model.getValue() when altVersion is unchanged',
  );
  assert.equal(syncCalls, 0, 'clean file must not emit syncDocument');

  // After a real edit advances altVersion, getValue() is allowed.
  altVersion = 2;
  text = 'const x = 2;';
  await captured.fn(fakeModel, { lineNumber: 1, column: 7 }, fakeToken);
  assert.equal(getValueCalls, baselineGetValueCalls + 1);
  assert.equal(syncCalls, 1);

  handle.dispose();
});

test('attachModelToBackendLsp triggers lightweight background warmup even when manageDiagnostics is false', async () => {
  const diagCalls: Array<{ path?: string; limit?: number }> = [];
  let markerCalls = 0;

  const fakeModel = {
    uri: { toString: () => 'atelier://proj-1/src/warmup.ts' },
    isDisposed: () => false,
    getLanguageId: () => 'typescript',
    getAlternativeVersionId: () => 1,
    getVersionId: () => 1,
    getValue: () => 'export const a = 1;',
    onDidChangeContent: () => ({ dispose: () => undefined }),
  };

  const fakeMonaco = {
    MarkerSeverity: { Hint: 1, Info: 2, Warning: 4, Error: 8 },
    Uri: { parse: (str: string) => ({ toString: () => str }) },
    languages: {
      DocumentHighlightKind: { Text: 0, Read: 1, Write: 2 },
      getLanguages: () => [{ id: 'typescript' }],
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
      registerEditorOpener: () => ({ dispose: () => undefined }),
      setModelMarkers: () => {
        markerCalls += 1;
      },
      getModel: () => null,
    },
  } as unknown as typeof Monaco;

  const handle = attachModelToBackendLsp(
    fakeMonaco,
    fakeModel as unknown as Monaco.editor.ITextModel,
    {
      projectId: 'proj-1',
      filePath: 'src/warmup.ts',
      manageDiagnostics: false,
    },
    {
      syncDocument: async () => undefined,
      closeDocument: async () => undefined,
      getDiagnostics: async (_pid, opts) => {
        diagCalls.push({ path: opts?.path, limit: opts?.limit });
        return { diagnostics: [], total: 0, truncated: false, projectId: 'proj-1' };
      },
      subscribeDiagnostics: () => () => undefined,
      getStatus: async () => ({
        projectId: 'proj-1',
        servers: [],
        totalErrors: 0,
        totalWarnings: 0,
      }),
    },
  );

  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(diagCalls, [{ path: 'src/warmup.ts', limit: 1 }]);
  assert.equal(markerCalls, 0, 'controlled diagnostics mode must not write markers during warmup');
  handle.dispose();
});
