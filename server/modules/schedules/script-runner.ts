/**
 * @file 兼容转发定时脚本执行器至平台基础设施层。
 * @implementation 保持既有 schedules 内部与测试导入路径稳定，实际实现位于 server/infra/platform/script-runner.ts 以消除跨模块循环依赖。
 * @updated 2026-12-29T03:55:00-08:00
 */
export {
  computeScriptOutputHash,
  extractScriptFailureSummary,
  resolveScriptCwd,
  resolveScriptExecutionProfile,
  runScheduledScript,
  type ScriptExecutionProfile,
  type ScriptOutputChunkEvent,
  type ScriptRunInput,
  type ScriptRunResult,
} from '#server/infra/platform/script-runner.js';
