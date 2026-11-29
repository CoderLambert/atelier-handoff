/**
 * @file 执行实时方案评审迁移。
 * @implementation 从固定发行资源读取 v22 SQL，由 Store 在事务中执行。
 * @updated 2026-11-30T03:26:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applyLivePlanReviews(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0022-live-plan-reviews.sql', import.meta.url), 'utf8'));
}
