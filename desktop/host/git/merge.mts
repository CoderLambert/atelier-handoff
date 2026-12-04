/**
 * @file 提供主进程 Git 分支合并及冲突继续/中止服务。
 * @implementation 支持标准合并与不切分支的 worktree-safe 目标合并，并处理 MERGING/REBASING 恢复流程。
 * @updated 2026-12-03T23:39:00-06:00
 */
import type {
  GitMergeRequest,
  GitMergeResult,
  GitOpResult,
  GitRepoStatus,
} from '../../../shared/desktop/git.js';
import { execGit, findBranchWorktree, formatMergeTreeConflicts } from './exec.mjs';
import { getGitRepoStatus } from './status.mjs';
import { GIT_OID_RE } from './types.mjs';

async function gitMergeCurrentIntoTarget(
  cwd: string,
  sourceName: string,
  targetBranch: string,
): Promise<GitMergeResult> {
  if (sourceName === targetBranch) {
    return { status: 'failed', stdout: '', stderr: 'Source and target branches must differ.' };
  }

  const sourceRef = `refs/heads/${sourceName}`;
  const targetRef = `refs/heads/${targetBranch}`;

  const headRes = await execGit(cwd, ['symbolic-ref', '--quiet', 'HEAD']);
  if (!headRes.success && headRes.code !== 1) {
    return { status: 'failed', stdout: headRes.stdout, stderr: headRes.stderr };
  }
  const actualHead = headRes.success ? headRes.stdout.trim() : null;
  if (actualHead !== sourceRef) {
    return { status: 'targetChanged', stdout: '', stderr: '' };
  }

  const [sourceShow, targetShow] = await Promise.all([
    execGit(cwd, ['show-ref', '--verify', '--hash', '--', sourceRef]),
    execGit(cwd, ['show-ref', '--verify', '--hash', '--', targetRef]),
  ]);
  if (!sourceShow.success) {
    return { status: 'failed', stdout: sourceShow.stdout, stderr: sourceShow.stderr };
  }
  if (!targetShow.success) {
    return { status: 'failed', stdout: targetShow.stdout, stderr: targetShow.stderr };
  }

  const sourceOid = sourceShow.stdout.trim();
  const targetOid = targetShow.stdout.trim();
  if (!GIT_OID_RE.test(sourceOid) || !GIT_OID_RE.test(targetOid)) {
    return { status: 'failed', stdout: '', stderr: 'Unable to resolve branch commit OID.' };
  }

  const alreadyMerged = await execGit(cwd, ['merge-base', '--is-ancestor', sourceOid, targetOid]);
  if (alreadyMerged.success) {
    return { status: 'upToDate', stdout: 'Already up to date.\n', stderr: '' };
  }
  if (alreadyMerged.code !== 1) {
    return { status: 'failed', stdout: alreadyMerged.stdout, stderr: alreadyMerged.stderr };
  }

  let targetWorktree: { path: string; missing: boolean } | null;
  try {
    targetWorktree = await findBranchWorktree(cwd, targetRef);
  } catch (err) {
    return {
      status: 'failed',
      stdout: '',
      stderr: err instanceof Error ? err.message : String(err),
    };
  }

  const canFastForwardRes = await execGit(cwd, [
    'merge-base',
    '--is-ancestor',
    targetOid,
    sourceOid,
  ]);
  if (!canFastForwardRes.success && canFastForwardRes.code !== 1) {
    return {
      status: 'failed',
      stdout: canFastForwardRes.stdout,
      stderr: canFastForwardRes.stderr,
    };
  }
  const canFastForward = canFastForwardRes.success;

  if (targetWorktree) {
    if (targetWorktree.missing) {
      return {
        status: 'failed',
        stdout: '',
        stderr: `Target branch worktree is missing: ${targetWorktree.path}`,
      };
    }
    let targetStatus: GitRepoStatus;
    try {
      targetStatus = await getGitRepoStatus(targetWorktree.path);
    } catch (err) {
      return {
        status: 'failed',
        stdout: '',
        stderr: err instanceof Error ? err.message : String(err),
      };
    }
    if (targetStatus.repoState !== 'NORMAL' || targetStatus.isDirty) {
      return { status: 'targetWorktreeDirty', stdout: '', stderr: targetWorktree.path };
    }
    if (!canFastForward) {
      const mergeTreeRes = await execGit(cwd, [
        '-c',
        'core.quotePath=false',
        'merge-tree',
        '--write-tree',
        '--name-only',
        targetOid,
        sourceOid,
      ]);
      if (mergeTreeRes.code === 1) {
        return {
          status: 'conflicts',
          stdout: '',
          stderr: formatMergeTreeConflicts(mergeTreeRes.stdout),
        };
      }
      if (!mergeTreeRes.success) {
        return { status: 'failed', stdout: mergeTreeRes.stdout, stderr: mergeTreeRes.stderr };
      }
    }

    const targetHeadRes = await execGit(targetWorktree.path, ['symbolic-ref', '--quiet', 'HEAD']);
    if (!targetHeadRes.success || targetHeadRes.stdout.trim() !== targetRef) {
      return { status: 'targetChanged', stdout: '', stderr: '' };
    }

    const mergeRes = await execGit(targetWorktree.path, ['merge', '--no-edit', '--', sourceRef]);
    if (!mergeRes.success) {
      return { status: 'failed', stdout: mergeRes.stdout, stderr: mergeRes.stderr };
    }
    return {
      status: mergeRes.stdout.trim() === 'Already up to date.' ? 'upToDate' : 'merged',
      stdout: mergeRes.stdout,
      stderr: mergeRes.stderr,
    };
  }

  const ffConfigRes = await execGit(cwd, ['config', '--get', 'merge.ff']);
  const ffMode = ffConfigRes.success ? ffConfigRes.stdout.trim().toLowerCase() : '';
  const allowFastForward = ffMode !== 'false' && ffMode !== 'no' && ffMode !== '0';

  if (canFastForward && allowFastForward) {
    const updateRes = await execGit(cwd, [
      'update-ref',
      '-m',
      `merge ${sourceName}: Fast-forward`,
      targetRef,
      sourceOid,
      targetOid,
    ]);
    if (!updateRes.success) {
      return { status: 'failed', stdout: updateRes.stdout, stderr: updateRes.stderr };
    }
    return {
      status: 'merged',
      stdout: `Fast-forward ${targetBranch} to ${sourceName}\n`,
      stderr: '',
    };
  }

  if (!canFastForward && ffMode === 'only') {
    return {
      status: 'failed',
      stdout: '',
      stderr: 'fatal: Not possible to fast-forward, aborting.',
    };
  }

  let treeOid: string;
  if (canFastForward) {
    const treeRes = await execGit(cwd, ['rev-parse', '--verify', `${sourceOid}^{tree}`]);
    if (!treeRes.success) {
      return { status: 'failed', stdout: treeRes.stdout, stderr: treeRes.stderr };
    }
    treeOid = treeRes.stdout.trim();
  } else {
    const mergeTreeRes = await execGit(cwd, [
      '-c',
      'core.quotePath=false',
      'merge-tree',
      '--write-tree',
      '--name-only',
      targetOid,
      sourceOid,
    ]);
    if (mergeTreeRes.code === 1) {
      return {
        status: 'conflicts',
        stdout: '',
        stderr: formatMergeTreeConflicts(mergeTreeRes.stdout),
      };
    }
    if (!mergeTreeRes.success) {
      return { status: 'failed', stdout: mergeTreeRes.stdout, stderr: mergeTreeRes.stderr };
    }
    treeOid = mergeTreeRes.stdout.trim().split(/\r?\n/u)[0]?.trim() ?? '';
  }

  if (!GIT_OID_RE.test(treeOid)) {
    return { status: 'failed', stdout: '', stderr: 'Unable to resolve merged tree OID.' };
  }

  const gpgSignRes = await execGit(cwd, ['config', '--type=bool', '--get', 'commit.gpgsign']);
  const gpgSign = gpgSignRes.success && gpgSignRes.stdout.trim() === 'true';
  const commitArgs = [
    'commit-tree',
    treeOid,
    '-p',
    targetOid,
    '-p',
    sourceOid,
    ...(gpgSign ? ['-S'] : []),
    '-m',
    `Merge branch '${sourceName}' into ${targetBranch}`,
  ];
  const commitRes = await execGit(cwd, commitArgs);
  if (!commitRes.success) {
    return { status: 'failed', stdout: commitRes.stdout, stderr: commitRes.stderr };
  }
  const newCommitOid = commitRes.stdout.trim();
  if (!GIT_OID_RE.test(newCommitOid)) {
    return { status: 'failed', stdout: commitRes.stdout, stderr: 'Invalid merge commit OID.' };
  }

  const updateRes = await execGit(cwd, [
    'update-ref',
    '-m',
    `merge ${sourceName}: Merge made by the 'ort' strategy.`,
    targetRef,
    newCommitOid,
    targetOid,
  ]);
  if (!updateRes.success) {
    return { status: 'failed', stdout: updateRes.stdout, stderr: updateRes.stderr };
  }
  return { status: 'merged', stdout: updateRes.stdout, stderr: updateRes.stderr };
}

