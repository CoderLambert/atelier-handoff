/**
 * @file 执行 v28 工作树可读目录名列迁移。
 * @implementation 从固定发行资源读取 v28 SQL，由 Store 在事务中执行并保持向后兼容。
 * @updated 2026-12-07T06:12:00-06:00
 */
import { readFileSync } from 'node:fs';

export function applyGitWorktreeDirectoryName(executeSql: (source: string) => unknown): void {
  executeSql(
    readFileSync(new URL('./0028-git-worktree-directory-name.sql', import.meta.url), 'utf8'),
  );
}
