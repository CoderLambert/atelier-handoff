/**
 * @file 基于 Git 变更范围计算 format:check 增量检查目标，并在配置变更或基线不可靠时自动回退全仓检查。
 * @implementation 合并相对基线分支的已提交变更、暂存区、工作区修改与未跟踪新文件，与 PRETTIER_GLOBS 白名单取交集；命中格式化配置/依赖变更、浅克隆、无可靠 Git 基线、超大变更集或显式 --full-format / --no-cache 时 fail-safe 回退全量 Prettier 检查。
 * @updated 2026-12-27T11:51:30-08:00
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';

export const PRETTIER_GLOBS: readonly string[] = [
  '{desktop,server,shared,scripts,tests}/**/*.{ts,mts,cts,js,mjs}',
  'packages/markdown/scripts/*.mts',
  'package.json',
  'tsconfig*.json',
  '.prettierrc.json',
  'frontend/**/*.{tsx,ts,css,html,json}',
  'examples/plugins/*/src/**/*.{ts,tsx,css}',
];

const DEFAULT_MAX_INCREMENTAL_FILES = 200;
const ZERO_SHA = '0000000000000000000000000000000000000000';

const FULL_FORMAT_TRIGGER_FILES = new Set([
  '.prettierrc.json',
  '.prettierignore',
  '.gitignore',
  '.editorconfig',
  'package.json',
  'package-lock.json',
]);

const NESTED_FORMAT_CONFIG_RE =
  /(?:^|\/)(?:\.prettierrc(?:\.[^/]+)?|prettier\.config\.[^/]+|\.prettierignore|\.gitignore|\.editorconfig)$/;

export type FormatTargetPlan =
  | { readonly mode: 'full'; readonly reason: string; readonly files: readonly string[] }
  | { readonly mode: 'incremental'; readonly reason: string; readonly files: readonly string[] }
  | { readonly mode: 'skip'; readonly reason: string; readonly files: readonly string[] };

export interface ResolveFormatTargetsOptions {
  readonly forceFull: boolean;
  readonly env?: NodeJS.ProcessEnv;
  readonly maxIncrementalFiles?: number;
}

export function matchesPrettierTarget(relPath: string): boolean {
  const normalized = relPath.replaceAll('\\', '/');
  return PRETTIER_GLOBS.some((pattern) => posix.matchesGlob(normalized, pattern));
}

export function requiresFullFormatCheck(changedFiles: readonly string[]): boolean {
  return changedFiles.some((file) => {
    const normalized = file.replaceAll('\\', '/');
    return FULL_FORMAT_TRIGGER_FILES.has(normalized) || NESTED_FORMAT_CONFIG_RE.test(normalized);
  });
}

function tryGit(root: string, args: readonly string[]): string | null {
  try {
    return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
  } catch {
    return null;
  }
}

function splitNullDelimited(output: string): string[] {
  return output
    .split('\0')
    .map((entry) => entry.replaceAll('\\', '/').trim())
    .filter(Boolean);
}

function resolveGitMergeBase(root: string, env: NodeJS.ProcessEnv): string | null {
  const isShallow = tryGit(root, ['rev-parse', '--is-shallow-repository'])?.trim();
  if (isShallow === null || isShallow === undefined) return null;
  if (isShallow === 'true') return null;

  if (env.GITHUB_ACTIONS === 'true') {
    const eventName = env.GITHUB_EVENT_NAME ?? '';
    if (eventName === 'pull_request' || eventName === 'pull_request_target') {
      const baseRef = env.GITHUB_BASE_REF?.trim();
      if (!baseRef) return null;
      return tryGit(root, ['merge-base', `origin/${baseRef}`, 'HEAD'])?.trim() || null;
    }
    if (eventName === 'push') {
      const before = env.GITHUB_EVENT_BEFORE?.trim();
      if (!before || before === ZERO_SHA) return null;
      if (tryGit(root, ['cat-file', '-e', `${before}^{commit}`]) === null) return null;
      return tryGit(root, ['merge-base', before, 'HEAD'])?.trim() || null;
    }
    return null;
  }

  // Local development: compare against upstream tracking ref / origin/main / main merge-base.
  const candidates = ['origin/main', 'main', '@{u}'];
  for (const ref of candidates) {
    const base = tryGit(root, ['merge-base', ref, 'HEAD'])?.trim();
    if (base) return base;
  }
  return tryGit(root, ['rev-parse', '--verify', 'HEAD'])?.trim() || null;
}

export function resolveFormatTargets(
  root: string,
  options: ResolveFormatTargetsOptions,
): FormatTargetPlan {
  if (options.forceFull) {
    return { mode: 'full', reason: 'forced', files: [] };
  }

  const env = options.env ?? process.env;
  const maxIncremental = options.maxIncrementalFiles ?? DEFAULT_MAX_INCREMENTAL_FILES;

  const mergeBase = resolveGitMergeBase(root, env);
  if (!mergeBase) {
    const reason = env.GITHUB_ACTIONS === 'true' ? 'ci-full-event' : 'no-git-base';
    return { mode: 'full', reason, files: [] };
  }

  const committedRaw = tryGit(root, [
    'diff',
    '--name-only',
    '-z',
    '--diff-filter=ACMR',
    `${mergeBase}...HEAD`,
    '--',
  ]);
  const stagedRaw = tryGit(root, [
    'diff',
    '--name-only',
    '-z',
    '--diff-filter=ACMR',
    '--cached',
    '--',
  ]);
  const unstagedRaw = tryGit(root, ['diff', '--name-only', '-z', '--diff-filter=ACMR', '--']);
  const untrackedRaw = tryGit(root, ['ls-files', '--others', '--exclude-standard', '-z']);

  if (
    committedRaw === null ||
    stagedRaw === null ||
    unstagedRaw === null ||
    untrackedRaw === null
  ) {
    return { mode: 'full', reason: 'git-diff-failed', files: [] };
  }

  // Check ALL changed paths (including deleted config files) before filtering to existing prettier targets.
  const allChangedRaw = tryGit(root, ['diff', '--name-only', '-z', `${mergeBase}...HEAD`, '--']);
  const allStagedRaw = tryGit(root, ['diff', '--name-only', '-z', '--cached', '--']);
  const allUnstagedRaw = tryGit(root, ['diff', '--name-only', '-z', '--']);
  const allChangedForConfigCheck = new Set<string>([
    ...splitNullDelimited(allChangedRaw ?? ''),
    ...splitNullDelimited(allStagedRaw ?? ''),
    ...splitNullDelimited(allUnstagedRaw ?? ''),
    ...splitNullDelimited(untrackedRaw),
  ]);

  if (requiresFullFormatCheck(Array.from(allChangedForConfigCheck))) {
    return { mode: 'full', reason: 'config-changed', files: [] };
  }

  const candidates = new Set<string>([
    ...splitNullDelimited(committedRaw),
    ...splitNullDelimited(stagedRaw),
    ...splitNullDelimited(unstagedRaw),
    ...splitNullDelimited(untrackedRaw),
  ]);

  const matched = Array.from(candidates)
    .filter((file) => matchesPrettierTarget(file) && existsSync(join(root, file)))
    .sort((a, b) => a.localeCompare(b));

  if (matched.length === 0) {
    return { mode: 'skip', reason: 'no-changed-files', files: [] };
  }

  if (matched.length > maxIncremental) {
    return { mode: 'full', reason: 'large-changeset', files: [] };
  }

  return {
    mode: 'incremental',
    reason: `git-diff(${matched.length})`,
    files: matched,
  };
}
