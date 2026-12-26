/**
 * @file git 领域模块根出口。
 * @implementation 统一向其他服务端领域模块暴露公共契约与用例入口。
 * @updated 2026-12-26T07:25:00-06:00
 */
export * from './development-worktrees.js';
export * from './git-cli.js';
export * from './worktree/repository.js';
export * from './commit-analysis-sessions.js';
export * from './commit-plan/draft.js';
export * from './commit-plan/operations.js';
export * from './git-file-content.js';
export * from './git-reader.js';
export * from './staged-commit.js';
export * from './worktree/writes.js';
export { readWorktreeRootSettings, updateWorktreeRootSettings } from './worktree/managed-root.js';
export { WorktreeLeaseManager, type ActiveWorktreeLease } from './worktree/lease-manager.js';
export * from './git-blame.js';
export { createPluginHostGitAdapter } from './plugin-host/git-adapter.js';
