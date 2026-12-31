/**
 * @file 在派发、审批和读取回执时核验连接身份及当前工具授权。
 * @implementation 对照建连快照、实时运行和已授权的工具描述，禁止工作树、执行者、代次或插件版本漂移。
 * @updated 2027-01-01T02:24:43+08:00
 */
import { isDeepStrictEqual } from 'node:util';
import { AppError } from '#shared/errors.js';
import { resolveRunScope } from '#shared/run/scope.js';
import type { ToolDescriptor } from '#shared/tools/interop/types.js';
import type { ToolExecutionContext } from '../contract/types.js';
import { connectionSchema, type Connection, type DispatchHost } from '../dispatch/types.js';

export function denied(): never {
  throw new AppError('MCP_TOOL_NOT_ALLOWED', 'Tool authorization unavailable', 403);
}

export function checkGrant(
  host: DispatchHost,
  bound: Connection,
  tool: ToolDescriptor,
  context: ToolExecutionContext,
) {
  context.signal.throwIfAborted();
  const current = connectionSchema.safeParse(host.resolve());
  if (!current.success || !isDeepStrictEqual(bound, current.data) || bound.actor.kind === 'unknown')
    denied();
  const run = host.getCurrentRun();
  const scope = resolveRunScope(run);
  if (
    run.sessionId !== bound.sessionId ||
    run.id !== bound.runId ||
    (run.status !== 'running' && run.status !== 'awaiting_permission') ||
    run.purpose === 'compact' ||
    scope.kind !== tool.scope ||
    scope.kind !== bound.scope.kind ||
    (scope.kind === 'workspace' &&
      bound.scope.kind === 'workspace' &&
      (scope.projectId !== bound.scope.projectId ||
        (scope.worktreeId ?? null) !== (bound.scope.worktreeId ?? null))) ||
    (scope.kind === 'workspace' ? run.projectId !== scope.projectId : run.projectId !== null) ||
    (tool.access === 'approval' && (run.mode !== 'edit' || scope.kind === 'workspace_free')) ||
    (tool.source.localName === 'terminal_input' && bound.actor.kind !== 'main')
  )
    denied();
  const live = host.authorize(tool, context);
  if (!isDeepStrictEqual(live, tool)) denied();
  context.signal.throwIfAborted();
  return run;
}
