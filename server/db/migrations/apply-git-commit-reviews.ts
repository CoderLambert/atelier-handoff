/**
 * @file 执行 v35 Git 提交审阅持久化表迁移。
 * @implementation 从固定发行资源读取 v35 SQL，由 Store 在事务中幂等执行。
 * @updated 2026-12-29T03:42:00-08:00
 */
import { readFileSync } from 'node:fs';

export function applyGitCommitReviews(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0035-git-commit-reviews.sql', import.meta.url), 'utf8'));
}
