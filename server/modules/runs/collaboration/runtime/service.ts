/**
 * @file 将跨引擎委派绑定到受信任的运行并投影用户操作。
 * @implementation 只允许 Claude 与 Codex 按工作区、配置和实际认领回执委派，其他引擎默认拒绝。
 * @updated 2027-01-01T16:34:00+08:00
 */
import type { Options } from '../ports.js';
import { runScopeKey, resolveRunScope } from '#shared/run/scope.js';
import type { CollaborationView } from '#shared/sessions/interop/collaboration.js';
import { listHiddenSessionIds } from '#server/infra/store/consumer-scope.js';
import { createCollaboration } from '../index.js';
import { confirmAction, deny, participant } from '../policy.js';
import type { BindCollaboration, Grant } from '../types.js';

type RuntimeOptions = Omit<Options, 'authorize'> & {
  profileId?: string;
  enabled: boolean;
  isShuttingDown(): boolean;
};

export function createCollaborationRuntime(input: RuntimeOptions) {
  const { store, profileId, isShuttingDown } = input;
  let closed = false;
  const enabled = () => !closed && input.enabled && !!profileId && !isShuttingDown();
  const options: Options = { ...input, authorize };
  const service = enabled() ? createCollaboration(options) : undefined;
  function endpoint(sessionId: string, projectId: string, hidden = listHiddenSessionIds(store)) {
    const current = participant(options, sessionId, projectId);
    if (
      current.scope.worktreeId ||
      (current.peer.engine !== 'claude' && current.peer.engine !== 'codex') ||
      (current.peer.engine === 'codex' && (!profileId || current.profileId !== profileId)) ||
      store.get('sessions', sessionId).inheritedMessages?.length ||
      hidden.has(sessionId)
    )
      deny();
    return current;
  }
  function authorize({ caller, peer, content }: Grant) {
    if (!enabled() || caller.scope.kind !== 'workspace' || caller.engine === peer.engine)
      return false;
    const callerId = caller.sessionId;
    const projectId = caller.scope.projectId;
    const hidden = listHiddenSessionIds(store);
    const source = endpoint(callerId, projectId, hidden);
    const target = endpoint(peer.sessionId, projectId, hidden);
    if (
      source.peer.engine !== caller.engine ||
      target.peer.engine !== peer.engine ||
      source.path !== target.path
    )
      return false;
    if (!content) return true;
    const other = content.from.sessionId === callerId ? target : source;
    const sender = other === target ? source : target;
    if (
      content.from.sessionId !== sender.peer.sessionId ||
      content.to.sessionId !== other.peer.sessionId ||
      content.from.engine !== sender.peer.engine ||
      content.to.engine !== other.peer.engine ||
      content.projectId !== projectId
    )
      return false;
    // Only immutable references explicitly approved for another authorized root session.
    return content.artifactIds.every((id) => {
      const item = store.get('artifacts', id);
      return (
        item.projectId === projectId &&
        item.sessionId === sender.peer.sessionId &&
        item.availability === 'available' &&
        store.projectSessionRefs.has(projectId, other.peer.sessionId)
      );
    });
  }
  const bind: BindCollaboration = (run, engine, approve) => {
    if (
      !service ||
      !enabled() ||
      (engine !== 'claude' && engine !== 'codex') ||
      run.livePlan ||
      run.purpose ||
      run.retryOf ||
      run.scheduleMeta ||
      run.channelRouteRevision ||
      run.sideChat ||
      run.agent ||
      run.advisor
    )
      return;
    const { id: runId, sessionId } = run;
    const scope = resolveRunScope(run);
    if (scope.kind !== 'workspace' || scope.worktreeId || run.projectId !== scope.projectId) return;
    const generation = store.interop.binding(sessionId)?.generation ?? 0;
    const actor = { kind: 'main' } as const;
    const bound = { runId, sessionId, scope, engine, generation, actor };
    const can: NonNullable<ReturnType<BindCollaboration>>['can'] = (action) => {
      try {
        if (!enabled()) return false;
        const current = store.get('runs', runId);
        if (
          current.sessionId !== sessionId ||
          current.mode !== run.mode ||
          !['queued', 'running', 'awaiting_permission'].includes(current.status)
        )
          return false;
        const currentSession = endpoint(sessionId, scope.projectId);
        if (currentSession.generation !== generation || currentSession.peer.engine !== engine)
          return false;
        const assignment = service.assignment(runId, sessionId);
        if (!assignment) return current.mode === 'edit';
        const status = store.interop.delegation(assignment)?.status;
        return (
          current.mode === 'readonly' &&
          assignment.targetGeneration === generation &&
          (status === 'accepted' || status === 'running') &&
          (action === 'send' || action === 'status' || action === 'result')
        );
      } catch {
        return false;
      }
    };
    return {
      can,
      async invoke(action, args, { id, verify, signal, context }) {
        function resolve() {
          verify();
          if (!can(action)) deny();
          if (
            engine === 'codex'
              ? !context ||
                context.actor.kind !== 'main' ||
                context.runId !== runId ||
                context.sessionId !== sessionId ||
                context.generation !== generation ||
                runScopeKey(context.scope) !== runScopeKey(scope) ||
                context.toolCallId !== id
              : context !== undefined
          )
            deny();
          return bound;
        }
        const call = { resolve, toolCallId: id, signal, approve };
        if (action === 'cancel') {
          const { taskId, targetSessionId, status } = service.status(call, args);
          if (['queued', 'accepted', 'running'].includes(status)) {
            await confirmAction(
              bound,
              call,
              JSON.stringify({ action, taskId, sourceSessionId: sessionId, targetSessionId }),
              '确认停止当前会话的指定委派任务。',
            );
          }
        }
        return service[action](call, args);
      },
    };
  };
  function view(projectId: string, sessionId: string): CollaborationView {
    const blocked = (reason: NonNullable<CollaborationView['reason']>) => ({
      available: false,
      reason,
      targets: [],
      tasks: [],
    });
    if (!input.enabled) return blocked('disabled');
    if (!service || !enabled()) return blocked('unavailable');
    if (!store.projectSessionRefs.has(projectId, sessionId)) deny();
    const hidden = listHiddenSessionIds(store);
    let source;
    try {
      source = endpoint(sessionId, projectId, hidden);
    } catch {
      return blocked('unsupported');
    }
    const peers = new Map<string, 'claude' | 'codex'>();
    for (const id of store.projectSessionRefs.listSessionIdsByProject(projectId)) {
      if (id === sessionId) continue;
      try {
        const target = endpoint(id, projectId, hidden);
        const engine = target.peer.engine;
        if (
          (engine === 'claude' || engine === 'codex') &&
          engine !== source.peer.engine &&
          source.path === target.path
        )
          peers.set(id, engine);
      } catch {
        continue;
      }
    }
    const targets = Array.from(peers, ([id, engine]) => ({
      sessionId: id,
      engine,
      busy: service.busy(id),
    }));
    const tasks = store.interop
      .sourceHistory(projectId, sessionId)
      .flatMap(({ task, envelopes }) => {
        const { taskId, status, targetSessionId, deadline } = task;
        const engine = peers.get(targetSessionId);
        const first = envelopes[0];
        if (
          !engine ||
          !first ||
          first.from.sessionId !== sessionId ||
          first.from.engine !== source.peer.engine ||
          first.to.engine !== engine ||
          first.replyTo !== undefined
        )
          return [];
        const replies = envelopes
          .filter(
            (e) =>
              e.to.sessionId === sessionId &&
              e.from.engine === engine &&
              e.to.engine === source.peer.engine &&
              e.replyTo !== undefined,
          )
          .map(({ messageId, summary }) => ({ messageId, summary }));
        return [
          { taskId, status, targetSessionId, engine, deadline, summary: first.summary, replies },
        ];
      });
    return { available: true, targets, tasks };
  }
  function cancel(projectId: string, sessionId: string, taskId: string) {
    const task = view(projectId, sessionId).tasks.find((t) => t.taskId === taskId);
    if (!service || !task) deny();
    if (['queued', 'accepted', 'running'].includes(task.status))
      service.stopOwned(projectId, sessionId, taskId);
    return view(projectId, sessionId);
  }
  return {
    bind: service ? bind : undefined,
    view,
    cancel,
    async close() {
      closed = true;
      await service?.close();
    },
  };
}
