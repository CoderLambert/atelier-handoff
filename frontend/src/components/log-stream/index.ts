/**
 * @file 导出宿主共享的实时任务日志流查看器组件与 ANSI 解析工具。
 * @implementation 供工作台各功能面板与 sdk.ui.components 统一消费。
 * @updated 2026-12-26T12:30:00+08:00
 */
export {
  isErrorLikeLine,
  normalizeCarriageReturns,
  parseAnsiSegments,
  parseLogTextLines,
  type AnsiSegment,
  type AnsiSemanticTone,
  type ParsedLogLine,
} from './ansi-parser';
export { LogStreamViewer, type LogStreamViewerProps } from './log-stream-viewer';
