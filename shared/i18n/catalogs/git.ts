/**
 * @file 聚合导出 Git 工作区、分支提交与多提交规划双语词条目录。
 * @implementation 按子域拆分为工作区与历史、分支与提交差异以及多提交规划三个子目录后聚合导出，保持原有 key 路径 100% 兼容。
 * @updated 2026-12-26T02:15:00-06:00
 */
import { gitWorkspace } from './git/workspace.js';
import { gitHistory } from './git/history.js';
import { gitBranch } from './git/branch.js';
import { gitCommit } from './git/commit.js';
import { gitMultiCommit } from './git/multi-commit.js';

export const git = {
  ...gitWorkspace,
  ...gitHistory,
  ...gitBranch,
  ...gitCommit,
  ...gitMultiCommit,
} as const;
