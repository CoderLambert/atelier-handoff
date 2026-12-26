/**
 * @file 兼容转发面板动作运行时至 panel-sdk 目录。
 * @implementation 仅保留显式薄转发，解除 features 对 app/quick-actions 的反向深引。
 * @updated 2026-12-26T04:18:00-08:00
 */
export {
  buildPanelIntentPayload,
  isBrowserActionReady,
  isScheduleActionReady,
  isSideChatActionReady,
  isTerminalActionReady,
  matchPanelActionIntent,
  usePanelActionHandlers,
  type PanelActionHandlerMap,
  type PanelActionIntentMatch,
} from '@/panel-sdk/panel-action-runtime';
