/**
 * @file 提供同项目会话的受控委派、消息和终态查询。
 * @implementation 模型操作按实时主运行和任务代次验证，向用户端口单独提供调度器归属校验与取消。
 * @updated 2027-01-01T03:22:44+08:00
 */
import type { Options } from './ports.js';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { AppError, type RunEvent } from '#shared/types.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import {
  approve,
  bindClaude,
  checkFiles,
  deny,
  identity,
  participant,
  verify,
  verifyCaller,
} from './policy.js';
import { createScheduler } from './scheduler.js';
import {
  collaborationInputs as inputs,
  type Task,
  type CollaborationCall,
  type Action,
  type Envelope,
} from './types.js';

const statuses: Task['status'][] = [
  'queued',
  'accepted',
  'running',
  'completed',
  'failed',
  'cancelled',
  'uncertain',
];
const active = (task: Task) => ['queued', 'accepted', 'running'].includes(task.status);
function budget(): never {
  throw new AppError('COLLABORATION_BUDGET', '委派超过轮次、消息或时间预算。', 409);
}
function receipt(task: Task) {
  const { taskId, status, deadline, resultRef, cancelReason, targetSessionId, sourceSessionId } =
    task;
  return { taskId, status, deadline, resultRef, cancelReason, targetSessionId, sourceSessionId };
}
export function createCollaboration(options: Options) {
  const { store } = options;
  const db = store.interop;
  const scheduler = createScheduler(options);
  const lifetime = new AbortController();
  function access(call: CollaborationCall) {
    if (scheduler.closed) deny();
    const caller = identity(call);
    const source = verifyCaller(options, caller);
    const projectId = caller.scope.projectId;
    const owned = () =>
      statuses.flatMap((status) =>
        db.listDelegations(
          { projectId, sourceSessionId: caller.sessionId, parentRunId: caller.runId, status },
          '',
          5,
        ),
      );
    const assigned = () =>
      (['accepted', 'running'] as const)
        .flatMap((status) =>
          db.listDelegations({
            projectId,
            targetSessionId: caller.sessionId,
            status,
          }),
        )
        .find(({ owner }) => scheduler.receipt(owner) === caller.runId);
    return { caller, source, projectId, owned, assigned };
  }
  function lookup(call: CollaborationCall, taskId: string, action: Action) {
    const { caller, source, projectId, owned, assigned } = access(call);
    const child = assigned();
    if (child && (action === 'delegate' || action === 'wait' || action === 'cancel')) deny();
    const match = child ?? owned().find((row) => row.owner.taskId === taskId);
    if (!match || match.owner.taskId !== taskId) deny();
    const { owner } = match;
    const task = db.delegation(owner);
    if (!task) deny();
    const { peer } = participant(
      options,
      child ? owner.sourceSessionId : owner.targetSessionId,
      projectId,
    );
    const grant = { caller, peer, action };
    const { target } = verify(options, grant, call);
    if (
      (child ? owner.targetGeneration : owner.sourceGeneration) !== caller.generation ||
      (child ? owner.sourceGeneration : owner.targetGeneration) !== target.generation
    )
      deny();
    return { grant, task, owner, source, target, child };
  }
  function list(call: CollaborationCall, raw: unknown = {}) {
    inputs.list.parse(raw);
    const { caller, projectId, assigned } = access(call);
    if (assigned()) deny();
    return store.projectSessionRefs.listSessionIdsByProject(projectId).flatMap((id) => {
      if (id === caller.sessionId) return [];
      try {
        const { peer } = participant(options, id, projectId);
        verify(options, { caller, peer, action: 'list' }, call);
        return [{ ...peer, busy: scheduler.busy(id) }];
      } catch {
        return [];
      }
    });
  }
  async function delegate(call: CollaborationCall, raw: unknown) {
    const { targetSessionId, ...content } = inputs.delegate.parse(raw);
    const { caller, projectId, source, owned, assigned } = access(call);
    if (assigned() || store.get('runs', caller.runId).mode !== 'edit') deny();
    const { peer } = participant(options, targetSessionId, projectId);
    const envelope = {
      ...content,
      projectId,
      taskId: randomUUID(),
      from: source.peer,
      to: peer,
      requestedTools: [],
    };
    const grant = { caller, peer, action: 'delegate' as const, content: envelope };
    verify(options, grant, call);
    const replay = () => {
      const tasks = owned();
      for (const { owner } of tasks) {
        const first = db.inbox(owner, owner.targetSessionId, 0, 1)[0]?.envelope;
        if (first?.messageId !== content.messageId) continue;
        if (!isDeepStrictEqual(first, { ...envelope, taskId: owner.taskId })) deny();
        return receipt(lookup(call, owner.taskId, 'status').task);
      }
      if (tasks.length >= 4) budget();
      const duration = Date.parse(content.deadline) - Date.now();
      if (!(duration > 0 && duration <= 600000)) budget();
      if (scheduler.busy(targetSessionId))
        throw new AppError('COLLABORATION_BUSY', '目标会话正忙。', 409);
    };
    const prior = replay();
    if (prior) return prior;
    const baseline = await approve(options, grant, call);
    const duplicate = replay();
    if (duplicate) return duplicate;
    const owner = store.transaction(() => {
      const { target } = verify(options, grant, call);
      if (scheduler.closed || !isDeepStrictEqual(target, baseline)) deny();
      bindClaude(options, caller.sessionId);
      bindClaude(options, targetSessionId);
      const reserved = db.advanceBinding(targetSessionId, target.generation);
      if (!reserved) deny();
      const key = {
        taskId: envelope.taskId,
        projectId,
        parentRunId: caller.runId,
        sourceSessionId: caller.sessionId,
        sourceGeneration: caller.generation,
        targetSessionId,
        targetGeneration: reserved.generation,
      };
      if (db.createDelegation(key, envelope) !== 'created') deny();
      return key;
    });
    await scheduler.start(owner, grant, { ...baseline, generation: owner.targetGeneration });
    return receipt(lookup(call, owner.taskId, 'status').task);
  }
  async function send(call: CollaborationCall, raw: unknown) {
    const { taskId, ...payload } = inputs.send.parse(raw);
    const { task, owner, grant, source, child } = lookup(call, taskId, 'send');
    if ((task.status !== 'accepted' && task.status !== 'running') || (child && !payload.replyTo))
      deny();
    const content: Envelope = {
      ...payload,
      taskId,
      projectId: owner.projectId,
      from: source.peer,
      to: grant.peer,
      deadline: task.deadline,
      requestedTools: [],
    };
    const replay = () => {
      const inbox = db.inbox(owner, grant.peer.sessionId, 0, 100);
      const existing = inbox.find((row) => row.envelope.messageId === payload.messageId);
      if (existing) {
        if (!isDeepStrictEqual(existing.envelope, content)) deny();
        return { duplicate: true, messageId: payload.messageId };
      }
      if (inbox.length >= 32) budget();
    };
    const prior = replay();
    if (prior) return prior;
    await approve(options, { ...grant, content }, call);
    lookup(call, taskId, 'send');
    const duplicate = replay();
    if (duplicate) return duplicate;
    bindClaude(options, source.peer.sessionId);
    bindClaude(options, grant.peer.sessionId);
    if (db.sendMessage(owner, source.peer.sessionId, content) !== 'created') deny();
    store.event(
      child ? owner.parentRunId : (scheduler.receipt(owner) ?? deny()),
      grant.peer.sessionId,
      'delegation.message',
      { taskId, messageId: payload.messageId },
    );
    return { duplicate: false, messageId: payload.messageId };
  }
  async function result(call: CollaborationCall, raw: unknown) {
    const { taskId, after } = inputs.result.parse(raw);
    const { owner, grant, source } = lookup(call, taskId, 'result');
    const rows = db.inbox(owner, source.peer.sessionId, after, 8);
    for (const { envelope } of rows) await checkFiles(source.path, envelope);
    return store.transaction(() => {
      const { task } = lookup(call, taskId, 'result');
      for (const { envelope, seq, claimedAt } of rows) {
        verify(options, { ...grant, content: envelope }, call);
        if (active(task) && !claimedAt && !db.claimMessage(owner, source.peer.sessionId, seq))
          deny();
      }
      return { ...receipt(task), messages: rows.map(({ seq, envelope }) => ({ seq, envelope })) };
    });
  }
  function status(call: CollaborationCall, raw: unknown) {
    return receipt(lookup(call, inputs.status.parse(raw).taskId, 'status').task);
  }
  async function wait(call: CollaborationCall, raw: unknown) {
    const { taskId, timeoutMs } = inputs.wait.parse(raw);
    const { task, target, grant } = lookup(call, taskId, 'wait');
    if (!active(task)) return { ...receipt(task), timedOut: false };
    options.worktrees.assertUnlocked(target.path);
    const scope = new ResourceScope();
    try {
      const timedOut = await new Promise<boolean>((resolve, reject) => {
        const changed = (event: RunEvent) => {
          if (event.type === 'delegation.changed' && event.payload.taskId === taskId) {
            try {
              if (!active(lookup(call, taskId, 'wait').task)) resolve(false);
            } catch (error) {
              reject(error);
            }
          }
        };
        const signal = AbortSignal.any([lifetime.signal, call.signal]);
        const abort = () => reject(signal.reason);
        signal.throwIfAborted();
        signal.addEventListener('abort', abort, { once: true });
        scope.add(() => signal.removeEventListener('abort', abort));
        store.events.on('event', changed);
        scope.add(() => store.events.off('event', changed));
        scope.setTimeout(() => resolve(true), timeoutMs, { unref: false });
      });
      verify(options, grant, call);
      return { ...receipt(lookup(call, taskId, 'wait').task), timedOut };
    } finally {
      scope.dispose();
    }
  }
  function cancel(call: CollaborationCall, raw: unknown) {
    const { taskId } = inputs.cancel.parse(raw);
    const { task } = lookup(call, taskId, 'cancel');
    if (active(task)) scheduler.stop(taskId);
    return receipt(lookup(call, taskId, 'cancel').task);
  }
  return {
    busy: scheduler.busy,
    assignment: scheduler.assignment,
    stopOwned: scheduler.stopOwned,
    list,
    delegate,
    send,
    status,
    wait,
    result,
    cancel,
    close() {
      lifetime.abort();
      return scheduler.close();
    },
  };
}
