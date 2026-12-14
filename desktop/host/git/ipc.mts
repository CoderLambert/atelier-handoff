/**
 * @file 绑定桌面端 Git 操作的声明式 Typed RPC 路由（23 条通道）。
 * @implementation 复用统一 RPC 绑定器与 gitRpcContract 全量 Zod 校验，替代手写 parseCwd 与类型断言，返回对称清理函数；非仓库目录的状态查询归一为 null。
 * @updated 2026-12-14T17:30:00+08:00
 */
import type { BrowserWindow } from 'electron';
import { gitRpcContract } from '#shared/desktop-rpc/git.js';
import {
  getGitCommitStats,
  getGitRepoStatus,
  NotAGitRepositoryError,
  gitAbortOp,
  gitAmendCommit,
  gitCheckoutBranch,
  gitCherryPick,
  gitCommit,
  gitContinueOp,
  gitCreateBranch,
  gitDeleteBranch,
  gitDeleteRemoteBranch,
  gitFetch,
  gitMergeBranch,
  gitPull,
  gitPush,
  gitRenameBranch,
  gitReset,
  gitRevert,
  gitStashApply,
  gitStashDrop,
  gitStashList,
  gitStashPop,
  gitStashPush,
} from './service.mjs';
import { bindTrustedRpcProcedures } from '../rpc/registry.mjs';

type Connection = { origin: string };

export function bindDesktopGit(
  getWindow: () => BrowserWindow | undefined,
  getConnection: () => Connection | undefined,
  isStopping: () => boolean,
): () => void {
  const { unbind } = bindTrustedRpcProcedures({
    contract: gitRpcContract,
    getWindow,
    getConnection,
    isStopping,
    handlers: {
      'git.status': async ({ cwd }) => {
        try {
          return await getGitRepoStatus(cwd);
        } catch (err) {
          // 打开非 Git 目录是常规情况：返回 null 让前端走非仓库空态，避免主进程打印处理器异常。
          if (err instanceof NotAGitRepositoryError) return null;
          throw err;
        }
      },
      'git.commitStats': ({ cwd, hash }) => getGitCommitStats(cwd, hash),
      'git.fetch': ({ cwd, remote, prune }) => gitFetch(cwd, { remote, prune }),
      'git.pull': ({ cwd, rebase, autoStash }) => gitPull(cwd, { rebase, autoStash }),
      'git.push': ({ cwd, setUpstream, forceWithLease, remote, branch }) =>
        gitPush(cwd, { setUpstream, forceWithLease, remote, branch }),
      'git.createBranch': ({ cwd, name, startPoint }) => gitCreateBranch(cwd, name, startPoint),
      'git.checkoutBranch': ({ cwd, name, autoStash, startPoint }) =>
        gitCheckoutBranch(cwd, name, autoStash, startPoint),
      'git.renameBranch': ({ cwd, oldName, newName }) => gitRenameBranch(cwd, oldName, newName),
      'git.deleteBranch': ({ cwd, name, force }) => gitDeleteBranch(cwd, name, force),
      'git.deleteRemoteBranch': (request) => gitDeleteRemoteBranch(request),
      'git.mergeBranch': (request) => gitMergeBranch(request),
      'git.reset': ({ cwd, hash, mode }) => gitReset(cwd, hash, mode),
      'git.revert': ({ cwd, hash }) => gitRevert(cwd, hash),
      'git.cherryPick': ({ cwd, hash }) => gitCherryPick(cwd, hash),
      'git.commit': ({ cwd, message, stageAll }) => gitCommit(cwd, message, stageAll ?? false),
      'git.amendCommit': ({ cwd, message, stageAll }) =>
        gitAmendCommit(cwd, message, stageAll ?? false),
      'git.stashList': ({ cwd }) => gitStashList(cwd),
      'git.stashPush': ({ cwd, message }) => gitStashPush(cwd, message),
      'git.stashPop': ({ cwd, index }) => gitStashPop(cwd, index),
      'git.stashApply': ({ cwd, index }) => gitStashApply(cwd, index),
      'git.stashDrop': ({ cwd, index }) => gitStashDrop(cwd, index),
      'git.continueOp': ({ cwd }) => gitContinueOp(cwd),
      'git.abortOp': ({ cwd }) => gitAbortOp(cwd),
    },
  });

  return unbind;
}
