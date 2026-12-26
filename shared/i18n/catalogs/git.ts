/**
 * @file 聚合导出 Git 工作区、分支提交与多提交规划双语词条目录。
 * @implementation 按子域拆分为工作区与历史、分支与提交差异以及多提交规划三个子目录后聚合导出，保持原有 key 路径 100% 兼容。
 * @updated 2026-12-26T02:15:00-06:00
 */
import { gitWorkspaceAndHistory } from './git/workspace-and-history.js';
import { gitBranchAndCommit } from './git/branch-and-commit.js';
import { gitMultiCommit } from './git/multi-commit.js';

export const git = {
  ...gitWorkspaceAndHistory,
  ...gitBranchAndCommit,
  ...gitMultiCommit,
} as const;
