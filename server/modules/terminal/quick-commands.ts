/**
 * @file 终端快捷命令与脚本库薄门面（向后兼容导出）。
 * @implementation 转发 server/modules/terminal/quick-commands/* 子模块的存储服务、默认单例与路径辅助函数。
 * @updated 2026-12-26T07:45:00-06:00
 */
export {
  defaultQuickCommandsStore,
  projectCommandsDirFor,
  QuickCommandsStore,
  type LegacyImportItem,
  type QuickCommandsStoreOptions,
  type UpsertQuickCommandInput,
} from './quick-commands/store.js';
