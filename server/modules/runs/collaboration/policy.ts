/**
 * @file 核对可信调用者、目标会话、引用及独立审批。
 * @implementation 按工作树和文件边界复核共享范围，核对委派、回信及模型取消的单次人工决定。
 * @updated 2027-01-01T03:24:58+08:00
 */
import type { Options } from './ports.js';
import { isDeepStrictEqual } from 'node:util';
import { isAbsolute, win32 } from 'node:path';
import { resolveRunScope, runScopeKey } from '#shared/run/scope.js';
import { resolveSessionEngine } from '#shared/sessions/interop/index.js';
import { AppError } from '#shared/types.js';
import { requireConsumerWorkspace } from '#server/infra/store/consumer-scope.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { connectionSchema, type Connection } from '../capabilities/dispatch/types.js';
import type { CollaborationCall, Grant, Envelope } from './types.js';

export function deny(): never {
  throw new AppError('COLLABORATION_DENIED', '当前会话、委派范围或授权不可用。', 403);
}
export function identity(call: CollaborationCall) {
  call.signal.throwIfAborted();
  const parsed = connectionSchema.safeParse(call.resolve());
  if (
    !parsed.success ||
    parsed.data.actor.kind !== 'main' ||
    parsed.data.scope.kind !== 'workspace'
  )
    deny();
  return { ...parsed.data, scope: parsed.data.scope };
}
export function participant({ store, worktrees }: Options, id: string, projectId: string) {
  if (
    !store.projectSessionRefs.has(projectId, id) ||
    store.repos.sessionDeletion.contains(id) ||
    store.sideChats.get(id)?.promoted === false ||
    store.repos.tickets.findSessionRef(id)
  )
    deny();
  const session = store.get('sessions', id);
  const scope = requireConsumerWorkspace(store, id, projectId);
  const binding = store.interop.binding(id);
  const selected = resolveSessionEngine(
    Object.hasOwn(session, 'engine') ? session : (binding ?? session),
  );
  if (
    session.projectId !== projectId ||
    session.status !== 'active' ||
    session.agentRevisionId ||
    session.fork ||
    session.planMode?.mode === 'on' ||
    session.planMode?.pending === 'on' ||
    !selected.available ||
    !store.get('projects', projectId).available ||
    (binding
      ? binding.engine !== selected.engine || runScopeKey(binding.scope) !== runScopeKey(scope)
      : selected.engine !== 'claude')
  )
    deny();
  return {
    peer: { sessionId: id, engine: selected.engine },
    generation: binding?.generation ?? 0,
    scope,
    path: worktrees.directory(session, scope),
    nativeSessionId: selected.engine === 'claude' ? session.sdkSessionId : binding?.nativeSessionId,
    model: session.draft.model,
    effort: session.draft.effort,
    profileId: binding?.profileId,
  };
}
export function bindClaude({ store }: Options, id: string) {
  const current = store.interop.binding(id);
  if (current) {
    if (current.engine === 'claude' && !store.interop.syncClaudeBinding(id, current.generation))
      deny();
    return;
  }
  const session = store.get('sessions', id);
  if (
    !session.projectId ||
    !store.interop.createBinding({
      sessionId: id,
      engine: 'claude',
      scope: requireConsumerWorkspace(store, id, session.projectId),
      generation: 0,
      nativeSessionId: session.sdkSessionId,
    })
  )
    deny();
}
export function verifyCaller(options: Options, caller: Connection) {
  const { store } = options;
  if (caller.actor.kind !== 'main' || caller.scope.kind !== 'workspace') deny();
  const run = store.get('runs', caller.runId);
  const source = participant(options, caller.sessionId, caller.scope.projectId);
  if (
    run.sessionId !== caller.sessionId ||
    run.projectId !== caller.scope.projectId ||
    (run.status !== 'running' && run.status !== 'awaiting_permission') ||
    run.livePlan ||
    run.purpose ||
    run.retryOf ||
    run.scheduleMeta ||
    run.channelRouteRevision ||
    run.sideChat ||
    run.agent ||
    run.advisor ||
    runScopeKey(resolveRunScope(run)) !== runScopeKey(caller.scope) ||
    runScopeKey(source.scope) !== runScopeKey(caller.scope) ||
    (run.workspacePath && run.workspacePath !== source.path) ||
    source.generation !== caller.generation ||
    source.peer.engine !== caller.engine
  )
    deny();
  return source;
}
export function verify(options: Options, grant: Grant, call?: CollaborationCall) {
  const { caller, peer, content } = grant;
  if (call && !isDeepStrictEqual(identity(call), caller)) deny();
  const source = verifyCaller(options, caller);
  const target = participant(options, peer.sessionId, source.scope.projectId);
  if (
    !isDeepStrictEqual(target.peer, peer) ||
    peer.sessionId === source.peer.sessionId ||
    (content?.filePaths?.length &&
      (runScopeKey(target.scope) !== runScopeKey(source.scope) || source.path !== target.path)) ||
    options.authorize(structuredClone(grant)) !== true
  )
    deny();
  if (content)
    for (const id of content.artifactIds) {
      const artifact = options.store.get('artifacts', id);
      if (
        artifact.projectId !== content.projectId ||
        artifact.sessionId !== content.from.sessionId ||
        artifact.availability !== 'available'
      )
        deny();
    }
  return { source, target };
}
export async function checkFiles(path: string, content: Envelope) {
  for (const file of content.filePaths ?? []) {
    if (isAbsolute(file) || win32.isAbsolute(file) || file.includes('\\')) deny();
    await resolveProjectPath(path, file);
  }
}
export async function approve(
  options: Options,
  grant: Grant & { content: Envelope },
  call: CollaborationCall,
) {
  const { caller, content } = grant;
  const { source, target } = verify(options, grant, call);
  const command = JSON.stringify({
    action: grant.action,
    scope: target.scope,
    model: target.model,
    effort: target.effort,
    mode: 'readonly',
    runs: grant.action === 'delegate' ? 1 : 0,
    ...content,
  });
  if (
    redactSecrets(command, 'checkpoint') !== command ||
    /\b(?:token|cookie)\s*[:=]/iu.test(command)
  )
    deny();
  await checkFiles(source.path, content);
  verify(options, grant, call);
  await confirmAction(
    caller,
    call,
    command,
    grant.action === 'delegate'
      ? '确认向目标会话委派一次只读运行及共享范围。'
      : '确认发送指定的协作消息与引用。',
  );
  await checkFiles(source.path, content);
  const latest = verify(options, grant, call);
  if (!isDeepStrictEqual(latest.target, target) || !isDeepStrictEqual(latest.source, source))
    deny();
  return target;
}

export async function confirmAction(
  caller: Connection,
  call: CollaborationCall,
  command: string,
  reason: string,
) {
  const permission = await call.approve(
    {
      toolCallId: call.toolCallId,
      kind: 'mcp',
      command,
      reason,
      requireManual: true,
    },
    call.signal,
  );
  if (
    permission.status !== 'allowed' ||
    permission.decisionSource === 'automatic' ||
    permission.runId !== caller.runId ||
    permission.sessionId !== caller.sessionId ||
    permission.toolCallId !== call.toolCallId ||
    permission.subagentId !== undefined ||
    permission.command !== command ||
    permission.kind !== 'mcp'
  )
    deny();
}
