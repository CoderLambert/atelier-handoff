/**
 * @file 将长会话性能夹具装入隔离 SQLite。
 * @implementation 经 Store 分批持久化可重复生成的记录，并用生产会话快照读取路径逐会话核对数量。支持旧库升级与单轮五万条工具基准。
 * @updated 2027-01-02T01:03:00+08:00
 */
import { deepStrictEqual, ok } from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { type createSessionFixture } from '#e2e/session-performance/fixture.js';
import { createGetSessionSnapshot } from '#server/modules/sessions/get-session-snapshot.js';
import { MessageQueue } from '#server/modules/runs/message-queue.js';
import type { Store } from '#server/store.js';

const batchSize = 500;
type FixtureWriter = Pick<Store, 'repos' | 'put' | 'transaction'> & { legacyDb?: Store['db'] };
type Fixture = ReturnType<typeof createSessionFixture>;

async function writeBatches<T>(
  store: FixtureWriter,
  records: Iterable<T>,
  write: (record: T, count: number) => void,
  signal: AbortSignal,
) {
  let count = 0;
  const batch: T[] = [];
  for (const record of records) {
    batch.push(record);
    if (batch.length < batchSize) continue;
    store.transaction(() => {
      for (const item of batch) write(item, ++count);
    });
    batch.length = 0;
    await setImmediate(undefined, { signal });
  }
  if (batch.length) {
    store.transaction(() => {
      for (const item of batch) write(item, ++count);
    });
  }
  return count;
}

export async function persistFixture(store: FixtureWriter, fixture: Fixture, signal: AbortSignal) {
  signal.throwIfAborted();
  store.put('sessions', fixture.session);
  const runs = await writeBatches(store, fixture.runs, (run) => store.put('runs', run), signal);
  const messages = await writeBatches(
    store,
    fixture.messages,
    (message) => store.put('messages', message),
    signal,
  );
  let events = 0;
  const tools = await writeBatches(
    store,
    fixture.tools,
    (tool, count) => {
      store.put('tools', tool);
      if (count % 25 === 0) {
        store.repos.sessionEvents.append(
          tool.runId,
          tool.sessionId,
          'tool.finished',
          tool.startedAt,
          {
            toolCallId: tool.id,
            status: tool.status,
          },
        );
        events++;
      }
    },
    signal,
  );
  const permissions = await writeBatches(
    store,
    fixture.permissions,
    (permission) => store.put('permissions', permission),
    signal,
  );
  const attachments = await writeBatches(
    store,
    fixture.attachments,
    (attachment) => store.put('attachments', attachment),
    signal,
  );
  // v40 fixtures predate v43 role columns. Do not migrate a benchmark before measuring it.
  const legacyInsert = store.legacyDb?.prepare(`INSERT INTO subagents
    (id,run_id,session_id,kind,title,status,summary,started_at,ended_at)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  const subagents = await writeBatches(
    store,
    fixture.subagents,
    (subagent) => {
      if (legacyInsert) {
        const { id, runId, sessionId, kind, title, status, summary, startedAt, endedAt } = subagent;
        if (status !== 'running') ok(endedAt, 'Terminal synthetic subagent must have an end time');
        legacyInsert.run(id, runId, sessionId, kind, title, status, summary, startedAt, endedAt);
        return;
      }
      const started = store.repos.subagents.start({
        ...subagent,
        status: 'running',
        endedAt: null,
        summary: null,
      });
      ok(started, 'Synthetic subagent IDs must be unique');
      if (subagent.status !== 'running') {
        ok(subagent.endedAt, 'Terminal synthetic subagent must have an end time');
        ok(
          store.repos.subagents.finish(
            subagent.id,
            subagent.runId,
            subagent.status,
            subagent.summary,
            subagent.endedAt,
          ),
          'Synthetic subagent terminal state must persist',
        );
      }
    },
    signal,
  );
  return {
    runs,
    messages,
    tools,
    permissions,
    attachments,
    subagents,
    events: Math.min(events, 500),
  };
}

export function openSnapshotReader(store: Store) {
  const queue = new MessageQueue(store);
  const readSnapshot = createGetSessionSnapshot({
    repository: store.sessionSnapshots,
    readTransaction: store.readTransaction,
    boundAgent: () => {
      throw new Error('Synthetic sessions have no agent binding');
    },
    latestAgent: () => {
      throw new Error('Synthetic sessions have no agent binding');
    },
    queue: (id) => queue.snapshot(id),
  });
  return (id: string) => ({ ...readSnapshot(id), canFork: false });
}

export function verifySnapshot(
  snapshot: ReturnType<ReturnType<typeof openSnapshotReader>>,
  expected: Awaited<ReturnType<typeof persistFixture>>,
) {
  deepStrictEqual(
    {
      runs: snapshot.runs.length,
      messages: snapshot.messages.length,
      tools: snapshot.tools.length,
      permissions: snapshot.permissions.length,
      attachments: snapshot.attachments.length,
      subagents: snapshot.subagents.length,
      events: snapshot.events.length,
    },
    expected,
  );
}
