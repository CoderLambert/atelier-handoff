/**
 * @file 集中注册通用 LSP 适配器的具名特例 Hook 映射表。
 * @implementation 仅按 hookId 返回对应正交 Hook 对象，保持无环且零运行时副作用。
 * @updated 2026-12-28T13:54:00-08:00
 */
import type { LspHookId } from '#shared/editor-extensions/index.js';
import { astGrepLspHook } from './ast-grep.js';
import { goLspHook } from './go.js';
import { javaLspHook } from './java.js';
import { jsonYamlLspHook } from './json-yaml.js';
import { oxlintLspHook } from './oxlint.js';
import { rustLspHook } from './rust.js';
import type { LspAdapterHook } from './types.js';
import { typescriptLspHook } from './typescript.js';
import { vueLspHook } from './vue.js';

export type { LspAdapterHook, LspHookRuntimeContext } from './types.js';

const HOOKS_BY_ID: Readonly<Partial<Record<LspHookId, LspAdapterHook>>> = {
  go: goLspHook,
  java: javaLspHook,
  rust: rustLspHook,
  typescript: typescriptLspHook,
  'json-yaml': jsonYamlLspHook,
  vue: vueLspHook,
  'ast-grep': astGrepLspHook,
  oxlint: oxlintLspHook,
};

export function getLspAdapterHook(hookId?: LspHookId): LspAdapterHook | undefined {
  return hookId ? HOOKS_BY_ID[hookId] : undefined;
}
