/**
 * @file 验证 Monaco 编辑器代码片段 Tab 展开完整链路：默认编辑器选项、Emmet Tab 回退委托与 snippet-pack 预选/过滤元数据。
 * @implementation 覆盖 buildMonacoEditorOptions 的 tabCompletion/snippetSuggestions 配置、registerEmmetTabAction 未命中 Emmet 时的 insertBestCompletion 委托与词中/模式边界守卫，以及 createSnippetPackExtension 的 filterText/preselect/长文件前缀排序。
 * @updated 2026-12-30T02:26:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as Monaco from 'monaco-editor';
import type { PluginSnippetPackContribution } from '@shared/editor-extensions';
import type { PrunedMonaco } from '@components/code/monaco/monaco-runtime';
import { buildMonacoEditorOptions } from '@components/code/monaco/view-state-cache';
import { registerEmmetTabAction } from '../../emmet/tab-expansion';
import { createSnippetPackExtension } from '../provider';

test('buildMonacoEditorOptions enables tabCompletion and prioritizes snippetSuggestions at top', () => {
  const opts = buildMonacoEditorOptions({ readOnly: false, wrapLines: true, minimap: false });
  assert.equal(opts.tabCompletion, 'on');
  assert.equal(opts.snippetSuggestions, 'top');
  assert.equal(opts.suggest?.snippetsPreventQuickSuggestions, false);
});

test('registerEmmetTabAction delegates non-Emmet word-end prefix tokens to insertBestCompletion with tab fallback', () => {
  const triggers: Array<{ source: string; handlerId: string; payload: unknown }> = [];
  let registeredAction: Monaco.editor.IActionDescriptor | null = null;
  let lineContent = 'apimodule';
  let cursorColumn = 10;
  let tabCompletionMode: 'on' | 'off' | 'onlySnippets' = 'on';

  const monaco = {
    KeyCode: { Tab: 2 },
    editor: {
      EditorOption: { tabCompletion: 142 },
    },
    Range: class {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    },
  } as unknown as PrunedMonaco;

  const fakeModel = {
    getLanguageId: () => 'typescript',
    getLineContent: () => lineContent,
    getLineCount: () => 1,
    uri: { path: '/src/browser.ts', toString: () => 'file:///src/browser.ts' },
  } as unknown as Monaco.editor.ITextModel;

  const fakeSelection = {
    isEmpty: () => true,
    getPosition: () => ({ lineNumber: 1, column: cursorColumn }) as Monaco.Position,
  } as unknown as Monaco.Selection;

  const fakeEditor = {
    addAction(desc: Monaco.editor.IActionDescriptor) {
      registeredAction = desc;
      return { dispose() {} };
    },
    getModel: () => fakeModel,
    getSelections: () => [fakeSelection],
    getSelection: () => fakeSelection,
    getOption: (opt: number) => (opt === 142 ? tabCompletionMode : undefined),
    getContribution: () => null,
    trigger(source: string, handlerId: string, payload: unknown) {
      triggers.push({ source, handlerId, payload });
    },
    executeEdits: () => true,
  } as unknown as Monaco.editor.IStandaloneCodeEditor;

  const disposable = registerEmmetTabAction({
    monaco,
    editor: fakeEditor,
    getSettings: () => ({
      triggerExpansionOnTab: true,
      showAbbreviationSuggestions: true,
      defaultLang: 'en',
    }),
  });

  assert.ok(registeredAction);
  const runAction = (registeredAction as Monaco.editor.IActionDescriptor).run;

  // 1. After a snippet prefix at word end with tabCompletion='on' -> delegates to insertBestCompletion
  runAction(fakeEditor, undefined);
  assert.deepEqual(triggers[0], {
    source: 'emmet',
    handlerId: 'insertBestCompletion',
    payload: { fallback: 'tab' },
  });

  // 2. Mid-word cursor (foo|bar) -> falls back to plain tab instead of hijacking word editing
  lineContent = 'foobar';
  cursorColumn = 4;
  runAction(fakeEditor, undefined);
  assert.deepEqual(triggers[1], {
    source: 'emmet',
    handlerId: 'tab',
    payload: null,
  });

  // 3. After whitespace -> falls back to plain tab indentation
  lineContent = '  ';
  cursorColumn = 3;
  runAction(fakeEditor, undefined);
  assert.deepEqual(triggers[2], {
    source: 'emmet',
    handlerId: 'tab',
    payload: null,
  });

  // 4. When tabCompletion='onlySnippets' -> does not bypass Monaco's 'on' precondition
  lineContent = 'apimodule';
  cursorColumn = 10;
  tabCompletionMode = 'onlySnippets';
  runAction(fakeEditor, undefined);
  assert.deepEqual(triggers[3], {
    source: 'emmet',
    handlerId: 'tab',
    payload: null,
  });

  // 5. When tabCompletion='off' -> falls back to plain tab
  tabCompletionMode = 'off';
  runAction(fakeEditor, undefined);
  assert.deepEqual(triggers[4], {
    source: 'emmet',
    handlerId: 'tab',
    payload: null,
  });

  disposable.dispose();
});

test('createSnippetPackExtension sets filterText, preselect on exact match, and ranks typed file templates competitively', () => {
  const providers: Monaco.languages.CompletionItemProvider[] = [];
  const monaco = {
    languages: {
      CompletionItemKind: { Snippet: 27 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      registerCompletionItemProvider: (
        _lang: string,
        provider: Monaco.languages.CompletionItemProvider,
      ) => {
        providers.push(provider);
        return { dispose() {} };
      },
    },
  } as unknown as PrunedMonaco;

  const pack: PluginSnippetPackContribution = {
    id: 'http-client-snippets',
    kind: 'snippet-pack',
    name: 'HTTP & API Module Snippets',
    languages: ['typescript'],
    snippets: [
      {
        id: 'http.resource-api-module',
        prefix: ['apimodule', 'api-client'],
        detail: 'Typed Resource API Client Module',
        isFileTemplate: true,
        body: ['export function create${1:Order}Api() {', '  return $0;', '}'],
      },
    ],
  };

  const ext = createSnippetPackExtension('builtin:http-client-snippets', pack);
  const sub = ext.activate({
    monaco,
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: () => ({ dispose() {} }),
    getActiveModelContext: () => undefined,
  });

  const provider = providers[0];
  assert.ok(provider);

  const longFileModel = {
    getLanguageId: () => 'typescript',
    getLineCount: () => 40,
    getLineContent: (line: number) => (line === 40 ? 'api-client' : `const line${line} = ${line};`),
    getWordUntilPosition: () => ({ word: 'client', startColumn: 5, endColumn: 11 }),
  } as unknown as Monaco.editor.ITextModel;

  const exactRes = provider.provideCompletionItems(
    longFileModel,
    { lineNumber: 40, column: 11 } as Monaco.Position,
    {} as Monaco.languages.CompletionContext,
    {} as Monaco.CancellationToken,
  ) as Monaco.languages.CompletionList | null;

  assert.ok(exactRes && exactRes.suggestions.length === 1);
  const item = exactRes.suggestions[0];
  assert.equal(item?.label, 'api-client');
  assert.equal(item?.filterText, 'api-client');
  assert.equal(item?.preselect, true);
  assert.equal(item?.insertTextRules, 4);
  assert.match(item?.sortText ?? '', /^2_snip_/);

  sub.dispose();
});
