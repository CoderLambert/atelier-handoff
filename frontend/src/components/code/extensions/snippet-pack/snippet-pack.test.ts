/**
 * @file 验证可复用代码片段引擎（snippet-pack）的占位符预览渲染、Markdown 文档生成、多语言/模块复用与 React 片段补全。
 * @implementation 覆盖 VS Code 片段占位符与 transform 预览解析、反引号围栏安全转义、结构化官方文档 Markdown（零 isTrusted）、多前缀别名/scope 过滤以及 Nginx/Vue/Python/API 请求模块复用。
 * @updated 2026-12-29T21:18:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as Monaco from 'monaco-editor';
import type { PluginSnippetPackContribution } from '@shared/editor-extensions';
import {
  buildSafeCodeFence,
  buildSnippetDocumentation,
  createSnippetPackExtension,
  renderSnippetPreview,
} from './index';
import { reactSnippetsExtension } from '../react-snippets';

interface RegisteredProvider {
  readonly language: string;
  readonly provider: Monaco.languages.CompletionItemProvider;
  disposed: boolean;
}

function createMockMonaco() {
  const providers: RegisteredProvider[] = [];
  const monaco = {
    languages: {
      CompletionItemKind: { Snippet: 27 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      registerCompletionItemProvider(
        language: string,
        provider: Monaco.languages.CompletionItemProvider,
      ) {
        const entry: RegisteredProvider = { language, provider, disposed: false };
        providers.push(entry);
        return {
          dispose() {
            entry.disposed = true;
          },
        };
      },
    },
  } as unknown as typeof Monaco;

  return { monaco, providers };
}

function createMockModel(lineText: string, languageId = 'typescript') {
  return {
    getLanguageId: () => languageId,
    getWordUntilPosition: (pos: { column: number }) => {
      const before = lineText.slice(0, Math.max(0, pos.column - 1));
      const match = /([A-Za-z0-9_$-]+)$/u.exec(before);
      const word = match?.[1] ?? '';
      return {
        word,
        startColumn: pos.column - word.length,
        endColumn: pos.column,
      };
    },
  } as unknown as Monaco.editor.ITextModel;
}

test('renderSnippetPreview resolves placeholders, nested placeholders, choices, transforms, and escapes', () => {
  // useState transform: ${1/(.*)/${1:/capitalize}/} resolves against ${1:state} -> State
  const useStateBody =
    'const [${1:state}, set${1/(.*)/${1:/capitalize}/}] = useState(${2:initialValue});';
  assert.equal(
    renderSnippetPreview(useStateBody),
    'const [state, setState] = useState(initialValue);',
  );

  // Repeated tabstop reference + $0 cursor removal
  const rfcBody = [
    'interface ${1:ComponentName}Props {',
    '  $2',
    '}',
    'export function ${1:ComponentName}({ $3 }: ${1:ComponentName}Props) {',
    '  return <div>$0</div>;',
    '}',
  ].join('\n');
  assert.equal(
    renderSnippetPreview(rfcBody),
    [
      'interface ComponentNameProps {',
      '  ',
      '}',
      'export function ComponentName({  }: ComponentNameProps) {',
      '  return <div></div>;',
      '}',
    ].join('\n'),
  );

  // Choice placeholder ${1|GET,POST,PUT|} -> first option GET
  assert.equal(renderSnippetPreview("method: '${1|GET,POST,PUT|}'"), "method: 'GET'");

  // Escaped dollar sign in Nginx/shell snippets (e.g. \$host) stays literal $host
  assert.equal(
    renderSnippetPreview('proxy_set_header Host \\$host;'),
    'proxy_set_header Host $host;',
  );
});

test('buildSafeCodeFence widens fence when code contains triple backticks', () => {
  const fence = buildSafeCodeFence('const md = ```hello```;', 'ts');
  assert.ok(fence.startsWith('````ts\n'));
  assert.ok(fence.endsWith('\n````'));
});

test('buildSnippetDocumentation renders category, description, rendered code preview, notes, example, and safe docsUrl without isTrusted', () => {
  const pack: PluginSnippetPackContribution = {
    id: 'http-api',
    kind: 'snippet-pack',
    name: 'Frontend API Snippets',
    languages: ['typescript'],
    snippets: [
      {
        prefix: ['fetchapi', 'fapi'],
        detail: 'Typed Fetch API Request Helper',
        category: 'HTTP Request',
        description: 'Reusable typed fetch wrapper with AbortSignal timeout and status validation.',
        notes: ['Pass AbortSignal to cancel stale requests on unmount.'],
        docsUrl: 'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API',
        previewLanguage: 'ts',
        body: [
          'export async function ${1:fetchResource}<T>(url: string, signal?: AbortSignal): Promise<T> {',
          '  const res = await fetch(url, { signal });',
          '  if (!res.ok) throw new Error(`HTTP \\${res.status}`);',
          '  return (await res.json()) as T;',
          '}',
        ],
        example: 'const user = await fetchResource<User>("/api/user");',
      },
    ],
  };

  const firstSnippet = pack.snippets[0];
  assert.ok(firstSnippet);
  const doc = buildSnippetDocumentation(firstSnippet, pack, 'typescript');
  assert.equal(doc.isTrusted, undefined);
  assert.match(doc.value, /HTTP Request/);
  assert.match(doc.value, /Reusable typed fetch wrapper/);
  assert.match(doc.value, /```ts\nexport async function fetchResource<T>/);
  assert.match(doc.value, /Pass AbortSignal/);
  assert.match(doc.value, /fetchResource<User>\("\/api\/user"\)/);
  assert.match(doc.value, /https:\/\/developer\.mozilla\.org\/en-US\/docs\/Web\/API\/Fetch_API/);
});

test('createSnippetPackExtension supports multi-prefix aliases, per-snippet scope filtering, and clean disposal for any language pack', () => {
  const { monaco, providers } = createMockMonaco();
  const multiPack: PluginSnippetPackContribution = {
    id: 'multi-lang-pack',
    kind: 'snippet-pack',
    name: 'Multi-Lang Pack',
    languages: ['python', 'nginx'],
    snippets: [
      {
        prefix: ['pyfast', 'fapi'],
        detail: 'FastAPI Route Handler',
        scope: ['python'],
        body: [
          '@app.get("${1:/items}")',
          'async def ${2:list_items}():',
          '    return {"ok": True}',
        ],
      },
      {
        prefix: 'ngxloc',
        detail: 'Nginx Location Block',
        scope: ['nginx'],
        body: ['location ${1:/api/} {', '  proxy_pass http://${2:127.0.0.1:8000};', '}'],
      },
    ],
  };

  const ext = createSnippetPackExtension('plugin:demo:multi-lang-pack', multiPack);
  const disposable = ext.activate({
    monaco,
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: () => ({ dispose() {} }),
    getActiveModelContext: () => undefined,
  });

  assert.equal(providers.length, 2);
  const pyProvider = providers.find((p) => p.language === 'python');
  const ngxProvider = providers.find((p) => p.language === 'nginx');
  assert.ok(pyProvider);
  assert.ok(ngxProvider);

  const pyResult = pyProvider.provider.provideCompletionItems(
    createMockModel('fa', 'python'),
    { lineNumber: 1, column: 3 } as Monaco.Position,
    {} as Monaco.languages.CompletionContext,
    {} as Monaco.CancellationToken,
  ) as Monaco.languages.CompletionList | null;

  assert.ok(pyResult);
  // Matches alias 'fapi' in python, excludes nginx-scoped 'ngxloc'
  assert.deepEqual(
    pyResult.suggestions.map((s) => s.label),
    ['fapi'],
  );
  assert.equal(pyResult.suggestions[0]?.detail, 'FastAPI Route Handler');

  const ngxResult = ngxProvider.provider.provideCompletionItems(
    createMockModel('ngx', 'nginx'),
    { lineNumber: 1, column: 4 } as Monaco.Position,
    {} as Monaco.languages.CompletionContext,
    {} as Monaco.CancellationToken,
  ) as Monaco.languages.CompletionList | null;
  assert.ok(ngxResult);
  assert.deepEqual(
    ngxResult.suggestions.map((s) => s.label),
    ['ngxloc'],
  );

  disposable.dispose();
  assert.ok(providers.every((p) => p.disposed));
});

test('reactSnippetsExtension registers all TS/JS/TSX/JSX languages and provides rendered preview + official React docs for usememo/usestate/fetchapi', () => {
  const { monaco, providers } = createMockMonaco();
  const disposable = reactSnippetsExtension.activate({
    monaco,
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: () => ({ dispose() {} }),
    getActiveModelContext: () => undefined,
  });

  const languages = providers.map((p) => p.language).sort();
  assert.deepEqual(languages, ['javascript', 'javascriptreact', 'typescript', 'typescriptreact']);

  const tsxProvider = providers.find((p) => p.language === 'typescriptreact');
  assert.ok(tsxProvider);
  const usResult = tsxProvider.provider.provideCompletionItems(
    createMockModel('us', 'typescriptreact'),
    { lineNumber: 1, column: 3 } as Monaco.Position,
    {} as Monaco.languages.CompletionContext,
    {} as Monaco.CancellationToken,
  ) as Monaco.languages.CompletionList | null;

  assert.ok(usResult);
  const useMemo = usResult.suggestions.find((s) => s.label === 'usememo');
  assert.ok(useMemo, 'expected usememo completion item');
  const useMemoDoc =
    typeof useMemo.documentation === 'string'
      ? useMemo.documentation
      : (useMemo.documentation?.value ?? '');
  assert.match(useMemoDoc, /useMemo/);
  assert.match(useMemoDoc, /https:\/\/react\.dev\/reference\/react\/useMemo/);
  assert.doesNotMatch(useMemoDoc, /\$\{1:/, 'preview should not expose raw snippet tabstop syntax');

  const useState = usResult.suggestions.find((s) => s.label === 'usestate');
  assert.ok(useState, 'expected usestate completion item');
  const useStateDoc =
    typeof useState.documentation === 'string'
      ? useState.documentation
      : (useState.documentation?.value ?? '');
  assert.match(useStateDoc, /const \[state, setState\] = useState\(initialValue\);/);

  // Module-level API request snippet is also available
  const apiResult = tsxProvider.provider.provideCompletionItems(
    createMockModel('fetch', 'typescriptreact'),
    { lineNumber: 1, column: 6 } as Monaco.Position,
    {} as Monaco.languages.CompletionContext,
    {} as Monaco.CancellationToken,
  ) as Monaco.languages.CompletionList | null;
  assert.ok(apiResult);
  assert.ok(apiResult.suggestions.some((s) => s.label === 'fetchapi'));

  disposable.dispose();
});

test('seedExpandSuggestionDocsDefault enables expandSuggestionDocs when unset and preserves explicit user toggle', async () => {
  const { EXPAND_SUGGESTION_DOCS_STORAGE_KEY, seedExpandSuggestionDocsDefault } =
    await import('@components/code/monaco-peek-geometry');
  const storeMap = new Map<string, string>();
  const storage = {
    get: (key: string) => storeMap.get(key),
    store: (key: string, value: string) => {
      storeMap.set(key, value);
    },
  };

  seedExpandSuggestionDocsDefault(storage);
  assert.equal(storeMap.get(EXPAND_SUGGESTION_DOCS_STORAGE_KEY), 'true');

  // User manually collapses docs via Ctrl+Space -> must NOT be overwritten on subsequent calls
  storeMap.set(EXPAND_SUGGESTION_DOCS_STORAGE_KEY, 'false');
  seedExpandSuggestionDocsDefault(storage);
  assert.equal(storeMap.get(EXPAND_SUGGESTION_DOCS_STORAGE_KEY), 'false');
});
