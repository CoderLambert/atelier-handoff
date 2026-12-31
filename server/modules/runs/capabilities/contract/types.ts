/**
 * @file 定义仅由运行时构建的工具处理器执行上下文。
 * @implementation 复用会话作用域，将已核准的调用归属与取消信号和模型输入分开传递。
 * @updated 2027-01-01T01:52:00+08:00
 */
import type { RunScope } from '#shared/run/scope.js';

export interface ToolExecutionContext {
  readonly scope: RunScope;
  readonly sessionId: string;
  readonly runId: string;
  readonly generation: number;
  readonly actor: { kind: 'main' } | { kind: 'subagent'; subagentId: string } | { kind: 'unknown' };
  readonly toolCallId: string;
  readonly sdkPromptId?: string;
  readonly signal: AbortSignal;
}
