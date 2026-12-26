/**
 * @file 会话删除特性根出口。
 * @implementation 聚合对外暴露的会话删除确认弹窗组件。
 * @updated 2026-12-26T12:20:00-06:00
 */
export { SessionDeletionDialog } from './session-deletion-dialog';
export {
  acceptSessionDeletionEvent,
  observeSessionDeletion,
  publishSessionDeletion,
} from './acceptance';
export { useSessionDeletionNavigation } from './hooks/use-session-deletion-navigation';
export { SessionDeletionStatusIndicator } from './session-deletion-status-indicator';
