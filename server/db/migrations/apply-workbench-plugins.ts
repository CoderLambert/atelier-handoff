/**
 * @file 执行 v30 工作台外部插件与通用插件存储表迁移。
 * @implementation 从固定发行资源读取 v30 SQL，由 Store 在事务中执行并保持幂等。
 * @updated 2026-12-17T16:00:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applyWorkbenchPlugins(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0030-workbench-plugins.sql', import.meta.url), 'utf8'));
}
