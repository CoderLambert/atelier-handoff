/**
 * @file 验证 LSP 性能优化关键回归不变量：dynamicLspRules 引用稳定性、O(1) getAlternativeVersionId 脏检查与前端 Quick Fix 本地短路。
 * @implementation 覆盖空/同签名快照引用复用、altVersion 未变化时跳过 model.getValue() 全文序列化，以及 onlyQuickFix 在无后端 LSP marker 时不发 HTTP 请求。
 * @updated 2026-12-24T01:22:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type * as Monaco from 'monaco-editor';
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import { extractDynamicLspRulesFromSnapshot } from '../monaco-dynamic-languages';
import { ATELIER_LSP_MARKER_OWNER, attachModelToBackendLsp } from '../monaco-lsp-bridge';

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

test('provideCodeActions short-circuits onlyQuickFix when no backend LSP markers exist', async () => {
  let codeActionCalls = 0;
  let syncCalls = 0;
  const captured: {
    fn:
      | ((
          model: unknown,
          range: {
            startLineNumber: number;
            startColumn: number;
            endLineNumber: number;
            endColumn: number;
          },
          context: {
            only?: string;
            markers: Array<{
              owner?: string;
              severity: number;
              message: string;
              startLineNumber: number;
              startColumn: number;
              endLineNumber: number;
              endColumn: number;
            }>;
          },
          token: {
            isCancellationRequested: boolean;
            onCancellationRequested: () => { dispose: () => void };
          },
        ) => Promise<{
          actions: Array<{ title: string; command?: { id: string } }>;
          dispose: () => void;
        }>)
      | null;
  } = { fn: null };

  let altVersion = 1;
  let text = 'export const Card = () => <div className="p-2" />;';
  const fakeModel = {
    uri: { toString: () => 'atelier://proj-1/src/Card.tsx' },
    isDisposed: () => false,
    getLanguageId: () => 'typescript',
    getAlternativeVersionId: () => altVersion,
    getVersionId: () => altVersion,
    getValue: () => text,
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
      registerCodeActionProvider: (
        _lang: string,
        provider: {
          provideCodeActions: NonNullable<typeof captured.fn>;
        },
      ) => {
        captured.fn = provider.provideCodeActions;
        return { dispose: () => undefined };
      },
      registerRenameProvider: () => ({ dispose: () => undefined }),
      registerDocumentFormattingEditProvider: () => ({ dispose: () => undefined }),
    },
    editor: {
      registerEditorOpener: () => ({ dispose: () => undefined }),
      setModelMarkers: () => undefined,
      getModel: () => null,
      getModels: () => [],
    },
  };

  const handle = attachModelToBackendLsp(
    fakeMonaco as unknown as typeof Monaco,
    fakeModel as unknown as Monaco.editor.ITextModel,
    {
      projectId: 'proj-1',
      filePath: 'src/Card.tsx',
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
      getCodeActions: async () => {
        codeActionCalls += 1;
        return [
          {
            title: 'Use canonical class',
            kind: 'quickfix',
            serverId: 'tailwindcss',
            command: {
              title: 'Use canonical class',
              command: 'tailwind.fix',
            },
          },
        ];
      },
    },
  );

  assert.ok(captured.fn, 'code action provider should be registered');
  const range = { startLineNumber: 1, startColumn: 38, endLineNumber: 1, endColumn: 41 };
  const token = {
    isCancellationRequested: false,
    onCancellationRequested: () => ({ dispose: () => undefined }),
  };

  // Mark dirty before testing short-circuit to prove flushSyncNow is also skipped on local short-circuit.
  altVersion = 2;
  text = 'export const Card = () => <div className="px-[16px]" />;';

  const emptyQuickFix = await captured.fn(
    fakeModel,
    range,
    { only: 'quickfix', markers: [] },
    token,
  );
  assert.equal(emptyQuickFix.actions.length, 0);
  assert.equal(codeActionCalls, 0);
  assert.equal(syncCalls, 0);

  const nonLspQuickFix = await captured.fn(
    fakeModel,
    range,
    {
      only: 'quickfix',
      markers: [
        {
          owner: 'json',
          severity: 4,
          message: 'Schema warning',
          ...range,
        },
      ],
    },
    token,
  );
  assert.equal(nonLspQuickFix.actions.length, 1);
  assert.equal(nonLspQuickFix.actions[0]?.command?.id, 'atelier.lsp.sendDiagnosticToAi');
  assert.equal(codeActionCalls, 0);
  assert.equal(syncCalls, 0);

  const lspQuickFix = await captured.fn(
    fakeModel,
    range,
    {
      only: 'quickfix',
      markers: [
        {
          owner: ATELIER_LSP_MARKER_OWNER,
          severity: 4,
          message: 'Tailwind warning',
          ...range,
        },
      ],
    },
    token,
  );
  assert.equal(lspQuickFix.actions.length, 2);
  assert.equal(lspQuickFix.actions[0]?.title, 'Use canonical class');
  assert.equal(lspQuickFix.actions[1]?.command?.id, 'atelier.lsp.sendDiagnosticToAi');
  assert.equal(codeActionCalls, 1);
  assert.equal(syncCalls, 1);

  // Manual Ctrl+. (only === undefined) must still call backend even with zero markers.
  const manualCtrlDot = await captured.fn(fakeModel, range, { markers: [] }, token);
  assert.equal(manualCtrlDot.actions.length, 1);
  assert.equal(codeActionCalls, 2);

  handle.dispose();
});
