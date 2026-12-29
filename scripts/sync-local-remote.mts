/**
 * @file 本地与远程分支快速同步脚本（fetch 修剪、清理远端已删除与 ticket/* 分支、推送领先分支并快进落后分支）。
 * @implementation 通过 git for-each-ref 与 git worktree list 识别各本地分支的远端跟踪状态，按 ahead/behind 分类执行安全操作；不做强制推送、不自动合并分叉分支，脏工作树跳过破坏性操作。
 * @updated 2026-12-27T00:54:47+08:00
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface SyncLocalRemoteOptions {
  readonly dryRun: boolean;
  readonly noPush: boolean;
  readonly noDelete: boolean;
  readonly help: boolean;
}

export interface WorktreeEntry {
  readonly path: string;
  readonly branch: string | null;
}

export interface LocalBranchRef {
  readonly name: string;
  readonly upstreamFull: string | null;
  readonly upstreamShort: string | null;
}

export interface BranchSyncInput {
  readonly name: string;
  readonly isTicket: boolean;
  readonly hasUpstream: boolean;
  readonly upstreamGone: boolean;
  readonly remoteName: string | null;
  readonly remoteRef: string | null;
  readonly remoteBranch: string | null;
  readonly ahead: number;
  readonly behind: number;
}

export type BranchSyncAction =
  | { readonly kind: 'delete'; readonly reason: 'ticket' | 'gone' }
  | { readonly kind: 'fast-forward'; readonly remoteName: string; readonly remoteRef: string }
  | {
      readonly kind: 'push';
      readonly remoteName: string;
      readonly remoteBranch: string;
      readonly ahead: number;
    }
  | { readonly kind: 'up-to-date' }
  | {
      readonly kind: 'skip';
      readonly reason: 'diverged' | 'no-remote';
      readonly ahead: number;
      readonly behind: number;
    };

export interface SyncLocalRemoteResult {
  readonly deleted: number;
  readonly pushed: number;
  readonly fastForwarded: number;
  readonly skipped: number;
  readonly failed: number;
}

interface GitResult {
  readonly ok: boolean;
  readonly stdout: string;
  readonly stderr: string;
}

interface ParsedRemoteRef {
  readonly remoteName: string;
  readonly remoteBranch: string;
}

export function parseSyncLocalRemoteArgs(argv: readonly string[]): SyncLocalRemoteOptions {
  let dryRun = false;
  let noPush = false;
  let noDelete = false;
  let help = false;

  for (const arg of argv) {
    switch (arg) {
      case '-h':
      case '--help':
        help = true;
        break;
      case '--dry-run':
        dryRun = true;
        break;
      case '--no-push':
        noPush = true;
        break;
      case '--no-delete':
        noDelete = true;
        break;
      default:
        throw new Error(`未知选项：${arg}`);
    }
  }

  return { dryRun, noPush, noDelete, help };
}

export function parseWorktreePorcelain(output: string): WorktreeEntry[] {
  const entries: WorktreeEntry[] = [];
  let path: string | null = null;
  let branch: string | null = null;

  const flush = (): void => {
    if (path !== null) {
      entries.push({ path, branch });
    }
    path = null;
    branch = null;
  };

  for (const line of output.split(/\r?\n/u)) {
    if (line === '') {
      flush();
      continue;
    }
    if (line.startsWith('worktree ')) {
      flush();
      path = line.slice('worktree '.length);
      continue;
    }
    if (line.startsWith('branch ')) {
      branch = line.slice('branch '.length).replace(/^refs\/heads\//u, '');
    }
  }
  flush();
  return entries;
}

export function splitRemoteRef(fullRef: string): ParsedRemoteRef | null {
  const prefix = 'refs/remotes/';
  if (!fullRef.startsWith(prefix)) return null;
  const rest = fullRef.slice(prefix.length);
  const slash = rest.indexOf('/');
  if (slash <= 0 || slash === rest.length - 1) return null;
  return {
    remoteName: rest.slice(0, slash),
    remoteBranch: rest.slice(slash + 1),
  };
}

export function classifyBranchSync(input: BranchSyncInput): BranchSyncAction {
  if (input.isTicket) {
    return { kind: 'delete', reason: 'ticket' };
  }
  if (input.hasUpstream && input.upstreamGone) {
    return { kind: 'delete', reason: 'gone' };
  }
  if (!input.remoteName || !input.remoteRef || !input.remoteBranch) {
    return { kind: 'skip', reason: 'no-remote', ahead: input.ahead, behind: input.behind };
  }
  if (input.ahead === 0 && input.behind === 0) {
    return { kind: 'up-to-date' };
  }
  if (input.ahead > 0 && input.behind === 0) {
    return {
      kind: 'push',
      remoteName: input.remoteName,
      remoteBranch: input.remoteBranch,
      ahead: input.ahead,
    };
  }
  if (input.ahead === 0 && input.behind > 0) {
    return { kind: 'fast-forward', remoteName: input.remoteName, remoteRef: input.remoteRef };
  }
  return { kind: 'skip', reason: 'diverged', ahead: input.ahead, behind: input.behind };
}

function git(cwd: string, args: readonly string[], allowFailure = false): GitResult {
  try {
    const stdout = execFileSync('git', [...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, stdout: stdout.trim(), stderr: '' };
  } catch (error) {
    const err = error as {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      message?: string;
    };
    const stdout =
      typeof err.stdout === 'string'
        ? err.stdout.trim()
        : Buffer.isBuffer(err.stdout)
          ? err.stdout.toString('utf8').trim()
          : '';
    const stderr =
      typeof err.stderr === 'string'
        ? err.stderr.trim()
        : Buffer.isBuffer(err.stderr)
          ? err.stderr.toString('utf8').trim()
          : (err.message ?? String(error));
    if (allowFailure) return { ok: false, stdout, stderr };
    throw new Error(`git ${args.join(' ')} 失败：${stderr}`);
  }
}

function refExists(repoRoot: string, fullRef: string): boolean {
  return git(repoRoot, ['rev-parse', '--verify', '--quiet', fullRef], true).ok;
}

function listLocalBranches(repoRoot: string): readonly LocalBranchRef[] {
  const out = git(repoRoot, [
    'for-each-ref',
    '--format=%(refname:short)%09%(upstream)%09%(upstream:short)',
    'refs/heads',
  ]).stdout;
  const branches: LocalBranchRef[] = [];
  for (const line of out.split(/\r?\n/u)) {
    if (!line) continue;
    const [name = '', upstreamFull = '', upstreamShort = ''] = line.split('\t');
    if (!name) continue;
    branches.push({
      name,
      upstreamFull: upstreamFull || null,
      upstreamShort: upstreamShort || null,
    });
  }
  return branches;
}

function isWorktreeDirty(worktreePath: string): boolean {
  const status = git(worktreePath, ['status', '--porcelain'], true);
  return !status.ok || status.stdout.length > 0;
}

function countAheadBehind(
  repoRoot: string,
  localRef: string,
  remoteFullRef: string,
): { readonly ahead: number; readonly behind: number } {
  const counts = git(
    repoRoot,
    ['rev-list', '--left-right', '--count', `${localRef}...${remoteFullRef}`],
    true,
  );
  if (!counts.ok) return { ahead: 0, behind: 0 };
  const [aheadRaw = '0', behindRaw = '0'] = counts.stdout.split(/\s+/u);
  return {
    ahead: Number(aheadRaw) || 0,
    behind: Number(behindRaw) || 0,
  };
}

export function runSyncLocalRemote(
  repoRoot: string,
  options: SyncLocalRemoteOptions,
): SyncLocalRemoteResult {
  const prefix = options.dryRun ? '[sync-local][dry-run]' : '[sync-local]';
  const log = (message: string): void => console.log(`${prefix} ${message}`);

  git(repoRoot, ['fetch', '--all', '--prune']);

  const currentBranch = git(repoRoot, ['branch', '--show-current'], true).stdout || null;
  const worktrees = parseWorktreePorcelain(
    git(repoRoot, ['worktree', 'list', '--porcelain']).stdout,
  );
  const worktreeByBranch = new Map<string, WorktreeEntry>();
  for (const worktree of worktrees) {
    if (worktree.branch) worktreeByBranch.set(worktree.branch, worktree);
  }

  const result = { deleted: 0, pushed: 0, fastForwarded: 0, skipped: 0, failed: 0 };

  for (const branch of listLocalBranches(repoRoot)) {
    const worktree = worktreeByBranch.get(branch.name) ?? null;
    const isCurrent = branch.name === currentBranch;
    const isTicket = branch.name.startsWith('ticket/');

    let hasUpstream = false;
    let upstreamGone = false;
    let remoteName: string | null = null;
    let remoteBranch: string | null = null;
    let remoteRef: string | null = null;
    let remoteFullRef: string | null = null;

    if (branch.upstreamFull) {
      const parsed = splitRemoteRef(branch.upstreamFull);
      if (parsed) {
        hasUpstream = true;
        remoteName = parsed.remoteName;
        remoteBranch = parsed.remoteBranch;
        if (refExists(repoRoot, branch.upstreamFull)) {
          remoteFullRef = branch.upstreamFull;
          remoteRef = branch.upstreamShort ?? `${parsed.remoteName}/${parsed.remoteBranch}`;
        } else {
          upstreamGone = true;
        }
      }
    } else {
      const fallbackFull = `refs/remotes/origin/${branch.name}`;
      if (refExists(repoRoot, fallbackFull)) {
        remoteName = 'origin';
        remoteBranch = branch.name;
        remoteRef = `origin/${branch.name}`;
        remoteFullRef = fallbackFull;
      }
    }

    const { ahead, behind } = remoteFullRef
      ? countAheadBehind(repoRoot, branch.name, remoteFullRef)
      : { ahead: 0, behind: 0 };

    const action = classifyBranchSync({
      name: branch.name,
      isTicket,
      hasUpstream,
      upstreamGone,
      remoteName,
      remoteRef,
      remoteBranch,
      ahead,
      behind,
    });

    if (action.kind === 'delete') {
      if (options.noDelete) {
        log(`跳过删除 ${branch.name}：已指定 --no-delete`);
        result.skipped += 1;
        continue;
      }
      if (isCurrent) {
        log(`跳过删除 ${branch.name}：当前分支正在使用`);
        result.skipped += 1;
        continue;
      }
      if (worktree && isWorktreeDirty(worktree.path)) {
        log(`跳过删除 ${branch.name}：worktree 存在未提交改动（${worktree.path}）`);
        result.skipped += 1;
        continue;
      }
      const reasonLabel = action.reason === 'ticket' ? 'ticket 分支' : '远端已删除';
      if (options.dryRun) {
        log(
          worktree
            ? `将移除 worktree ${worktree.path} 并删除分支 ${branch.name}（${reasonLabel}）`
            : `将删除分支 ${branch.name}（${reasonLabel}）`,
        );
        result.deleted += 1;
        continue;
      }
      if (worktree) {
        const removed = git(repoRoot, ['worktree', 'remove', worktree.path], true);
        if (!removed.ok) {
          log(`删除 ${branch.name} 失败：无法移除 worktree（${removed.stderr}）`);
          result.failed += 1;
          continue;
        }
      }
      const deleted = git(repoRoot, ['branch', '-D', branch.name], true);
      if (!deleted.ok) {
        log(`删除 ${branch.name} 失败：${deleted.stderr}`);
        result.failed += 1;
        continue;
      }
      log(`已删除分支 ${branch.name}（${reasonLabel}）`);
      result.deleted += 1;
      continue;
    }

    if (action.kind === 'fast-forward') {
      if (worktree && isWorktreeDirty(worktree.path)) {
        log(`跳过快进 ${branch.name}：worktree 存在未提交改动（${worktree.path}）`);
        result.skipped += 1;
        continue;
      }
      if (options.dryRun) {
        log(`将快进 ${branch.name} <- ${action.remoteRef}（+${behind}）`);
        result.fastForwarded += 1;
        continue;
      }
      const targetDir = worktree?.path ?? repoRoot;
      const updated =
        isCurrent || worktree
          ? git(targetDir, ['merge', '--ff-only', action.remoteRef], true)
          : git(repoRoot, ['branch', '-f', branch.name, action.remoteRef], true);
      if (!updated.ok) {
        log(`快进 ${branch.name} 失败：${updated.stderr}`);
        result.failed += 1;
        continue;
      }
      log(`已快进 ${branch.name} <- ${action.remoteRef}（+${behind}）`);
      result.fastForwarded += 1;
      continue;
    }

    if (action.kind === 'push') {
      if (options.noPush) {
        log(`跳过推送 ${branch.name}：已指定 --no-push`);
        result.skipped += 1;
        continue;
      }
      if (options.dryRun) {
        log(
          `将推送 ${branch.name} -> ${action.remoteName}/${action.remoteBranch}（+${action.ahead}）`,
        );
        result.pushed += 1;
        continue;
      }
      const pushed = git(
        repoRoot,
        ['push', action.remoteName, `refs/heads/${branch.name}:refs/heads/${action.remoteBranch}`],
        true,
      );
      if (!pushed.ok) {
        log(`推送 ${branch.name} 失败：${pushed.stderr}`);
        result.failed += 1;
        continue;
      }
      if (!branch.upstreamFull) {
        git(
          repoRoot,
          ['branch', `--set-upstream-to=${action.remoteName}/${action.remoteBranch}`, branch.name],
          true,
        );
      }
      log(
        `已推送 ${branch.name} -> ${action.remoteName}/${action.remoteBranch}（+${action.ahead}）`,
      );
      result.pushed += 1;
      continue;
    }

    if (action.kind === 'up-to-date') {
      log(`${branch.name} 已与 ${remoteRef ?? '远程'} 同步`);
      continue;
    }

    if (action.reason === 'diverged') {
      log(
        `跳过 ${branch.name}：本地与远程已分叉（ahead ${action.ahead}, behind ${action.behind}），请手动合并或变基`,
      );
    } else {
      log(`跳过 ${branch.name}：没有对应的远程分支（未推送过）`);
    }
    result.skipped += 1;
  }

  log(
    `完成：删除 ${result.deleted}，推送 ${result.pushed}，快进 ${result.fastForwarded}，跳过 ${result.skipped}，失败 ${result.failed}`,
  );
  return result;
}

function printUsage(): void {
  console.log(`用法：npm run sync:local-remote -- [选项]

同步所有本地分支与远程分支：
  1. 执行 git fetch --all --prune
  2. 删除远端已移除（gone）的本地分支与 ticket/* 分支（附着的干净 worktree 会一并移除）
  3. 本地领先的分支推送到远程
  4. 本地落后的分支快进到远程最新提交
  5. 分叉分支与无远程对应的本地分支仅提示，不自动合并或删除

选项：
  --dry-run     仅预览将执行的操作，不修改本地或远程
  --no-push     不推送领先分支
  --no-delete   不删除任何本地分支
  -h, --help    显示帮助
`);
}

const isEntrypoint =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  try {
    const options = parseSyncLocalRemoteArgs(process.argv.slice(2));
    if (options.help) {
      printUsage();
    } else {
      const repoRoot = git(process.cwd(), ['rev-parse', '--show-toplevel']).stdout;
      const result = runSyncLocalRemote(repoRoot, options);
      if (result.failed > 0) process.exitCode = 1;
    }
  } catch (error) {
    console.error('[sync-local] 错误：', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
