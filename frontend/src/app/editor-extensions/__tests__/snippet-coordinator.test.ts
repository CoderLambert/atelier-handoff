/**
 * @file 验证前端 SnippetCoordinator 端到端链路：HTTP JSON -> Zod 校验 -> Monaco Provider 注册 -> rfc 补全命中与失败重试。
 * @implementation 拦截 globalThis.fetch 模拟服务端真实返回值（含带冒号 qualifiedPackId 与带井号 canonicalId），验证正常注册命中与异常告警后 slot 驱逐重试。
 * @updated 2026-12-30T03:07:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '@components/code/monaco/monaco-runtime';
import { createSnippetCoordinator } from '../snippet-coordinator';

function createFakeContext() {
  const registered: Array<{ language: string; provider: Monaco.languages.CompletionItemProvider }> =
    [];
  const monaco = {
    languages: {
      CompletionItemKind: { Snippet: 27 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      registerCompletionItemProvider: (
        language: string,
        provider: Monaco.languages.CompletionItemProvider,
      ) => {
        registered.push({ language, provider });
        return { dispose() {} };
      },
    },
  } as unknown as PrunedMonaco;

  const ctx = {
    monaco,
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: () => ({ dispose() {} }),
    getActiveModelContext: () => undefined,
  };

  return { ctx, registered };
}

test('createSnippetCoordinator parses qualified IDs through real API client and serves rfc completion', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    assert.match(url, /\/api\/editor-extensions\/snippets\/resolved\?language=typescript/);
    return new Response(
      JSON.stringify({
        language: 'typescript',
        revision: 'rev-1',
        totalSnippets: 2,
        packs: [
          {
            id: 'builtin:react-snippets',
            kind: 'snippet-pack',
            name: 'React & TypeScript Snippets',
            languages: ['typescript'],
            snippets: [
              {
                id: 'react.function-component-props',
                prefix: ['rfc', 'rfcp'],
                detail: 'React Function Component with Props',
                isFileTemplate: true,
                body: ['export function ${1:ComponentName}() {', '  return <div>$0</div>;', '}'],
              },
            ],
          },
          {
            id: 'user:custom-pack',
            kind: 'snippet-pack',
            name: 'Custom Pack',
            languages: ['typescript'],
            snippets: [
              {
                id: 'user:custom-pack:mylog#0',
                prefix: 'mylog',
                detail: 'My Log',
                body: 'console.log($1);$0',
              },
            ],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const { ctx, registered } = createFakeContext();
  const coordinator = createSnippetCoordinator(ctx);
  try {
    await coordinator.ensureLanguageLoaded('typescript', null);
    assert.equal(registered.length, 2, 'should register both builtin and user snippet providers');

    const model = {
      getLanguageId: () => 'typescript',
      getLineCount: () => 1,
      getLineContent: () => 'rfc',
      getWordUntilPosition: () => ({ word: 'rfc', startColumn: 1, endColumn: 4 }),
    } as unknown as Monaco.editor.ITextModel;

    const reactProvider = registered[0]?.provider;
    assert.ok(reactProvider);
    const list = reactProvider.provideCompletionItems(
      model,
      { lineNumber: 1, column: 4 } as Monaco.Position,
      {} as Monaco.languages.CompletionContext,
      {} as Monaco.CancellationToken,
    ) as Monaco.languages.CompletionList | null;

    assert.ok(list && list.suggestions.length === 2);
    const exactMatch = list.suggestions.find((s) => s.label === 'rfc');
    assert.ok(exactMatch, 'exact rfc prefix must be present in completion list');
    assert.equal(exactMatch.preselect, true);
    assert.equal(exactMatch.filterText, 'rfc');
    assert.equal(exactMatch.insertTextRules, 4);
  } finally {
    coordinator.dispose();
    globalThis.fetch = origFetch;
  }
});

test('createSnippetCoordinator warns on failed load, evicts slot, and retries on next open', async () => {
  const origFetch = globalThis.fetch;
  const origWarn = console.warn;
  let attempts = 0;
  const warnings: unknown[][] = [];

  console.warn = (...args: unknown[]) => {
    warnings.push(args);
  };
  globalThis.fetch = async () => {
    attempts += 1;
    if (attempts === 1) {
      return new Response(JSON.stringify({ error: 'boom' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({
        language: 'typescript',
        revision: 'rev-2',
        totalSnippets: 1,
        packs: [
          {
            id: 'builtin:react-snippets',
            kind: 'snippet-pack',
            name: 'React & TypeScript Snippets',
            languages: ['typescript'],
            snippets: [
              {
                id: 'builtin:react-snippets:rfc#0',
                prefix: 'rfc',
                detail: 'React Component',
                body: 'export function App() { return null; }',
              },
            ],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const { ctx, registered } = createFakeContext();
  const coordinator = createSnippetCoordinator(ctx);
  try {
    await coordinator.ensureLanguageLoaded('typescript', null);
    assert.equal(attempts, 1);
    assert.equal(registered.length, 0);
    assert.equal(warnings.length, 1, 'should warn instead of silently swallowing load failure');

    // Retry must succeed because uninitialized slot was evicted.
    await coordinator.ensureLanguageLoaded('typescript', null);
    assert.equal(attempts, 2);
    assert.equal(registered.length, 1);
  } finally {
    coordinator.dispose();
    globalThis.fetch = origFetch;
    console.warn = origWarn;
  }
});