export async function gitMergeBranch({
  cwd,
  direction = 'intoCurrent',
  source,
  targetBranch,
}: GitMergeRequest): Promise<GitMergeResult> {
  if (direction === 'currentIntoTarget') {
    if (source.kind !== 'local' || targetBranch === null) {
      return {
        status: 'failed',
        stdout: '',
        stderr: 'Merging current branch into target requires local source and target branches.',
      };
    }
    return gitMergeCurrentIntoTarget(cwd, source.name, targetBranch);
  }

  const sourceRef = `refs/${source.kind === 'local' ? 'heads' : 'remotes'}/${source.name}`;
  const sourceResult = await execGit(cwd, ['show-ref', '--verify', '--', sourceRef]);
  if (!sourceResult.success) {
    return { status: 'failed', stdout: sourceResult.stdout, stderr: sourceResult.stderr };
  }

  const target = await execGit(cwd, ['symbolic-ref', '--quiet', 'HEAD']);
  if (!target.success && target.code !== 1) {
    return { status: 'failed', stdout: target.stdout, stderr: target.stderr };
  }
  const actualTarget = target.success ? target.stdout.trim() : null;
  const expectedTarget = targetBranch === null ? null : `refs/heads/${targetBranch}`;
  if (actualTarget !== expectedTarget) {
    return { status: 'targetChanged', stdout: '', stderr: '' };
  }

  const result = await execGit(cwd, ['merge', '--', sourceRef]);
  if (!result.success) {
    return { status: 'failed', stdout: result.stdout, stderr: result.stderr };
  }
  return {
    status: result.stdout.trim() === 'Already up to date.' ? 'upToDate' : 'merged',
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

export async function gitContinueOp(cwd: string): Promise<GitOpResult> {
  const status = await getGitRepoStatus(cwd).catch(() => null);
  if (!status) {
    return { success: false, stdout: '', stderr: 'Unable to check repository status.' };
  }
  if (status.repoState === 'MERGING') {
    const res = await execGit(cwd, ['merge', '--continue']);
    return { success: res.success, stdout: res.stdout, stderr: res.stderr };
  }
  if (status.repoState === 'REBASING') {
    const res = await execGit(cwd, ['rebase', '--continue']);
    return { success: res.success, stdout: res.stdout, stderr: res.stderr };
  }
  if (status.repoState === 'CHERRY_PICKING') {
    const res = await execGit(cwd, ['cherry-pick', '--continue']);
    return { success: res.success, stdout: res.stdout, stderr: res.stderr };
  }
  return {
    success: false,
    stdout: '',
    stderr: 'No merge, rebase, or cherry-pick in progress to continue.',
  };
}

export async function gitAbortOp(cwd: string): Promise<GitOpResult> {
  const status = await getGitRepoStatus(cwd).catch(() => null);
  if (!status) {
    return { success: false, stdout: '', stderr: 'Unable to check repository status.' };
  }
  if (status.repoState === 'MERGING') {
    const res = await execGit(cwd, ['merge', '--abort']);
    return { success: res.success, stdout: res.stdout, stderr: res.stderr };
  }
  if (status.repoState === 'REBASING') {
    const res = await execGit(cwd, ['rebase', '--abort']);
    return { success: res.success, stdout: res.stdout, stderr: res.stderr };
  }
  if (status.repoState === 'CHERRY_PICKING') {
    const res = await execGit(cwd, ['cherry-pick', '--abort']);
    return { success: res.success, stdout: res.stdout, stderr: res.stderr };
  }
  return {
    success: false,
    stdout: '',
    stderr: 'No merge, rebase, or cherry-pick in progress to abort.',
  };
}
