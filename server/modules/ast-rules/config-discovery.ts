/**
 * @file 发现项目生效的 ast-grep 配置文件路径（仓根 sgconfig -> .atelier/ast-rules -> 兜底内置规则）。
 * @implementation 严格只读探测，绝不在目标仓库根目录自动生成或修改配置文件。
 * @updated 2026-12-27T08:56:00-08:00
 */
import { lstat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type AstRulesConfigSource = 'workspace-root' | 'atelier-dir' | 'builtin';

export interface DiscoveredAstRulesConfig {
  readonly configPath: string;
  readonly configDir: string;
  readonly configSource: AstRulesConfigSource;
}

export interface DiscoverAstRulesConfigOptions {
  readonly builtinConfigPath?: string;
}

const DEFAULT_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export function resolveBuiltinAstRulesConfigPath(): string {
  return join(DEFAULT_REPO_ROOT, 'scripts/checks/ast-rules/sgconfig.yml');
}

async function isRegularFile(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isFile();
  } catch {
    return false;
  }
}

export async function discoverAstRulesConfig(
  projectRoot: string,
  options: DiscoverAstRulesConfigOptions = {},
): Promise<DiscoveredAstRulesConfig> {
  const candidates: ReadonlyArray<{
    readonly path: string;
    readonly source: AstRulesConfigSource;
  }> = [
    { path: join(projectRoot, 'sgconfig.yml'), source: 'workspace-root' },
    { path: join(projectRoot, 'sgconfig.yaml'), source: 'workspace-root' },
    { path: join(projectRoot, '.atelier/ast-rules/sgconfig.yml'), source: 'atelier-dir' },
  ];

  for (const candidate of candidates) {
    if (await isRegularFile(candidate.path)) {
      return {
        configPath: candidate.path,
        configDir: dirname(candidate.path),
        configSource: candidate.source,
      };
    }
  }

  const builtinPath = options.builtinConfigPath ?? resolveBuiltinAstRulesConfigPath();
  return {
    configPath: builtinPath,
    configDir: dirname(builtinPath),
    configSource: 'builtin',
  };
}
