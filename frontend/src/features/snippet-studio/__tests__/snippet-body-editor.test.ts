/**
 * @file 回归测试 SnippetBodyEditor 模型 URI 隔离、Monaco 统一 4px 滚动条选项与补全详情自动换行 CSS 契约。
 * @implementation 防止后续重构时忽略 snippetKey 导致切换片段复用旧 scrollTop、或丢失对 Monaco suggest.css `.monaco-tokenized-source` 的 white-space 覆写。
 * @updated 2026-12-30T04:03:00-08:00
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { buildMonacoEditorOptions } from '@components/code/monaco/view-state-cache';
import { resolveSnippetBodyFilePath } from '../snippet-body-editor';

test('resolveSnippetBodyFilePath isolates Monaco model URIs per snippet key and encodes reserved chars', () => {
  const first = resolveSnippetBodyFilePath('builtin:react-snippets-0', 'typescriptreact');
  const second = resolveSnippetBodyFilePath('builtin:react-snippets-1', 'typescriptreact');
  assert.notEqual(first, second);
  assert.equal(first, 'snippet-studio://active-body/builtin%3Areact-snippets-0.typescriptreact');
  assert.equal(
    resolveSnippetBodyFilePath('pack/with #hash', ''),
    'snippet-studio://active-body/pack%2Fwith%20%23hash.txt',
  );
});

test('buildMonacoEditorOptions configures thin shadowless 4px scrollbars with wheel passthrough', () => {
  const options = buildMonacoEditorOptions({
    readOnly: false,
    wrapLines: true,
    minimap: false,
  });
  assert.equal(options.scrollBeyondLastLine, false);
  assert.equal(options.scrollbar?.verticalSliderSize, 4);
  assert.equal(options.scrollbar?.horizontalSliderSize, 4);
  assert.equal(options.scrollbar?.verticalScrollbarSize, 8);
  assert.equal(options.scrollbar?.horizontalScrollbarSize, 8);
  assert.equal(options.scrollbar?.useShadows, false);
  assert.equal(options.scrollbar?.alwaysConsumeMouseWheel, false);
});

test('monaco-suggest-widget.css overrides Monaco tokenized source white-space:pre and styles 4px sliders', () => {
  const cssPath = resolve(
    import.meta.dirname,
    '../../../components/code/monaco-suggest-widget.css',
  );
  const css = readFileSync(cssPath, 'utf8');
  assert.match(
    css,
    /\.docs\.markdown-docs[\s\S]*?\.monaco-tokenized-source[\s\S]*?white-space:\s*pre-wrap\s*!important/,
  );
  assert.match(css, /\.scrollbar\.vertical\s*>\s*\.slider[\s\S]*?width:\s*4px\s*!important/);
  assert.match(css, /\.scrollbar\.horizontal\s*>\s*\.slider[\s\S]*?height:\s*4px\s*!important/);
  assert.match(css, /border-radius:\s*999px/);
  assert.match(css, /--ui-scrollbar-thumb/);
});
