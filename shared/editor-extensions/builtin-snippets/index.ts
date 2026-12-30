/**
 * @file 聚合全部内置只读基线代码片段包（React、Vue、Python、Nginx、HTTP 模块）。
 * @implementation 提供确定性数组与按 ID 查找辅助函数，供服务端 SnippetService 与前端内置扩展共享。
 * @updated 2026-12-30T08:15:00-08:00
 */
import type { SnippetPackFile } from '../snippet-schema.js';
import { BUILTIN_HTTP_CLIENT_SNIPPET_PACK } from './http-client.js';
import { BUILTIN_MARKDOWN_SNIPPET_PACK } from './markdown.js';
import { BUILTIN_NGINX_SNIPPET_PACK } from './nginx.js';
import { BUILTIN_PYTHON_SNIPPET_PACK } from './python.js';
import { BUILTIN_REACT_SNIPPET_PACK } from './react.js';
import { BUILTIN_VUE_SNIPPET_PACK } from './vue.js';

export {
  BUILTIN_REACT_SNIPPET_PACK,
  BUILTIN_VUE_SNIPPET_PACK,
  BUILTIN_PYTHON_SNIPPET_PACK,
  BUILTIN_NGINX_SNIPPET_PACK,
  BUILTIN_HTTP_CLIENT_SNIPPET_PACK,
};

export const BUILTIN_SNIPPET_PACKS: readonly SnippetPackFile[] = [
  BUILTIN_REACT_SNIPPET_PACK,
  BUILTIN_VUE_SNIPPET_PACK,
  BUILTIN_PYTHON_SNIPPET_PACK,
  BUILTIN_NGINX_SNIPPET_PACK,
  BUILTIN_HTTP_CLIENT_SNIPPET_PACK,
  BUILTIN_MARKDOWN_SNIPPET_PACK,
];

export function getBuiltinSnippetPackById(packId: string): SnippetPackFile | null {
  return BUILTIN_SNIPPET_PACKS.find((pack) => pack.id === packId) ?? null;
}
