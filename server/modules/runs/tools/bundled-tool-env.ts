/**
 * @file 解析随包内置专业工具路径并生成面向 Agent 子进程的 fail-open 环境变量映射。
 * @implementation 通过声明式注册表统一管理 AST_GREP_PATH、AST_GREP_HELPER（及未来 jq/rtk 等）的随包解析，保留外部覆盖权、缺失时静默跳过且绝不修改全局 PATH。
 * @updated 2026-12-28T03:36:00-08:00
 */
import { statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBundledAstGrepBinary } from '#server/modules/ast-rules/index.js';

const DEFAULT_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export interface BundledToolEnvEntry {
  readonly envVar: string;
  readonly resolveValue: () => string | undefined;
}

function isRegularFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

export function resolveBuiltinSkillAssetPath(
  slug: string,
  relativePath: string,
  repoRoot = DEFAULT_REPO_ROOT,
): string | undefined {
  const candidate = join(repoRoot, 'server/assets/builtin-skills', slug, relativePath);
  return isRegularFile(candidate) ? candidate : undefined;
}

const DEFAULT_BUNDLED_TOOL_REGISTRY: readonly BundledToolEnvEntry[] = [
  {
    envVar: 'AST_GREP_PATH',
    resolveValue: () => resolveBundledAstGrepBinary(),
  },
  {
    envVar: 'AST_GREP_HELPER',
    resolveValue: () => resolveBuiltinSkillAssetPath('ast-grep', 'scripts/ast-grep.mjs'),
  },
];

export function resolveBundledToolEnv(
  baseEnv?: NodeJS.ProcessEnv,
  registry: readonly BundledToolEnvEntry[] = DEFAULT_BUNDLED_TOOL_REGISTRY,
): Record<string, string> {
  const resolved: Record<string, string> = {};
  for (const entry of registry) {
    if (baseEnv?.[entry.envVar]?.trim()) continue;
    try {
      const value = entry.resolveValue()?.trim();
      if (value) resolved[entry.envVar] = value;
    } catch {
      // Fail-open: missing or unsupported bundled binary never blocks Agent runs.
    }
  }
  return resolved;
}
