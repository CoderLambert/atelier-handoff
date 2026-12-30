/**
 * @file 内置 React / TypeScript 高频代码片段扩展（builtin.react-snippets）。
 * @implementation 直接消费 @shared/editor-extensions 的 BUILTIN_REACT_SNIPPET_PACK 唯一事实源，避免前后端片段定义漂移。
 * @updated 2026-12-30T14:30:00+08:00
 */
import {
  BUILTIN_REACT_SNIPPET_PACK,
  type PluginSnippetPackContribution,
} from '@shared/editor-extensions';
import { createSnippetPackExtension } from './snippet-pack';
import type { MonacoClientExtension } from './types';

export const REACT_TS_SNIPPET_PACK: PluginSnippetPackContribution = {
  id: BUILTIN_REACT_SNIPPET_PACK.id,
  kind: 'snippet-pack',
  name: BUILTIN_REACT_SNIPPET_PACK.name,
  ...(BUILTIN_REACT_SNIPPET_PACK.description
    ? { description: BUILTIN_REACT_SNIPPET_PACK.description }
    : {}),
  ...(BUILTIN_REACT_SNIPPET_PACK.previewLanguage
    ? { previewLanguage: BUILTIN_REACT_SNIPPET_PACK.previewLanguage }
    : {}),
  languages: [...BUILTIN_REACT_SNIPPET_PACK.languages],
  snippets: [...BUILTIN_REACT_SNIPPET_PACK.snippets],
};

export const reactSnippetsExtension: MonacoClientExtension = createSnippetPackExtension(
  'builtin.react-snippets',
  REACT_TS_SNIPPET_PACK,
);
