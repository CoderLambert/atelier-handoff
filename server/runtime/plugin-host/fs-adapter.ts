/**
 * @file 宿主插件文件系统能力适配器（PluginHostFsPort）薄装配入口。
 * @implementation 聚合 fs-read-ops（只读检索）、fs-write-ops（受保护变更）与 fs-watch-ops（文件监听），保持 createPluginHostFsAdapter 导出契约兼容。
 * @updated 2026-12-26T00:48:00-08:00
 */
import type { PluginHostFsPort } from '#server/modules/plugins/index.js';
import { createPluginHostFsReadOps } from './fs-read-ops.js';
import { createPluginHostFsWatchOps } from './fs-watch-ops.js';
import { createPluginHostFsWriteOps } from './fs-write-ops.js';
import type { PluginHostFsAuditEntry, PluginHostProjectLookup } from './shared.js';

export function createPluginHostFsAdapter(options: {
  projects: PluginHostProjectLookup;
  dataDir: string;
  onAudit?: (entry: PluginHostFsAuditEntry) => void;
}): PluginHostFsPort {
  const readOps = createPluginHostFsReadOps(options.projects);
  const writeOps = createPluginHostFsWriteOps(options);
  const watchOps = createPluginHostFsWatchOps(options.projects);

  return {
    ...readOps,
    ...writeOps,
    ...watchOps,
  };
}
