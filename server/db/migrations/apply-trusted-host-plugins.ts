/**
 * @file 执行 v31 受信宿主插件（Tier 2）摘要与信任审批元数据迁移。
 * @implementation 从固定发行资源读取 v31 SQL，为 installed_plugins 增量补充 4 列（均带默认值或可空）并推进 user_version 至 31。
 * @updated 2026-12-17T03:50:00-08:00
 */
import { readFileSync } from 'node:fs';

export function applyTrustedHostPlugins(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0031-trusted-host-plugins.sql', import.meta.url), 'utf8'));
}
