/**
 * @file 转发定时脚本实时日志外部 Store 至 schedules 功能模块内部。
 * @implementation 实际无 UI/CSS 依赖的外部 Store 位于 use-query/schedules/live-output-store.ts，避免 app/events.ts 与快捷动作引入页面样式和重型编辑器依赖。
 * @updated 2026-12-29T04:10:00-08:00
 */
export {
  appendLiveScriptOutput,
  clearLiveScriptOutput,
  consumeScheduleHistoryFocus,
  getLiveScriptOutputSnapshot,
  hydrateLiveScriptOutput,
  publishLiveScriptOutputEvent,
  requestScheduleHistoryFocus,
  resetLiveScriptOutputStoreForTest,
  subscribeLiveScriptOutput,
  useLiveScriptOutputSnapshot,
  useScheduleHistoryFocus,
  type LiveScriptOutputHydration,
  type LiveScriptOutputSnapshot,
  type ScheduleHistoryFocusRequest,
} from '@/use-query/schedules/live-output-store';
