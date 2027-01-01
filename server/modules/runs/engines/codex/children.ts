/**
 * @file 关联当前 Codex 父轮的直接子任务，核验单项中断。
 * @implementation 仅由成对父项建立关系，子轮消息须匹配 rootTurnId。中断前核查直接来源及活动轮次，回执后核对同一轮中断终态。
 * @updated 2027-01-01T20:35:00+08:00
 */
import { z } from 'zod';
import { stripVTControlCharacters } from 'node:util';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { subagentStateSchema } from '#shared/sessions/interop/events.js';
import { nativeId, turn, type Transport } from './types.js';

type Event = z.infer<typeof subagentStateSchema>;
type Action = Event['action'];
type Status = Event['status'];
const childTurn = turn.extend({ rootTurnId: nativeId });
const notification = z.object({
  turn: childTurn.extend({ items: z.array(z.unknown()).optional() }),
});
const reply = z.object({ type: z.literal('agentMessage'), text: z.string() });
const activity = z.object({
  type: z.literal('subAgentActivity'),
  id: nativeId,
  agentThreadId: nativeId,
  agentPath: z.string().regex(/^\/root\/[a-z0-9_]+$/u),
  kind: z.enum(['started', 'interacted', 'completed', 'interrupted']),
});
const collab = z.object({
  type: z.literal('collabAgentToolCall'),
  id: nativeId,
  tool: subagentStateSchema.shape.action,
  senderThreadId: nativeId,
  receiverThreadIds: z.array(nativeId).max(256),
  status: z.enum(['inProgress', 'completed', 'failed', 'interrupted']),
  agentsStates: z.record(
    nativeId,
    z.object({ status: subagentStateSchema.shape.status, message: z.string().nullish() }),
  ),
});
const parentItem = z.discriminatedUnion('type', [activity, collab]);
const ownership = z.object({
  thread: z.object({
    id: nativeId,
    parentThreadId: nativeId,
    threadSource: z.literal('subagent'),
    cwd: z.string(),
    status: z.object({ type: z.literal('active') }),
    source: z.object({
      subAgent: z.object({
        thread_spawn: z.object({ parent_thread_id: nativeId, depth: z.literal(1) }),
      }),
    }),
  }),
});
const page = z.object({ data: z.array(childTurn).length(1) });
type Cycle = {
  itemId: string;
  action: Action;
  threadId: string;
  status?: Status;
  turnId?: string;
  stopping?: boolean;
  observedInterrupt?: boolean;
};
function ended(cycle: Cycle) {
  return cycle.status !== undefined && cycle.status !== 'pendingInit' && cycle.status !== 'running';
}
function inactive(): never {
  throw new Error('inactive_child');
}
export function createChildren(
  transport: Pick<Transport, 'request'>,
  parent: string,
  rootTurn: string,
  cwd: string,
  emit: (event: Event) => void,
  live: () => boolean,
) {
  const children = new Map<string, Cycle>();
  const seen = new Set<string>();
  const starts = new Map<
    string,
    { initial: z.infer<typeof parentItem>; targets: Map<string, Cycle | undefined> }
  >();
  function update(child: Cycle, status: Status, message?: string | null) {
    if (ended(child) || child.status === status || (status === 'pendingInit' && child.status))
      return;
    child.status = status;
    const text = message
      ? redactSecrets(stripVTControlCharacters(message), 'checkpoint').slice(0, 2000)
      : '';
    emit({
      type: 'subagent.state',
      threadId: child.threadId,
      itemId: child.itemId,
      action: child.action,
      status,
      ...(text && { message: text }),
    });
  }
  function register(threadId: string, itemId: string, action: Action) {
    if (threadId === parent || (children.size >= 256 && !children.has(threadId))) return;
    const prior = children.get(threadId);
    if (prior && !ended(prior)) return prior;
    if (prior && action === 'spawnAgent') return;
    const cycle: Cycle = { threadId, itemId, action };
    children.set(threadId, cycle);
    return cycle;
  }
  function parentEvent(method: string, raw: unknown) {
    const result = parentItem.safeParse(raw);
    if (!result.success) return;
    const item = result.data;
    if (method === 'item/started') {
      if (starts.size < 256) {
        const targets = new Map<string, Cycle | undefined>();
        const ids =
          item.type === 'subAgentActivity' ? [item.agentThreadId] : item.receiverThreadIds;
        for (const id of ids) targets.set(id, children.get(id));
        starts.set(item.id, { initial: item, targets });
      }
      return;
    }
    const start = starts.get(item.id);
    if (!start) return;
    const { initial, targets } = start;
    starts.delete(item.id);
    if (item.type === 'subAgentActivity') {
      if (
        initial.type !== item.type ||
        initial.agentThreadId !== item.agentThreadId ||
        initial.agentPath !== item.agentPath ||
        initial.kind !== item.kind
      )
        return;
      const id = item.agentThreadId;
      if (targets.get(id) !== children.get(id)) return;
      if (item.kind === 'started') {
        const child = register(id, item.id, 'spawnAgent');
        if (child) update(child, 'pendingInit');
      } else if (item.kind === 'interacted') {
        // send_message can target an idle child. Only a new child turn proves it ran.
        register(id, item.id, 'followupTask');
      } else {
        const child = children.get(id);
        if (!child?.turnId || ended(child)) return;
        if (item.kind === 'completed' && item.id === 'subagent-completed-' + child.turnId)
          update(child, 'completed');
        if (item.kind === 'interrupted' && item.id === 'subagent-interrupted-' + child.turnId)
          update(child, 'interrupted');
      }
      return;
    }
    if (
      initial.type !== item.type ||
      initial.tool !== item.tool ||
      initial.senderThreadId !== parent ||
      item.senderThreadId !== parent ||
      initial.status !== 'inProgress' ||
      item.status !== 'completed'
    )
      return;
    if (item.tool === 'spawnAgent' && item.receiverThreadIds.length !== 1) return;
    for (const id of new Set(item.receiverThreadIds)) {
      if (!targets.has(id) && (item.tool !== 'spawnAgent' || targets.size)) continue;
      const state = Object.hasOwn(item.agentsStates, id) ? item.agentsStates[id] : undefined;
      let child = children.get(id);
      if (child !== targets.get(id)) continue;
      if (!child && item.tool !== 'spawnAgent') continue;
      if (
        item.tool === 'spawnAgent' ||
        item.tool === 'resumeAgent' ||
        (['followupTask', 'sendInput', 'sendMessage'].includes(item.tool) &&
          state?.status === 'running')
      ) {
        child = register(id, item.id, item.tool);
      }
      if (!child || ended(child)) continue;
      if (state) update(child, state.status, state.message);
      else if (item.tool === 'spawnAgent') update(child, 'pendingInit');
    }
  }
  function childEvent(threadId: string, method: string, params: unknown) {
    if (method !== 'turn/started' && method !== 'turn/completed') return;
    const child = children.get(threadId);
    if (!child || ended(child)) return;
    const parsed = notification.safeParse(params);
    if (!parsed.success) return;
    const event = parsed.data.turn;
    if (event.rootTurnId !== rootTurn || event.id === rootTurn) return;
    if (method === 'turn/started') {
      if (event.status !== 'inProgress' || child.turnId || seen.has(event.id) || seen.size >= 4096)
        return;
      seen.add(event.id);
      child.turnId = event.id;
      update(child, 'running');
    } else if (event.id === child.turnId && event.status !== 'inProgress') {
      child.observedInterrupt = event.status === 'interrupted';
      const final = event.items?.findLast((item) => reply.safeParse(item).success);
      update(
        child,
        event.status === 'failed' ? 'errored' : event.status,
        event.status === 'completed' && final ? reply.parse(final).text : undefined,
      );
    }
  }
  async function latest(threadId: string) {
    const [value] = page.parse(
      await transport.request(
        'thread/turns/list',
        { threadId, limit: 1, sortDirection: 'desc', itemsView: 'notLoaded' },
        z.unknown(),
      ),
    ).data;
    if (!value || value.rootTurnId !== rootTurn || value.id === rootTurn) inactive();
    return value;
  }
  async function stopChild(threadId: string, itemId: string) {
    const child = children.get(threadId);
    if (
      !live() ||
      threadId === parent ||
      !child ||
      child.itemId !== itemId ||
      child.stopping ||
      child.status !== 'running' ||
      !child.turnId
    )
      inactive();
    child.stopping = true;
    try {
      const { thread } = ownership.parse(
        await transport.request('thread/read', { threadId, includeTurns: false }, z.unknown()),
      );
      if (
        thread.id !== threadId ||
        thread.parentThreadId !== parent ||
        thread.source.subAgent.thread_spawn.parent_thread_id !== parent ||
        thread.cwd !== cwd ||
        !live() ||
        ended(child)
      )
        inactive();
      const current = await latest(threadId);
      if (
        !live() ||
        ended(child) ||
        children.get(threadId) !== child ||
        current.status !== 'inProgress' ||
        current.id !== child.turnId
      )
        inactive();
      await transport.request(
        'turn/interrupt',
        { threadId, turnId: current.id },
        z.strictObject({}),
      );
      if (child.observedInterrupt && children.get(threadId) === child) return;
      if (!live() || ended(child) || children.get(threadId) !== child) inactive();
      const after = await latest(threadId);
      if (
        !live() ||
        (ended(child) && !child.observedInterrupt) ||
        after.id !== current.id ||
        after.status !== 'interrupted' ||
        children.get(threadId) !== child
      )
        inactive();
      update(child, 'interrupted');
    } finally {
      child.stopping = false;
    }
  }
  return { parentEvent, childEvent, stopChild };
}
