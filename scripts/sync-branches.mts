/**
 * @file 多并发分支自动同步合并工具（支持 --batch 命名约定、--profile 配置清单、临时 worktree 隔离与插件产物自动重建）。
 * @implementation 在独立临时 git worktree 中执行 fetch → merge → 插件构建校验 → push，零干扰主工作区；仅自动重建 examples/plugins 编译产物冲突，遇到真实源码冲突立即中止并报告。
 * @updated 2026-12-22T19:33:00-08:00
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface SyncProfile {
  readonly name: string;
  readonly target: string;
  readonly base: string;
  readonly sources: readonly string[];
}

export interface SyncCliOptions {
  readonly batch?: string;
  readonly profile?: string;
  readonly configPath: string;
  readonly target?: string;
  readonly base?: string;
  readonly sources?: readonly string[];
  readonly push: boolean;
  readonly rebuild: boolean;
  readonly watchSeconds: number;
  readonly skipChecks: boolean;
  readonly dryRun: boolean;
  readonly help: boolean;
}

const DEFAULT_CONFIG_PATH = '.local/sync-profiles.json';
const PROTECTED_TARGETS = new Set(['main', 'master', 'head']);

export function isGeneratedPluginArtifactPath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/gu, '/');
  return (
    /^examples\/plugins\/[^/]+\/dist\/.+/u.test(normalized) ||
    /^examples\/plugins\/[^/]+\/worker\/index\.mjs$/u.test(normalized)
  );
}

export function areAllConflictsGeneratedPluginArtifacts(
  conflictedFiles: readonly string[],
): boolean {
  return (
    conflictedFiles.length > 0 &&
    conflictedFiles.every((file) => isGeneratedPluginArtifactPath(file))
  );
}

export function validateTargetBranch(target: string, rebuild: boolean): void {
  const trimmed = target.trim();
  if (!trimmed) {
    throw new Error('Target branch cannot be empty.');
  }
  if (PROTECTED_TARGETS.has(trimmed.toLowerCase()) || trimmed.startsWith('origin/')) {
    throw new Error(`Refusing to auto-merge into protected or remote-prefixed branch: ${trimmed}`);
  }
  if (rebuild && !trimmed.startsWith('test/')) {
    throw new Error(
      `--rebuild is restricted to test/* integration branches for safety (got: ${trimmed}).`,
    );
  }
}

export function parseSyncCliArgs(argv: readonly string[]): SyncCliOptions {
  let batch: string | undefined;
  let profile: string | undefined;
  let configPath = DEFAULT_CONFIG_PATH;
  let target: string | undefined;
  let base: string | undefined;
  let sources: string[] | undefined;
  let push = false;
  let rebuild = false;
  let watchSeconds = 0;
  let skipChecks = false;
  let dryRun = false;
  let help = false;

  const requireValue = (flag: string, idx: number): string => {
    const val = argv[idx + 1];
    if (!val || val.startsWith('--')) {
      throw new Error(`Missing value for ${flag}`);
    }
    return val;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;
    switch (arg) {
      case '-h':
      case '--help':
        help = true;
        break;
      case '--batch':
        batch = requireValue(arg, i);
        i += 1;
        break;
      case '--profile':
        profile = requireValue(arg, i);
        i += 1;
        break;
      case '--config':
        configPath = requireValue(arg, i);
        i += 1;
        break;
      case '--target':
        target = requireValue(arg, i);
        i += 1;
        break;
      case '--base':
        base = requireValue(arg, i);
        i += 1;
        break;
      case '--sources':
        sources = requireValue(arg, i)
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
        i += 1;
        break;
      case '--push':
        push = true;
        break;
      case '--rebuild':
        rebuild = true;
        break;
      case '--watch': {
        const raw = Number(requireValue(arg, i));
        if (!Number.isFinite(raw) || raw < 5) {
          throw new Error('--watch requires a number >= 5 (seconds).');
        }
        watchSeconds = Math.trunc(raw);
        i += 1;
        break;
      }
      case '--skip-checks':
        skipChecks = true;
        break;
      case '--dry-run':
        dryRun = true;
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }

  return {
    ...(batch ? { batch } : {}),
    ...(profile ? { profile } : {}),
    configPath,
    ...(target ? { target } : {}),
    ...(base ? { base } : {}),
    ...(sources ? { sources } : {}),
    push,
    rebuild,
    watchSeconds,
    skipChecks,
    dryRun,
    help,
  };
}

export function loadProfilesFromJson(rawJson: string): Readonly<Record<string, SyncProfile>> {
  const parsed: unknown = JSON.parse(rawJson);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Sync profiles JSON must be an object keyed by profile name.');
  }
  const result: Record<string, SyncProfile> = {};
  for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`Invalid profile "${name}": expected object.`);
    }
    const record = value as Record<string, unknown>;
    const target = typeof record.target === 'string' ? record.target.trim() : '';
    const base = typeof record.base === 'string' ? record.base.trim() : 'origin/main';
    const sources = Array.isArray(record.sources)
      ? record.sources
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
      : [];
    if (!target || sources.length === 0) {
      throw new Error(`Profile "${name}" must define non-empty "target" and "sources".`);
    }
    result[name] = { name, target, base, sources };
  }
  return result;
}

export function resolveSyncProfiles(
  options: SyncCliOptions,
  repoRoot: string,
): readonly SyncProfile[] {
  if (options.target || options.sources) {
    if (!options.target || !options.sources || options.sources.length === 0) {
      throw new Error('Explicit mode requires both --target and non-empty --sources.');
    }
    validateTargetBranch(options.target, options.rebuild);
    return [
      {
        name: options.target,
        target: options.target,
        base: options.base ?? 'origin/main',
        sources: options.sources,
      },
    ];
  }

  if (options.batch) {
    const batch = options.batch.trim();
    const target = `test/${batch}`;
    validateTargetBranch(target, options.rebuild);
    return [
      {
        name: batch,
        target,
        base: options.base ?? 'origin/main',
        sources: [`origin/feat/${batch}/*`, `origin/fix/${batch}/*`, `origin/chore/${batch}/*`],
      },
    ];
  }

  const profileName = options.profile ?? 'all';
  const absConfig = resolve(repoRoot, options.configPath);
  if (!existsSync(absConfig)) {
    throw new Error(
      `Profile config not found at ${options.configPath}. Copy scripts/sync-profiles.example.json to ${DEFAULT_CONFIG_PATH}, or pass --batch / --target + --sources.`,
    );
  }
  const allProfiles = loadProfilesFromJson(readFileSync(absConfig, 'utf8'));
  const selected =
    profileName === 'all'
      ? Object.values(allProfiles)
      : allProfiles[profileName]
        ? [allProfiles[profileName]]
        : [];
  if (selected.length === 0) {
    throw new Error(
      `Profile "${profileName}" not found in ${options.configPath}. Available: ${Object.keys(allProfiles).join(', ') || '(none)'}`,
    );
  }
  for (const item of selected) {
    validateTargetBranch(item.target, options.rebuild);
  }
  return selected;
}

function runGit(cwd: string, args: readonly string[], allowFailure = false): string {
  try {
    return execFileSync('git', [...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (error) {
    if (allowFailure) return '';
    const err = error as { stderr?: string | Buffer; message?: string };
    const detail =
      typeof err.stderr === 'string'
        ? err.stderr.trim()
        : Buffer.isBuffer(err.stderr)
          ? err.stderr.toString('utf8').trim()
          : (err.message ?? String(error));
    throw new Error(`git ${args.join(' ')} failed: ${detail}`);
  }
}

function runNpm(cwd: string, args: readonly string[]): void {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npmCmd, [...args], {
    cwd,
    stdio: 'inherit',
  });
}

function refExists(cwd: string, ref: string): boolean {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', ref], {
      cwd,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function expandSourceRefs(cwd: string, patterns: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const resolved: string[] = [];
  for (const pattern of patterns) {
    const refPattern = pattern.startsWith('refs/') ? pattern : `refs/remotes/${pattern}`;
    const out = runGit(cwd, ['for-each-ref', '--format=%(refname:short)', refPattern], true);
    for (const line of out.split(/\r?\n/u)) {
      const ref = line.trim();
      if (ref && !seen.has(ref)) {
        seen.add(ref);
        resolved.push(ref);
      }
    }
  }
  return resolved;
}

export function syncProfileInTempWorktree(
  repoRoot: string,
  profile: SyncProfile,
  options: Pick<SyncCliOptions, 'push' | 'rebuild' | 'skipChecks' | 'dryRun'>,
): { readonly mergedCount: number; readonly mergedBranches: readonly string[] } {
  runGit(repoRoot, ['fetch', 'origin', '--prune']);

  const remoteTargetRef = `origin/${profile.target}`;
  const hasRemoteTarget = refExists(repoRoot, remoteTargetRef);
  const startRef = options.rebuild || !hasRemoteTarget ? profile.base : remoteTargetRef;
  if (!refExists(repoRoot, startRef)) {
    throw new Error(`Start ref "${startRef}" does not exist on remote.`);
  }

  const candidateRefs = expandSourceRefs(repoRoot, profile.sources).filter(
    (ref) => ref !== remoteTargetRef,
  );

  if (options.dryRun) {
    const pending = candidateRefs.filter(
      (ref) => Number(runGit(repoRoot, ['rev-list', '--count', `${startRef}..${ref}`]) || '0') > 0,
    );
    console.log(
      `[sync][dry-run] profile=${profile.name} target=${profile.target} start=${startRef} pending=[${pending.join(', ')}]`,
    );
    return { mergedCount: pending.length, mergedBranches: pending };
  }

  const sanitized = profile.target.replace(/[^a-zA-Z0-9_-]+/gu, '-');
  const tempWorktree = mkdtempSync(join(tmpdir(), `atelier-sync-${sanitized}-`));
  const mergedBranches: string[] = [];
  let pluginTouched = false;

  try {
    runGit(repoRoot, ['worktree', 'add', '--detach', tempWorktree, startRef]);

    const repoNodeModules = join(repoRoot, 'node_modules');
    const wtNodeModules = join(tempWorktree, 'node_modules');
    if (existsSync(repoNodeModules) && !existsSync(wtNodeModules)) {
      symlinkSync(
        repoNodeModules,
        wtNodeModules,
        process.platform === 'win32' ? 'junction' : 'dir',
      );
    }

    for (const ref of candidateRefs) {
      const ahead = Number(runGit(tempWorktree, ['rev-list', '--count', `HEAD..${ref}`]) || '0');
      if (ahead === 0) continue;

      console.log(`[sync] ${profile.target}: merging ${ref} (+${ahead} commits)`);
      const touched = runGit(tempWorktree, ['diff', '--name-only', `HEAD...${ref}`], true);
      if (/^examples\/plugins\//mu.test(touched)) {
        pluginTouched = true;
      }

      try {
        runGit(tempWorktree, ['merge', '--no-ff', '--no-edit', ref]);
        mergedBranches.push(ref);
      } catch {
        const conflicted = runGit(tempWorktree, ['diff', '--name-only', '--diff-filter=U'], true)
          .split(/\r?\n/u)
          .map((line) => line.trim())
          .filter(Boolean);

        if (areAllConflictsGeneratedPluginArtifacts(conflicted)) {
          console.log(
            `[sync] ${profile.target}: only generated plugin artifacts conflicted, rebuilding plugins...`,
          );
          runGit(tempWorktree, ['checkout', '--ours', '--', ...conflicted]);
          runNpm(tempWorktree, ['run', 'build:plugins']);
          runGit(tempWorktree, ['add', 'examples/plugins/']);
          runGit(tempWorktree, ['commit', '--no-edit']);
          mergedBranches.push(ref);
          pluginTouched = true;
        } else {
          runGit(tempWorktree, ['merge', '--abort'], true);
          throw new Error(
            `Source conflict while merging ${ref} into ${profile.target}:\n  - ${conflicted.join('\n  - ')}`,
          );
        }
      }
    }

    const headChanged =
      options.rebuild ||
      !hasRemoteTarget ||
      mergedBranches.length > 0 ||
      runGit(tempWorktree, ['rev-parse', 'HEAD']) !== runGit(repoRoot, ['rev-parse', startRef]);

    if (!headChanged) {
      console.log(`[sync] ${profile.target}: already up to date.`);
      return { mergedCount: 0, mergedBranches: [] };
    }

    if (pluginTouched) {
      runNpm(tempWorktree, ['run', 'build:plugins']);
      runNpm(tempWorktree, ['run', 'check:plugins']);
      const pluginDirty = runGit(tempWorktree, ['status', '--porcelain', 'examples/plugins/']);
      if (pluginDirty) {
        runGit(tempWorktree, ['add', 'examples/plugins/']);
        runGit(tempWorktree, ['commit', '-m', 'chore(plugins): rebuild plugin bundles after sync']);
      }
    }

    if (!options.skipChecks) {
      runNpm(tempWorktree, ['run', 'format:check']);
      runNpm(tempWorktree, ['run', 'check:architecture']);
    }

    const finalSha = runGit(tempWorktree, ['rev-parse', 'HEAD']);
    if (options.push) {
      const pushArgs = options.rebuild
        ? ['push', '--force-with-lease', 'origin', `${finalSha}:refs/heads/${profile.target}`]
        : ['push', 'origin', `${finalSha}:refs/heads/${profile.target}`];
      runGit(tempWorktree, pushArgs);
      console.log(`[sync] pushed ${profile.target} @ ${finalSha.slice(0, 8)} to origin.`);
    } else {
      const currentBranch = runGit(repoRoot, ['branch', '--show-current'], true);
      if (currentBranch !== profile.target) {
        runGit(repoRoot, ['branch', '-f', profile.target, finalSha]);
        console.log(`[sync] updated local branch ${profile.target} -> ${finalSha.slice(0, 8)}`);
      } else {
        console.log(
          `[sync] merged at ${finalSha.slice(0, 8)}. Re-run with --push or run: git merge --ff-only ${finalSha}`,
        );
      }
    }

    return { mergedCount: mergedBranches.length, mergedBranches };
  } finally {
    runGit(repoRoot, ['worktree', 'remove', '--force', tempWorktree], true);
    rmSync(tempWorktree, { recursive: true, force: true });
  }
}

function printUsage(): void {
  console.log(`Usage: npm run sync:branches -- [options]

Modes:
  --batch <name>          Sync origin/feat/<name>/*, fix/<name>/*, chore/<name>/* -> test/<name>
  --profile <name|all>    Sync profile(s) from .local/sync-profiles.json (default: all)
  --target <branch>       Explicit target branch (requires --sources)
  --sources <csv>         Comma-separated remote branch names or globs (e.g. origin/feat/ide-*)
  --base <ref>            Base ref when creating a new target or using --rebuild (default: origin/main)

Options:
  --config <path>         Custom profiles JSON path (default: .local/sync-profiles.json)
  --push                  Push updated target branch to origin
  --rebuild               Rebuild test/* target cleanly from --base (uses --force-with-lease)
  --watch <seconds>       Poll and sync every N seconds (>= 5)
  --skip-checks           Skip format:check and check:architecture after merge
  --dry-run               Preview matched branches without modifying anything
`);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function main(): Promise<void> {
  const options = parseSyncCliArgs(process.argv.slice(2));
  if (options.help) {
    printUsage();
    return;
  }

  const repoRoot = runGit(process.cwd(), ['rev-parse', '--show-toplevel']);
  const runOnce = () => {
    const profiles = resolveSyncProfiles(options, repoRoot);
    for (const profile of profiles) {
      syncProfileInTempWorktree(repoRoot, profile, options);
    }
  };

  if (options.watchSeconds > 0) {
    console.log(`[sync] watching every ${options.watchSeconds}s...`);
    while (true) {
      try {
        runOnce();
      } catch (error) {
        console.error('[sync] cycle failed:', error instanceof Error ? error.message : error);
      }
      await sleep(options.watchSeconds * 1000);
    }
  } else {
    runOnce();
  }
}

const isEntrypoint =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((error) => {
    console.error('[sync] error:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
