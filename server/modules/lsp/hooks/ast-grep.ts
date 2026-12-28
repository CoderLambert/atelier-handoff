/**
 * @file 提供内置托管 ast-grep LSP 的正交启动钩子，复用单源二进制并动态注入配置文件路径。
 * @implementation 跳过默认系统 PATH 探测，仅通过 resolveBundledAstGrepBinary 解析随包分发的 ast-grep；复用 discoverAstRulesConfig(root) 保持与规则目录和写后自愈一致的优先级（workspace-root 传 ['lsp']，其余传 ['lsp', '-c', ...]）；配置与二进制均不可用时 fail-open 返回 null。
 * @updated 2026-12-28T03:20:00-06:00
 */
import { lstat } from 'node:fs/promises';
import {
  discoverAstRulesConfig,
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
  const discovered = await discoverAstRulesConfig(root, {
    builtinConfigPath: resolveBuiltinConfigPath(),
  });
  if (discovered.configSource === 'workspace-root') {
    return ['lsp'];
  }
  if (discovered.configSource === 'atelier-dir') {
    return ['lsp', '-c', ATELIER_AST_CONFIG_REL_PATH];
  }
  if (discovered.configPath && (await isRegularFile(discovered.configPath))) {
    return ['lsp', '-c', discovered.configPath];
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
