/**
 * @file 验证固定工作流 Gemini 客户端的会话及传输契约。
 * @implementation 用受控传输覆盖轮次归属、取消、续等、提交回执遗失及回复完整性。
 * @updated 2027-01-01T23:49:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import {
  cloudTurnActionRequestSchema,
  cloudTurnFollowUpRequestSchema,
  cloudTurnStartRequestSchema,
  cloudTurnStatusRequestSchema,
  type CloudTurn,
} from '#shared/desktop/cloud-sessions.js';
import {
  GeminiClient,
  builtinGeminiTransport,
  type GeminiTransport,
} from '#server/modules/cloud-sessions/gemini-client.js';

function fixture() {
  const submissions: Array<Parameters<GeminiTransport['submit']>[0]> = [];
  const stops: string[] = [];
  const turns = new Map<string, CloudTurn>();
  const lookup = (turnId: string) => {
    const turn = turns.get(turnId);
    assert.ok(turn);
    return turn;
  };
  const transport: GeminiTransport = {
    async submit(input) {
      submissions.push(input);
      const turn: CloudTurn = {
        turnId: `turn-${submissions.length}`,
        requestId: input.requestId,
        branchName: input.branchName,
        turnCount: input.turnId ? lookup(input.turnId).turnCount + 1 : 1,
        status: 'waiting',
      };
      turns.set(turn.turnId, turn);
      return turn;
    },
    async read(turnId) {
      return lookup(turnId);
    },
    async stop(turnId) {
      stops.push(turnId);
      return Object.assign(lookup(turnId), { status: 'stopped' });
    },
    async recheck(turnId) {
      return Object.assign(lookup(turnId), { status: 'waiting' });
    },
  };
  return { transport, submissions, stops, lookup };
}

test('retains the last turn ID inside the client and isolates sessions', async () => {
  const { transport, submissions, lookup } = fixture();
  const client = new GeminiClient(transport);
  const session = client.createSession('workflow');
  assert.equal(client.continueSession(session.id), session);
  assert.equal(client.continueSession(session), session);
  assert.throws(() => new GeminiClient(transport).continueSession(session), {
    code: 'GEMINI_SESSION_NOT_FOUND',
  });
  const first = await session.send('first');
  await assert.rejects(session.send('duplicate'), { code: 'GEMINI_TURN_NOT_READY' });
  Object.assign(lookup(first.turnId), { status: 'completed', replyText: 'first reply' });
  assert.equal(await session.waitForReply(), 'first reply');

  const second = await session.send('second');
  const other = await client.createSession('isolated').send('other');
  assert.equal(submissions[1]?.turnId, first.turnId);
  assert.equal(submissions[2]?.turnId, undefined);
  assert.equal(second.turnCount, 2);
  assert.equal(other.turnCount, 1);
  first.turnId = 'foreign';
  assert.deepEqual(
    session.getHistory().map((turn) => turn.turnId),
    ['turn-1', 'turn-2'],
  );
});

test('rejects concurrent operations and resumes the same turn after timeout', async () => {
  const { transport, submissions, lookup } = fixture();
  const session = new GeminiClient(transport, { pollMs: 5, timeoutMs: 40 }).createSession();
  const awaiting = session.ask('long reply');
  await assert.rejects(session.ask('overlapping ask'), { code: 'GEMINI_SESSION_BUSY' });
  await assert.rejects(awaiting, { name: 'TimeoutError' });
  await assert.rejects(session.send('duplicate'), { code: 'GEMINI_TURN_NOT_READY' });
  Object.assign(lookup('turn-1'), { status: 'completed', replyText: 'finished' });
  assert.equal(await session.waitForReply(), 'finished');
  assert.equal(submissions.length, 1);
});

test('abort pauses local waiting and explicit cancel stops the original turn', async () => {
  const { transport, submissions, stops } = fixture();
  const client = new GeminiClient(transport);
  const session = client.createSession();
  const sent = await session.send('long reply');
  const controller = new AbortController();
  const waiting = session.waitForReply(controller.signal);
  controller.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  assert.deepEqual(stops, []);
  const waitingAgain = session.waitForReply();
  await Promise.all([assert.rejects(waitingAgain, { name: 'AbortError' }), session.cancel()]);
  assert.deepEqual(stops, [sent.turnId]);
  assert.equal(submissions.length, 1);
  assert.equal(session.getHistory()[0]?.status, 'stopped');
  await session.close();
  assert.throws(() => client.continueSession(session.id), { code: 'GEMINI_SESSION_NOT_FOUND' });
  await assert.rejects(session.send('closed'), { code: 'GEMINI_SESSION_CLOSED' });
  assert.deepEqual(stops, [sent.turnId]);
});

test('uncertain turns must be explicitly rechecked and a truncated JSON reply is rejected', async () => {
  const { transport, submissions, lookup } = fixture();
  const session = new GeminiClient(transport).createSession();
  const sent = await session.send('uncertain work');
  Object.assign(lookup(sent.turnId), { status: 'uncertain' });
  await assert.rejects(session.waitForReply(), { code: 'GEMINI_TURN_INCOMPLETE' });
  await assert.rejects(session.send('duplicate'), { code: 'GEMINI_TURN_NOT_READY' });
  assert.equal((await session.recheck()).turnId, sent.turnId);
  Object.assign(lookup(sent.turnId), {
    status: 'completed',
    replyText: '{"value":1}',
    replyTruncated: true,
  });
  await assert.rejects(session.waitForReply(), { code: 'GEMINI_REPLY_TRUNCATED' });
  assert.equal(submissions.length, 1);
});

test('askJSON decodes a whole fenced document and validates the output schema', async () => {
  const { transport } = fixture();
  let replyText = '```json\n{"value":1}\n```';
  const wrapped: GeminiTransport = {
    ...transport,
    async submit(input, signal) {
      const turn = await transport.submit(input, signal);
      return { ...turn, status: 'completed', replyText };
    },
  };
  const session = new GeminiClient(wrapped).createSession();
  const schema = z.object({ value: z.number() });
  assert.deepEqual(await session.askJSON('valid JSON', schema), { value: 1 });
  replyText = '{"value":"wrong type"}';
  await assert.rejects(session.askJSON('invalid data', schema), z.ZodError);
  replyText = 'Here is your JSON: {"value":1}';
  await assert.rejects(session.askJSON('prose', schema), SyntaxError);
});

test('built-in transport recovers a lost receipt by request ID without another write', async () => {
  const { transport } = fixture();
  const operations: string[] = [];
  let current: CloudTurn | undefined;
  const projectId = randomUUID();
  const builtIn = builtinGeminiTransport(projectId, async (path, payload) => {
    assert.ok(path.startsWith('/api/cloud-sessions/turns/'));
    operations.push(path);
    if (path.endsWith('/start')) {
      const start = cloudTurnStartRequestSchema.parse(payload);
      current = await transport.submit(start);
      throw new Error('connection lost after submission');
    }
    if (path.endsWith('/status')) {
      assert.equal(cloudTurnStatusRequestSchema.parse(payload).projectId, projectId);
      return {
        turns: [
          { ...current, turnId: 'foreign', requestId: 'foreign' },
          { ...current, status: 'completed', replyText: 'recovered' },
        ],
      };
    }
    if (path.endsWith('/follow-up')) {
      const followUp = cloudTurnFollowUpRequestSchema.parse(payload);
      assert.equal(followUp.turnId, current?.turnId);
      current = await transport.submit({ ...followUp, branchName: 'Gemini' });
      return { turn: current };
    }
    const action = cloudTurnActionRequestSchema.parse(payload);
    assert.equal(action.turnId, current?.turnId);
    return { turn: await transport.stop(action.turnId) };
  });
  const session = new GeminiClient(builtIn).createSession();
  await assert.rejects(session.ask('once'), /connection lost/);
  await assert.rejects(session.send('duplicate'), { code: 'GEMINI_TURN_NOT_READY' });
  assert.equal(await session.waitForReply(), 'recovered');
  await session.send('follow-up');
  await session.cancel();
  assert.deepEqual(
    operations.map((path) => path.split('/').at(-1)),
    ['start', 'status', 'follow-up', 'stop'],
  );
});

test('a response for another request never becomes the current turn', async () => {
  const { transport, submissions } = fixture();
  const session = new GeminiClient({
    ...transport,
    async submit(input, signal) {
      return { ...(await transport.submit(input, signal)), requestId: 'foreign' };
    },
  }).createSession();
  await assert.rejects(session.send('once'), { code: 'GEMINI_TURN_MISMATCH' });
  await assert.rejects(session.waitForReply(), { code: 'GEMINI_SUBMISSION_UNCERTAIN' });
  await assert.rejects(session.send('duplicate'), { code: 'GEMINI_TURN_NOT_READY' });
  assert.deepEqual(session.getHistory(), []);
  assert.equal(submissions.length, 1);
});
