/**
 * @file Java (jdtls) 特例 Hook：为每个工作区根注入隔离的 -data 缓存目录。
 * @implementation 仅实现 prepareSpawn 正交钩子，基于 root 绝对路径 SHA-256 前 16 位生成隔离缓存路径。
 * @updated 2026-12-22T03:58:00-08:00
 */
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import type { LspAdapterHook } from './types.js';

export const javaLspHook: LspAdapterHook = {
  async prepareSpawn({ root, candidateSpec, runtime }) {
    if (!candidateSpec) return null;
    if (!runtime.dataDir) return candidateSpec;
    const existingArgs = candidateSpec.args ?? [];
    if (existingArgs.includes('-data')) return candidateSpec;
    const rootHash = createHash('sha256').update(resolve(root)).digest('hex').slice(0, 16);
    return {
      ...candidateSpec,
      args: [...existingArgs, '-data', join(runtime.dataDir, 'lsp-cache', 'jdtls', rootHash)],
    };
  },
};
