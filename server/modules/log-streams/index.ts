/**
 * @file 导出通用实时任务日志流（LogStream）服务端模块公共接口。
 * @implementation 统一收敛服务工厂与类型定义，供组合根及各异步执行引擎调用。
 * @updated 2026-12-26T12:15:00+08:00
 */
export {
  createLogStreamService,
  DEFAULT_LOG_PAGE_LIMIT,
  DEFAULT_MAX_LOG_STREAM_CHARS,
  MAX_LOG_PAGE_LIMIT,
  sliceUtf16Safe,
} from './service.js';
export type {
  CreateLogStreamInput,
  CreateLogStreamStepInput,
  FinishLogStreamStepInput,
  LogStreamQueryFilter,
  LogStreamService,
  LogStreamServiceOptions,
  LogStreamWriter,
} from './types.js';
