/**
 * @file 兼容出口：向会话删除模块重导出自有文件清理工具。
 * @implementation 实际实现已下沉至 server/infra/attachments/owned-files.ts，避免 infra 反向依赖 modules。
 * @updated 2026-12-27T02:00:00-06:00
 */
export {
  deleteSessionOwnedFiles,
  isSessionFileUuid,
} from '#server/infra/attachments/owned-files.js';
