/**
 * @file 提供内置托管 ast-grep LSP 的正交启动钩子，复用单源二进制并动态注入配置文件路径。
 * @implementation 跳过默认系统 PATH 探测，仅通过 resolveBundledAstGrepBinary 解析随包分发的 ast-grep；在项目根存在常规 sgconfig.yml/yaml 时传 ['lsp']，仅存在常规 .atelier/ast-rules/sgconfig.yml 时附加 -c，缺失常规配置或二进制不可用时均 fail-open 返回 null。
 * @updated 2026-12-27T10:03:00-08:00
 */
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { resolveBundledAstGrepBinary } from '#server/modules/ast-rules/index.js';
import type { LspServerSpawnSpec } from '../types.js';
import type { LspAdapterHook } from './types.js';

const ATELIER_AST_CONFIG_REL_PATH = '.atelier/ast-rules/sgconfig.yml';

export interface CreateAstGrepLspHookOptions {
  readonly resolveBinary?: () => string;
}

async function isRegularFile(filePath: string): Promise<boolean> {
  try {
    return (await lstat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function resolveAstGrepLspArgs(root: string): Promise<readonly string[] | null> {
  const hasRootConfig =
    (await isRegularFile(join(root, 'sgconfig.yml'))) ||
    (await isRegularFile(join(root, 'sgconfig.yaml')));
  if (hasRootConfig) {
    return ['lsp'];
  }
  if (await isRegularFile(join(root, ATELIER_AST_CONFIG_REL_PATH))) {
    return ['lsp', '-c', ATELIER_AST_CONFIG_REL_PATH];
  }
  return null;
}

export function createAstGrepLspHook(options: CreateAstGrepLspHookOptions = {}): LspAdapterHook {
  const resolveBinary = options.resolveBinary ?? (() => resolveBundledAstGrepBinary());

  return {
    replacesDefaultProbe: true,
    async prepareSpawn({ manifest, root }): Promise<LspServerSpawnSpec | null> {
      const args = await resolveAstGrepLspArgs(root);
      if (!args) return null;

      let binaryPath: string;
      try {
        binaryPath = resolveBinary();
      } catch {
        return null;
      }
      if (!binaryPath) return null;

      return {
        serverId: manifest.lspServerId ?? 'ast-grep',
        backend: 'stdio',
        languageIds: manifest.languages,
        root,
        command: binaryPath,
        args,
      };
    },
  };
}

export const astGrepLspHook: LspAdapterHook = createAstGrepLspHook();
