/**
 * @file 验证 Telegram 回复归属与运行终态投影。
 * @implementation 使用临时 SQLite、SDK 帧样本和锁定 SDK 的回环模型覆盖长历史、插话、澄清及重启。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type {
  SDKAssistantMessage,
  SDKPartialAssistantMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { AgentRunner } from '../../server/modules/runs/runner/agent-runner.js';
import { FileRecords } from '../../server/infra/attachments/artifacts.js';
import { readTelegramReply } from '../../server/modules/channels/telegram/reply.js';
import { recoverInterruptedRuntime } from '../../server/modules/runs/recovery.js';
import { createStoredTranscriptLedger } from '../../server/modules/runs/run-transcript-ledger.js';
import { PermissionService } from '../../server/infra/agent/permissions.js';
import { Store } from '../../server/store.js';
import { emptyDraft, now, type RunStatus } from '../../shared/types.js';
import { sendModelReply, type FixtureTool } from '../fixtures/subagent-gateway.js';

const model = 'telegram-reply-fixture';

async function withStore(work: (store: Store, directory: string) => void | Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'atelier-telegram-reply-'));
  const store = new Store(join(directory, 'data'));
  try {
    await work(store, directory);
  } finally {
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
}

function startFixture(store: Store, projectPath: string, gateway = 'http://127.0.0.1:1') {
  const at = now();
  const project = store.put('projects', {
    id: randomUUID(),
    name: 'Fixture',
    path: projectPath,
    branch: '',
    available: true,
    createdAt: at,
  });
  const session = store.put('sessions', {
    id: randomUUID(),
    projectId: project.id,
    title: 'Fixture',
    status: 'active',
    sdkSessionId: null,
    draft: emptyDraft(),
    createdAt: at,
    updatedAt: at,
  });
  const run = store.put('runs', {
    id: randomUUID(),
    projectId: project.id,
    sessionId: session.id,
    channelRouteRevision: randomUUID(),
    prompt: 'Telegram prompt A',
    mode: 'readonly',
    status: 'queued',
    createdAt: at,
    startedAt: null,
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: { gateway, model, limitExecution: true, maxTurns: 8, timeoutMs: 20_000 },
  });
  const promptId = randomUUID();
  const input = store.put('messages', {
    id: promptId,
    runId: run.id,
    sessionId: session.id,
    role: 'user',
    text: run.prompt,
    createdAt: at,
  });
  return { run, input, promptId };
}

test('the Run determines status, not SSE, and legacy or inconsistent reply records fail closed', async () => {
  await withStore((store, directory) => {
    const { run, input } = startFixture(store, directory);
    const reply = { inputMessageId: input.id, text: 'reply A' };
    store.put('messages', {
      ...input,
      id: randomUUID(),
      role: 'assistant',
      text: 'Legacy local answer',
    });
    store.event(run.id, run.sessionId, 'run.finished', { status: 'completed' });
    for (const status of ['queued', 'running', 'awaiting_permission', 'stopping'] as const) {
      store.update('runs', run.id, { status, telegramReply: reply });
      assert.deepEqual(readTelegramReply(store, run.id), {
        status,
        reason: null,
        text: '',
        textKnown: false,
      });
    }
    for (const status of ['completed', 'failed', 'stopped', 'interrupted'] satisfies RunStatus[]) {
      const reason = status === 'completed' ? null : `runtime ${status}`;
      store.update('runs', run.id, { status, reason, telegramReply: undefined });
      assert.deepEqual(readTelegramReply(store, run.id), {
        status,
        reason,
        text: '',
        textKnown: false,
      });
      store.update('runs', run.id, { telegramReply: { ...reply, text: '' } });
      assert.deepEqual(readTelegramReply(store, run.id), {
        status,
        reason,
        text: '',
        textKnown: true,
      });
    }
    const unknown = {
      status: 'interrupted',
      reason: 'runtime interrupted',
      text: '',
      textKnown: false,
    };
    store.update('runs', run.id, { telegramReply: reply });
    for (const changes of [
      { role: 'assistant' } as const,
      { sessionId: 'other' },
      { runId: 'other' },
    ]) {
      store.put('messages', { ...input, ...changes });
      assert.deepEqual(readTelegramReply(store, run.id), unknown);
    }
    store.delete('messages', input.id);
    assert.deepEqual(readTelegramReply(store, run.id), unknown);
    store.update('runs', run.id, { channelRouteRevision: undefined });
    assert.equal(readTelegramReply(store, run.id), null);
    assert.equal(readTelegramReply(store, randomUUID()), null);
  });
});

test('a runtime recovery without an attributed capture returns interrupted and no text', async () => {
  await withStore((store, directory) => {
    const { run, input } = startFixture(store, directory);
    store.put('messages', { ...input, id: randomUUID(), role: 'assistant', text: 'Local partial' });
    store.update('runs', run.id, { status: 'running' });
    recoverInterruptedRuntime(store);
    const recovered = store.get('runs', run.id);
    assert.equal(recovered.status, 'interrupted');
    assert.ok(recovered.reason);
    assert.deepEqual(readTelegramReply(store, run.id), {
      status: 'interrupted',
      reason: recovered.reason,
      text: '',
      textKnown: false,
    });
  });
});

function modelMessage(id: string, text: string): SDKAssistantMessage['message'] {
  return {
    id,
    role: 'assistant',
    type: 'message',
    model,
    content: text ? [{ type: 'text', text, citations: null }] : [],
    container: null,
    context_management: null,
    diagnostics: null,
    stop_details: null,
    stop_reason: null,
    stop_sequence: null,
    usage: {
      cache_creation: null,
      cache_creation_input_tokens: null,
      cache_read_input_tokens: null,
      fallback_credit: null,
      inference_geo: null,
      input_tokens: 0,
      iterations: null,
      output_tokens: 0,
      output_tokens_details: null,
      server_tool_use: null,
      service_tier: null,
      speed: null,
    },
  };
}

test('exact SDK attribution survives mixed and delayed frames without changing the desktop transcript', async () => {
  await withStore((store, directory) => {
    const { run, input } = startFixture(store, directory);
    const ledger = createStoredTranscriptLedger(store, run);
    const putAssistant = () =>
      store.put('messages', { ...input, id: randomUUID(), role: 'assistant', text: '' }).id;
    let assistant = ledger.initialize(input.id, putAssistant);
    const client = randomUUID();
    const envelope = () => ({ uuid: randomUUID(), session_id: client, parent_tool_use_id: null });
    type Stamp = Pick<SDKAssistantMessage, 'user_message_uuid' | 'user_message_uuids'>;
    const said = (id: string, text: string, stamp: Stamp = {}) =>
      ledger.acceptAssistant(
        {
          ...envelope(),
          ...stamp,
          type: 'assistant',
          message: modelMessage(id, text),
        },
        assistant,
        (id) => id,
      );
    const stream = (event: SDKPartialAssistantMessage['event'], stamp: Stamp = {}) =>
      ledger.acceptStream(
        {
          ...envelope(),
          ...stamp,
          type: 'stream_event',
          event,
        },
        assistant,
        (id) => id,
      );
    const original = { user_message_uuid: input.id, user_message_uuids: [input.id] };
    stream({ type: 'message_start', message: modelMessage('opening', '') }, original);
    stream({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: 'opening A' },
    });
    said('opening', 'opening A');
    stream({ type: 'message_stop' });
    ledger.recordQuestion(putAssistant(), 'Question from A?');
    const insertionId = randomUUID();
    assistant = ledger.recordUserInput(insertionId, (transcriptOrder) => {
      store.put('messages', {
        ...input,
        id: insertionId,
        text: 'Desktop prompt B',
        transcriptOrder,
      });
      return putAssistant();
    });
    const opening = said('unconfirmed', 'Unstamped after insertion');
    assert.notEqual(opening, assistant, 'the existing desktop owner fallback still applies');
    said('late', 'late A', original);
    stream({ type: 'message_start', message: modelMessage('late-bound', '') });
    stream({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: 'late bind A' },
    });
    said('late-bound', 'late bind A', original);
    stream({ type: 'message_stop' });
    const mixed = { user_message_uuid: insertionId, user_message_uuids: [input.id, insertionId] };
    said('mixed', 'Mixed answer', mixed);
    stream({ type: 'message_start', message: modelMessage('rebound', '') }, original);
    stream({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: 'Initially A' },
    });
    said('rebound', 'Now mixed', mixed);
    stream({ type: 'message_stop' });
    ledger.acknowledgeInput(insertionId);
    said('desktop', 'Desktop reply B', { user_message_uuid: insertionId });
    ledger.recordQuestion(putAssistant(), 'Question from B?');
    store.transaction(() =>
      store.update('runs', run.id, {
        ...ledger.finalizeRun(undefined),
        status: 'completed',
        endedAt: now(),
      }),
    );
    assert.deepEqual(readTelegramReply(store, run.id), {
      status: 'completed',
      reason: null,
      text: 'opening A\n\nQuestion from A?\n\nlate A\n\nlate bind A',
      textKnown: true,
    });
    assert.ok(store.list('messages').some(({ text }) => text === 'Question from B?'));
    assert.ok(store.get('messages', assistant).text.includes('Desktop reply B'));
  });
});

test('terminal result fallback requires exclusive SDK input evidence', async () => {
  await withStore((store, directory) => {
    function capture(stamp: 'exact' | 'mixed' | 'absent' | 'empty') {
      const { run, input } = startFixture(store, join(directory, stamp));
      const ledger = createStoredTranscriptLedger(store, run);
      ledger.initialize(input.id, () => randomUUID());
      store.update('runs', run.id, {
        status: 'completed',
        ...ledger.finalizeRun({
          subtype: 'success',
          is_error: false,
          result: stamp === 'empty' ? '' : 'Result-only reply',
          ...(stamp !== 'absent' && {
            user_message_uuid: input.id,
            user_message_uuids: stamp === 'mixed' ? [randomUUID(), input.id] : [input.id],
          }),
        }),
      });
      return readTelegramReply(store, run.id);
    }
    const unknown = { status: 'completed', reason: null, text: '', textKnown: false };
    assert.deepEqual(capture('exact'), { ...unknown, text: 'Result-only reply', textKnown: true });
    assert.deepEqual(capture('empty'), { ...unknown, textKnown: true });
    assert.deepEqual(capture('mixed'), unknown);
    assert.deepEqual(capture('absent'), unknown);
  });
});

test('real locked SDK: the Telegram question remains visible; a desktop insertion does not join the reply', async () => {
  await withStore(async (store, directory) => {
    const project = join(directory, 'project');
    await mkdir(project);
    const runner = new AgentRunner(store, new PermissionService(store), new FileRecords(store));
    const requests: string[] = [];
    const errors: unknown[] = [];
    const question = 'Which option should I use?';
    let insert: () => Promise<void> | void = () => assert.fail('fixture not ready');
    const gateway = createServer(async (request, response) => {
      try {
        let body = '';
        for await (const chunk of request) body += String(chunk);
        requests.push(body);
        const index = requests.length;
        const clarification: FixtureTool = {
          name: 'mcp__atelier__request_clarification',
          id: 'toolu_telegram_question',
          input: { question },
        };
        if (index === 1) sendModelReply(response, model, ['I need a decision.', clarification]);
        else if (index === 2) {
          await insert();
          sendModelReply(response, model, 'Waiting for a decision.');
        } else if (index === 3) sendModelReply(response, model, 'DESKTOP_ONLY');
        else assert.fail('unexpected model request');
      } catch (error) {
        errors.push(error);
        response.writeHead(400).end();
      }
    });
    const token = process.env.ATELIER_GATEWAY_TOKEN;
    process.env.ATELIER_GATEWAY_TOKEN = 'synthetic-telegram-reply-test';
    try {
      await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
      const address = gateway.address();
      assert.ok(address && typeof address === 'object');
      const { run, input, promptId } = startFixture(
        store,
        project,
        `http://127.0.0.1:${address.port}`,
      );
      // Place the answer outside a 200-message window on the same session.
      store.transaction(() => {
        for (let i = 0; i < 225; i++)
          store.put('messages', {
            ...input,
            id: randomUUID(),
            runId: 'historical-run',
            text: `History ${i}`,
          });
      });
      insert = () =>
        runner.insert(run.id, {
          id: randomUUID(),
          text: 'DESKTOP_INPUT',
          priority: 'next',
          dispatched() {},
          confirmed() {},
          released() {},
        });
      await runner.start(run, run.prompt, [], [], undefined, undefined, promptId);
      assert.deepEqual(errors, []);
      assert.equal(requests.length, 3);
      assert.ok(requests[2]?.includes('DESKTOP_INPUT'));
      const messages = store.list('messages').filter(({ runId }) => runId === run.id);
      assert.ok(messages.some(({ text }) => text === question));
      assert.ok(messages.some(({ text }) => text === 'DESKTOP_ONLY'));
      const terminal = store.get('runs', run.id);
      assert.equal(terminal.status, 'completed', terminal.reason ?? undefined);
      const reopened = new Store(store.directory);
      try {
        assert.deepEqual(readTelegramReply(reopened, run.id), {
          status: 'completed',
          reason: null,
          text: 'I need a decision.\n\nWhich option should I use?',
          textKnown: true,
        });
      } finally {
        reopened.close();
      }
    } finally {
      await runner.shutdown();
      if (token === undefined) delete process.env.ATELIER_GATEWAY_TOKEN;
      else process.env.ATELIER_GATEWAY_TOKEN = token;
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
    }
  });
});
