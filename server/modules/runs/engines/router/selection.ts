/**
 * @file 选择会话已绑定的执行引擎并拒绝不兼容的运行。
 * @implementation 旧会话保留 Claude 路径。外部引擎依赖显式工厂与持久绑定，模型名称不参与选择。
 * @updated 2027-01-01T20:10:00+08:00
 */
import { AppError, type Run } from '#shared/types.js';
import { resolveSessionEngine } from '#shared/sessions/interop/index.js';
import { resolveRunScope, type RunScope } from '#shared/run/scope.js';
import type { AgentRunContext } from '#server/modules/runs/runner/types.js';
import type { Binding } from './types.js';

function sameWorkspace(scope: RunScope, run: Run) {
  const target = resolveRunScope(run);
  return (
    scope.kind === 'workspace' &&
    target.kind === 'workspace' &&
    scope.projectId === run.projectId &&
    scope.projectId === target.projectId &&
    (scope.worktreeId ?? null) === (target.worktreeId ?? null)
  );
}
export function unsupported(): never {
  throw new AppError('ENGINE_UNSUPPORTED', '该会话引擎不支持此操作。', 409);
}
export function stale(): never {
  throw new AppError('ENGINE_SCOPE_CHANGED', '会话引擎或工作区已变化。', 409);
}
export function selectEngine(ctx: AgentRunContext, run: Run, hasImages: boolean) {
  const { store } = ctx;
  const session = store.get('sessions', run.sessionId);
  const binding = store.interop.binding(session.id);
  const selected = resolveSessionEngine(
    Object.hasOwn(session, 'engine') ? session : (binding ?? session),
  );
  if (!selected.available || (binding && selected.engine !== binding.engine))
    throw new AppError('ENGINE_UNAVAILABLE', '会话引擎不可用。', 409);
  if (selected.engine === 'claude') return;
  const open = ctx.engineFactories?.[selected.engine];
  if (!binding || !open) throw new AppError('ENGINE_UNAVAILABLE', '会话引擎不可用。', 409);
  if (
    run.executor === 'native-v1' ||
    run.approvalMode ||
    run.purpose ||
    run.livePlan ||
    run.sideChat ||
    run.agent ||
    run.retryOf ||
    run.channelRouteRevision ||
    run.scheduleMeta ||
    run.advisor ||
    run.attachmentIds.length ||
    hasImages ||
    run.extensions?.length ||
    session.fork ||
    session.agentRevisionId ||
    session.inheritedMessages?.length
  )
    unsupported();
  if (
    !sameWorkspace(binding.scope, run) ||
    session.projectId !== run.projectId ||
    session.sdkSessionId !== null
  )
    stale();
  return { open, binding };
}

export function validateOwner(
  ctx: AgentRunContext,
  run: Run,
  binding: Binding,
  workingDirectory: string,
) {
  const { store } = ctx;
  const current = store.get('runs', run.id);
  const session = store.get('sessions', run.sessionId);
  const live = store.interop.binding(session.id);
  const selected = resolveSessionEngine(
    Object.hasOwn(session, 'engine') ? session : (live ?? session),
  );
  const tree = store.gitWorktrees.forSession(session.id);
  if (
    !live ||
    live.generation !== binding.generation ||
    live.nativeSessionId !== binding.nativeSessionId ||
    live.engine !== binding.engine ||
    live.profileId !== binding.profileId ||
    !selected.available ||
    selected.engine !== binding.engine ||
    session.status !== 'active' ||
    session.sdkSessionId !== null ||
    session.projectId !== run.projectId ||
    current.sessionId !== session.id ||
    current.mode !== run.mode ||
    current.config.model !== run.config.model ||
    current.config.codexAccess !== run.config.codexAccess ||
    current.config.codexMode !== run.config.codexMode ||
    current.config.codexEffort !== run.config.codexEffort ||
    current.approvalMode !== run.approvalMode ||
    current.executor !== run.executor ||
    (current.status !== 'running' && current.status !== 'awaiting_permission') ||
    !sameWorkspace(live.scope, current) ||
    !sameWorkspace(binding.scope, current) ||
    binding.scope.kind !== 'workspace' ||
    (tree?.id ?? null) !== (binding.scope.worktreeId ?? null) ||
    !run.projectId ||
    current.workspacePath !== run.workspacePath
  )
    stale();
  const project = store.get('projects', run.projectId);
  if (
    !project.available ||
    (tree
      ? !ctx.verifyWorkspace || !run.workspacePath || tree.projectId !== project.id
      : workingDirectory !== project.path)
  )
    stale();
  return current;
}
