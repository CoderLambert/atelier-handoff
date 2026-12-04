/**
 * @file 聚合导出主进程 Git 领域服务的各业务子模块。
 * @implementation 将执行底座、状态查询、分支管理、合并引擎与提交贮藏统一暴露给 IPC 与测试层。
 * @updated 2026-12-03T23:39:00-06:00
 */
export type { GitExecResult } from './types.mjs';
export { execGit } from './exec.mjs';
export { getGitCommitStats, getGitRepoStatus } from './status.mjs';
export {
  gitCheckoutBranch,
  gitCreateBranch,
  gitDeleteBranch,
  gitDeleteRemoteBranch,
  gitFetch,
  gitPull,
  gitPush,
  gitRenameBranch,
} from './branch.mjs';
export { gitAbortOp, gitContinueOp, gitMergeBranch } from './merge.mjs';
export {
  gitAmendCommit,
  gitCherryPick,
  gitCommit,
  gitReset,
  gitRevert,
  gitStashApply,
  gitStashDrop,
  gitStashList,
  gitStashPop,
  gitStashPush,
} from './commit-stash.mjs';
