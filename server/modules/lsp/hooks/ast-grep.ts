/**
 * @file 提供内置托管 ast-grep LSP 的正交启动钩子，复用单源二进制并动态注入配置文件路径。
 * @implementation 跳过默认系统 PATH 探测，仅通过 resolveBundledAstGrepBinary 解析随包分发的 ast-grep；按项目根 sgconfig.yml/yaml -> .atelier/ast-rules/sgconfig.yml -> 兜底内置规则配置（scripts/checks/ast-rules/sgconfig.yml）的统一优先级注入 -c 参数，与规则目录和写后自愈保持一致；配置与二进制均不可用时 fail-open 返回 null。
 * @updated 2026-12-27T12:22:00-08:00
 */
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  resolveBuiltinAstRulesConfigPath,
  resolveBundledAstGrepBinary,
} from '#server/modules/ast-rules/index.js';
import type { LspServerSpawnSpec } from '../types.js';
import type { LspAdapterHook } from './types.js';

const ATELIER_AST_CONFIG_REL_PATH = '.atelier/ast-rules/sgconfig.yml';

export interface CreateAstGrepLspHookOptions {
  readonly resolveBinary?: () => string;
  readonly resolveBuiltinConfigPath?: () => string;
}

async function isRegularFile(filePath: string): Promise<boolean> {
  try {
    return (await lstat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function resolveAstGrepLspArgs(
  root: string,
  resolveBuiltinConfigPath: () => string,
): Promise<readonly string[] | null> {
  const hasRootConfig =
    (await isRegularFile(join(root, 'sgconfig.yml'))) ||
    (await isRegularFile(join(root, 'sgconfig.yaml')));
  if (hasRootConfig) {
    return ['lsp'];
  }
  if (await isRegularFile(join(root, ATELIER_AST_CONFIG_REL_PATH))) {
    return ['lsp', '-c', ATELIER_AST_CONFIG_REL_PATH];
  }
  const builtinConfigPath = resolveBuiltinConfigPath();
  if (builtinConfigPath && (await isRegularFile(builtinConfigPath))) {
    return ['lsp', '-c', builtinConfigPath];
  }
  return null;
}

export function createAstGrepLspHook(options: CreateAstGrepLspHookOptions = {}): LspAdapterHook {
  const resolveBinary = options.resolveBinary ?? (() => resolveBundledAstGrepBinary());
  const resolveBuiltinConfigPath =
    options.resolveBuiltinConfigPath ?? (() => resolveBuiltinAstRulesConfigPath());

  return {
    replacesDefaultProbe: true,
    async prepareSpawn({ manifest, root }): Promise<LspServerSpawnSpec | null> {
      const args = await resolveAstGrepLspArgs(root, resolveBuiltinConfigPath);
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
