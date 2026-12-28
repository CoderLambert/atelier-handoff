/**
 * @file 发现项目生效的 ast-grep 配置文件路径（仓根 sgconfig -> .atelier/ast-rules -> 兜底内置规则）。
 * @implementation 严格只读探测，绝不在目标仓库根目录自动生成或修改配置文件；兜底内置配置优先探测打包态 ATELIER_RUNTIME_ROOT 与 process.resourcesPath 下的 runtime/server/assets/ast-rules/sgconfig.yml，开发态回落仓根 server/assets/ast-rules/sgconfig.yml。
 * @updated 2026-12-28T03:20:00-06:00
 */
import { lstatSync } from 'node:fs';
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

export interface ResolveBuiltinAstRulesConfigOptions {
  readonly packagedRuntimeRoot?: string;
  readonly resourcesPath?: string;
  readonly devRepoRoot?: string;
}

const DEFAULT_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const BUILTIN_AST_RULES_REL_PATH = 'server/assets/ast-rules/sgconfig.yml';
const PACKAGED_RUNTIME_AST_RULES_REL_PATH = 'runtime/server/assets/ast-rules/sgconfig.yml';

function isRegularFileSync(path: string): boolean {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
}

export function resolveBuiltinAstRulesConfigPath(
  options: ResolveBuiltinAstRulesConfigOptions = {},
): string {
  const packagedRoot =
    options.packagedRuntimeRoot !== undefined
      ? options.packagedRuntimeRoot.trim()
      : (process.env.ATELIER_RUNTIME_ROOT?.trim() ?? '');
  const resourcesPath =
    options.resourcesPath !== undefined
      ? options.resourcesPath.trim()
      : ((process as NodeJS.Process & { resourcesPath?: string }).resourcesPath?.trim() ?? '');
  const devRepoRoot = options.devRepoRoot ?? DEFAULT_REPO_ROOT;

  const candidates: string[] = [];
  if (packagedRoot) {
    candidates.push(join(packagedRoot, BUILTIN_AST_RULES_REL_PATH));
    candidates.push(join(packagedRoot, PACKAGED_RUNTIME_AST_RULES_REL_PATH));
  }
  if (resourcesPath) {
    candidates.push(join(resourcesPath, PACKAGED_RUNTIME_AST_RULES_REL_PATH));
  }

  for (const candidate of candidates) {
    if (isRegularFileSync(candidate)) {
      return candidate;
    }
  }

  return join(devRepoRoot, BUILTIN_AST_RULES_REL_PATH);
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
