/**
 * @file 提供主进程 Git 分支生命周期与远端同步服务。
 * @implementation 涵盖 fetch/pull/push 及本地与远端分支的创建、切换、重命名与安全删除。
 * @updated 2026-12-11T08:43:00-08:00
 */
import type {
  GitDeleteRemoteBranchRequest,
  GitFetchOptions,
  GitOpResult,
  GitPullOptions,
  GitPushOptions,
} from '#shared/desktop/git.js';
import { configuredRemotes, execGit, usesStandardTracking } from './exec.mjs';

export async function gitFetch(cwd: string, options?: GitFetchOptions): Promise<GitOpResult> {
  const args = ['fetch'];
  if (options?.prune) args.push('--prune');
  if (options?.prune === undefined) {
    const remotes = await configuredRemotes(cwd);
    if (remotes.length > 0 && (!options?.remote || remotes.includes(options.remote))) {
      const mappings = await Promise.all(
        remotes.map((remote) => usesStandardTracking(cwd, remote)),
      );
      if (mappings.every(Boolean)) args.push('--prune', '--no-prune-tags');
    }
  }
  if (options?.remote) args.push('--', options.remote);
  else args.push('--all');
  const res = await execGit(cwd, args);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitPull(cwd: string, options?: GitPullOptions): Promise<GitOpResult> {
  const args = ['pull'];
  if (options?.rebase) args.push('--rebase');
  if (options?.autoStash) args.push('--autostash');
  const res = await execGit(cwd, args);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitPush(cwd: string, options?: GitPushOptions): Promise<GitOpResult> {
  const args = ['push'];
  if (options?.setUpstream) {
    args.push('-u', options.remote || 'origin', options.branch || 'HEAD');
  } else if (options?.remote) {
    args.push(options.remote);
    if (options?.branch) args.push(options.branch);
  }
  if (options?.forceWithLease) args.push('--force-with-lease');
  const res = await execGit(cwd, args);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitCreateBranch(
  cwd: string,
  name: string,
  startPoint?: string,
): Promise<GitOpResult> {
  const args = ['branch', name];
  if (startPoint) args.push(startPoint);
  const res = await execGit(cwd, args);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

async function resolveCheckoutArgs(
  cwd: string,
  name: string,
  startPoint?: string,
): Promise<string[]> {
  if (!startPoint) return ['checkout', name];
  const existsRes = await execGit(cwd, ['show-ref', '--verify', '--quiet', `refs/heads/${name}`]);
  if (existsRes.success) return ['checkout', name];
  return ['checkout', '-b', name, '--track', startPoint];
}

export async function gitCheckoutBranch(
  cwd: string,
  name: string,
  autoStash?: boolean,
  startPoint?: string,
): Promise<GitOpResult> {
  const checkoutArgs = await resolveCheckoutArgs(cwd, name, startPoint);
  if (autoStash) {
    const statusRes = await execGit(cwd, ['status', '--porcelain']);
    if (statusRes.success && statusRes.stdout.trim().length > 0) {
      const stashRes = await execGit(cwd, [
        'stash',
        'push',
        '-u',
        '-m',
        `Auto-stash before checkout to ${name}`,
      ]);
      if (!stashRes.success) {
        return { success: false, stdout: stashRes.stdout, stderr: stashRes.stderr };
      }
      const checkoutRes = await execGit(cwd, checkoutArgs);
      if (!checkoutRes.success) {
        await execGit(cwd, ['stash', 'pop']);
        return { success: false, stdout: checkoutRes.stdout, stderr: checkoutRes.stderr };
      }
      const popRes = await execGit(cwd, ['stash', 'pop']);
      return {
        success: popRes.success,
        stdout: [checkoutRes.stdout, popRes.stdout].filter(Boolean).join('\n'),
        stderr: popRes.stderr,
      };
    }
  }
  const res = await execGit(cwd, checkoutArgs);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitRenameBranch(
  cwd: string,
  oldName: string,
  newName: string,
): Promise<GitOpResult> {
  const res = await execGit(cwd, ['branch', '-m', oldName, newName]);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitDeleteBranch(
  cwd: string,
  name: string,
  force?: boolean,
): Promise<GitOpResult> {
  const res = await execGit(cwd, ['branch', force ? '-D' : '-d', '--', name]);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}

export async function gitDeleteRemoteBranch({
  cwd,
  trackingName,
  expectedOid,
}: GitDeleteRemoteBranchRequest): Promise<GitOpResult> {
  const trackingRef = `refs/remotes/${trackingName}`;
  const remotes = (await configuredRemotes(cwd)).filter((remote) =>
    trackingName.startsWith(remote + '/'),
  );
  const remote = remotes.length === 1 ? remotes[0] : undefined;
  const failure = (stderr: string) => ({ success: false, stdout: '', stderr });
  if (!remote || !(await usesStandardTracking(cwd, remote)))
    return failure('Unsupported remote-tracking mapping.');
  const destination = `refs/heads/${trackingName.slice(remote.length + 1)}`;
  const [valid, alias, current, pushUrls] = await Promise.all([
    execGit(cwd, ['check-ref-format', destination]),
    execGit(cwd, ['symbolic-ref', '--quiet', trackingRef]),
    execGit(cwd, ['show-ref', '--hash', '--verify', '--', trackingRef]),
    execGit(cwd, ['remote', 'get-url', '--push', '--all', remote]),
  ]);
  if (
    !valid.success ||
    alias.code !== 1 ||
    !current.success ||
    current.stdout.trim() !== expectedOid
  )
    return failure('The selected tracking branch changed. Fetch and try again.');
  if (!pushUrls.success || pushUrls.stdout.trim().split(/\r?\n/u).length !== 1)
    return failure('Remote deletion requires exactly one push destination.');
  const res = await execGit(cwd, [
    'push',
    '--no-mirror',
    '--no-follow-tags',
    `--force-with-lease=${destination}:${expectedOid}`,
    '--',
    remote,
    `:${destination}`,
  ]);
  return { success: res.success, stdout: res.stdout, stderr: res.stderr };
}
