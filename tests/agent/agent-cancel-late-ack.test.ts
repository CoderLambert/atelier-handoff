/**
 * @file 验证运行中插话遇到用户停止和迟到成功回执时的终态与重开恢复。
 * @implementation 以隔离 SQLite 和回环 HTTP 驱动 AgentRunner，仅替换 SDK 连接；对比正常收尾与派发中快照恢复后的确认、待核对和未发送消息。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { createApp } from '#server/app.js';
import { backupWorkspaceDatabase } from '#server/db/maintenance/workspace-backup.js';
import { AgentRunner, MessageQueue } from '#server/modules/runs/index.js';
import {
  ClaudeAgentSdkAdapter,
  type AgentRuntimeConnection,
  type AgentRuntimeStartParams,
} from '#server/modules/runs/sdk/runtime-adapter.js';
import { LATEST_SCHEMA_VERSION, type Store } from '#server/store.js';
import type { SendSessionMessageResult } from '#shared/types.js';

// Keep the production stream consumer. Echo the actual prompt UUIDs, not IDs from the HTTP test.
class DelayedSdk extends ClaudeAgentSdkAdapter {
  private readonly gate = new AbortController();

  releaseResult() {
    this.gate.abort();
  }

  override start({
    prompt,
    sessionId,
    resumeSessionId,
    cwd,
    model,
    abortController,
  }: AgentRuntimeStartParams) {
    const session_id = resumeSessionId ?? sessionId;
    const gate = this.gate.signal;
    const { signal } = abortController;
    return {
      close() {},
      async *[Symbol.asyncIterator](): AsyncGenerator<SDKMessage> {
        const reader = prompt[Symbol.asyncIterator]();
        const aborted = signal.aborted
          ? Promise.resolve()
          : once(signal, 'abort').then(() => undefined);
        const read = async (): Promise<SDKUserMessage | undefined> => {
          const input = await Promise.race([reader.next(), aborted]);
          return input && !input.done ? input.value : undefined;
        };
        const initial = await read();
        if (!initial || !session_id) return;
        yield {
          type: 'system',
          subtype: 'init',
          session_id,
          model,
          tools: [],
          uuid: randomUUID(),
          apiKeySource: 'none',
          claude_code_version: 'fixture',
          cwd,
          mcp_servers: [],
          permissionMode: 'default',
          slash_commands: [],
          output_style: 'default',
          agents: [],
          skills: [],
          plugins: [],
        };
        let last = initial;
        if (!gate.aborted) {
          const confirmed = await read();
          if (!confirmed?.uuid) return;
          yield { ...confirmed, session_id, uuid: confirmed.uuid, isReplay: true };
          const inFlight = await read();
          if (!inFlight?.uuid) return;
          last = inFlight;
          // Simulate a buffered replay and success crossing the user's stop request.
          if (!gate.aborted) await once(gate, 'abort');
          yield { ...inFlight, session_id, uuid: inFlight.uuid, isReplay: true };
        }
        yield {
          type: 'result',
          subtype: 'success',
          session_id,
          uuid: randomUUID(),
          user_message_uuid: last.uuid,
          is_error: false,
          result: 'success',
          num_turns: 1,
          stop_reason: 'end_turn',
          duration_ms: 10,
          duration_api_ms: 5,
          permission_denials: [],
          usage: {
            cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 },
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
            fallback_credit: null,
            inference_geo: '',
            input_tokens: 1,
            iterations: [],
            output_tokens: 1,
            output_tokens_details: { thinking_tokens: 0 },
            server_tool_use: { web_fetch_requests: 0, web_search_requests: 0 },
            service_tier: 'standard',
            speed: 'standard',
          },
          modelUsage: {},
          total_cost_usd: 0,
        };
      },
    } as AgentRuntimeConnection;
  }
}

async function open(data: string, sdk: DelayedSdk) {
  const app = await createApp({
    root: data,
    data,
    runnerFactory: (store, permissions, files) =>
      new AgentRunner(
        store,
        permissions,
        files,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        sdk,
      ),
  });
  try {
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    const address = app.server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    // Keep bootstrap's health probe and catalog lookups on this test's own loopback server.
    app.store.setConfig({ ...app.store.config(), managedGateway: false, gateway: base });
    const { csrfToken } = (await (await fetch(base + '/api/bootstrap')).json()) as {
      csrfToken: string;
    };
    async function post<T = unknown>(path: string, body: unknown, status = 200) {
      const response = await fetch(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Atelier-Token': csrfToken },
        body: JSON.stringify(body),
      });
      const value: unknown = await response.json();
      assert.equal(response.status, status, JSON.stringify(value));
      return value as T;
    }
    return { store: app.store, close: app.close, post };
  } catch (error) {
    await app.close();
    throw error;
  }
}

function assertStopped(store: Store, runId: string) {
  const run = store.get('runs', runId);
  assert.equal(run.status, 'stopped');
  assert.ok(run.endedAt);
  assert.equal(run.error, null);
  const { events } = store.sessionEvents.runHistory(runId);
  assert.deepEqual(
    events.flatMap(({ type, payload }) => {
      if (type === 'run.status_changed' && payload.status === 'stopping')
        return [[type, payload.reason]];
      if (type === 'sdk.result') return [[type, payload.subtype, payload.isError]];
      if (type === 'run.finished') return [[type, payload.status]];
      return [];
    }),
    [
      ['run.status_changed', 'user'],
      ['sdk.result', 'success', false],
      ['run.finished', 'stopped'],
    ],
  );
}

test('stop wins over late replay and success; reopening never replays uncertain delivery', async (t) => {
  const previous = process.env.ATELIER_MODELS_DEV_DISABLED;
  process.env.ATELIER_MODELS_DEV_DISABLED = '1';
  t.after(() => {
    if (previous === undefined) delete process.env.ATELIER_MODELS_DEV_DISABLED;
    else process.env.ATELIER_MODELS_DEV_DISABLED = previous;
  });
  const temp = await mkdtemp(join(tmpdir(), 'atelier-cancel-ack-'));
  const data = join(temp, 'data');
  const snapshot = join(temp, 'in-flight');
  const sdk = new DelayedSdk();
  const sessionId = randomUUID();
  const path = `/api/sessions/${sessionId}`;
  const message = (text: string) => ({ text, mode: 'readonly', idempotencyKey: randomUUID() });
  const initial = message('initial');
  const confirmed = message('confirmed');
  const uncertain = message('in flight');
  const unsent = message('ordinary queued turn');
  const wait = (check: () => void) => t.waitFor(check, { timeout: 5000, interval: 10 });
  let app: Awaited<ReturnType<typeof open>> | undefined;
  try {
    app = await open(data, sdk);
    const { post, store } = app;
    const queue = new MessageQueue(store);
    await post('/api/sessions', { draftId: sessionId, projectId: null }, 201);
    const send = (body: typeof initial) =>
      post<SendSessionMessageResult>(path + '/messages', body, 202);
    const { run } = await send(initial);
    assert.ok(run);
    await wait(() =>
      assert.ok(
        store.get('sessions', sessionId).sdkSessionId,
        store.get('runs', run.id).error ?? 'SDK init',
      ),
    );
    const insert = async (body: typeof initial) => {
      const { queuedMessage } = await send(body);
      assert.ok(queuedMessage);
      assert.equal(queuedMessage.insertion, 'live');
      await post(`${path}/message-queue/${queuedMessage.id}/insert`, {
        runId: run.id,
        mode: 'live',
      });
      return queuedMessage.id;
    };
    const confirmedId = await insert(confirmed);
    await wait(() => assert.equal(queue.pending(sessionId, confirmedId), undefined));
    const uncertainId = await insert(uncertain);
    const { queuedMessage } = await send(unsent);
    assert.ok(queuedMessage);
    assert.equal(store.get('runs', run.id).status, 'running');
    assert.deepEqual(
      queue.snapshot(sessionId).items.map(({ id, delivery }) => [id, delivery]),
      [
        [uncertainId, 'sending'],
        [queuedMessage.id, undefined],
      ],
    );
    await mkdir(snapshot);
    await backupWorkspaceDatabase(
      join(data, 'atelier.sqlite'),
      join(snapshot, 'atelier.sqlite'),
      LATEST_SCHEMA_VERSION,
    );

    const receipt = (db: Store, body: typeof initial) =>
      db.runReceipts.find(`${sessionId}:${body.idempotencyKey}`)?.runId;
    const assertReceipts = (db: Store) => {
      assert.equal(receipt(db, confirmed), run.id);
      assert.equal(receipt(db, uncertain), undefined);
      const { events } = db.sessionEvents.runHistory(run.id);
      assert.deepEqual(
        events.filter((e) => e.type === 'sdk.input_confirmed').map((e) => e.payload.messageId),
        [confirmedId],
      );
      assert.equal(db.get('messages', confirmedId).runId, run.id);
      assert.equal(db.get('messages', uncertainId).runId, run.id);
    };
    const assertDrained = async (db: Store) => {
      await wait(() => {
        const next = receipt(db, unsent);
        assert.ok(next);
        assert.equal(db.get('runs', next).status, 'completed');
      });
      assertReceipts(db);
      assert.deepEqual(
        db
          .list('runs')
          .map((r) => r.prompt)
          .sort(),
        [initial.text, unsent.text].sort(),
      );
      assert.deepEqual(
        db
          .list('messages')
          .filter((m) => m.role === 'user')
          .map((m) => m.text)
          .sort(),
        [initial.text, confirmed.text, uncertain.text, unsent.text].sort(),
      );
      const queue = new MessageQueue(db);
      assert.deepEqual(queue.heads(), []);
      const remaining = queue.snapshot(sessionId).items;
      assert.deepEqual(
        remaining.map(({ id, delivery }) => [id, delivery]),
        [[uncertainId, 'unknown']],
      );
      assert.ok(remaining[0]?.error);
    };
    assertReceipts(store);
    assert.equal(receipt(store, unsent), undefined);
    await post(`/api/runs/${run.id}/stop`, {});
    assert.equal(store.get('runs', run.id).status, 'stopping');
    assert.equal(queue.pending(sessionId, uncertainId)?.delivery, 'sending');
    sdk.releaseResult();
    await wait(() => assert.ok(store.get('runs', run.id).endedAt));
    assertStopped(store, run.id);
    await assertDrained(store);
    await app.close();

    app = await open(data, sdk);
    await app.post(path + '/message-queue/resume', {});
    await assertDrained(app.store);
    assertStopped(app.store, run.id);
    await app.close();

    // No finalizer ran in this copy: recovery itself must distinguish sending from unsent.
    app = await open(snapshot, sdk);
    assert.equal(app.store.get('runs', run.id).status, 'interrupted');
    assertReceipts(app.store);
    assert.equal(receipt(app.store, unsent), undefined);
    assert.deepEqual(new MessageQueue(app.store).heads(), []);
    const recovered = new MessageQueue(app.store).snapshot(sessionId);
    assert.equal(recovered.paused, true);
    assert.deepEqual(
      recovered.items.map(({ id, delivery }) => [id, delivery]),
      [
        [uncertainId, 'unknown'],
        [queuedMessage.id, undefined],
      ],
    );
    await app.post(path + '/message-queue/resume', {});
    await assertDrained(app.store);
  } finally {
    sdk.releaseResult();
    await app?.close();
    await rm(temp, { recursive: true, force: true });
  }
});
