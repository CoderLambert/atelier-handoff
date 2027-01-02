/**
 * @file 验证 commit-planner、commit-suggestion 与 script-generator 的流式 SSE + 空闲超时行为。
 * @implementation 使用本地回环 SSE 网关模拟慢速持续输出、静默挂死与调用方主动取消，确保三处 utility 调用不再在长流中被墙钟误杀且能及时中止僵死连接。
 * @updated 2026-12-29T19:45:00-08:00
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { AppError } from '../../shared/errors.js';
import type { AppConfig } from '../../shared/types.js';
import { suggestCommitPlan, type CommitPlanUnit } from '../../server/modules/git/commit-planner.js';
import {
  commitSuggestionLimits,
  suggestCommitMessage,
} from '../../server/modules/git/commit-suggestion.js';
import {
  generateScheduleScriptDraft,
  scriptGeneratorLimits,
} from '../../server/modules/schedules/script-generator.js';

function sseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

async function writeSlowSseText(
  res: ServerResponse,
  chunks: readonly string[],
  intervalMs: number,
) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.write(
    sseEvent('message_start', {
      type: 'message_start',
      message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], usage: {} },
    }),
  );
  res.write(
    sseEvent('content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'text', text: '' },
    }),
  );
  for (const chunk of chunks) {
    await new Promise<void>((resolve) => setTimeout(resolve, intervalMs));
    if (res.destroyed || res.writableEnded) return;
    res.write(
      sseEvent('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: chunk },
      }),
    );
  }
  if (res.destroyed || res.writableEnded) return;
  res.write(sseEvent('content_block_stop', { type: 'content_block_stop', index: 0 }));
  res.write(
    sseEvent('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn' },
      usage: { output_tokens: 12 },
    }),
  );
  res.write(sseEvent('message_stop', { type: 'message_stop' }));
  res.end();
}

async function withLoopbackServer(
  handler: (req: IncomingMessage, res: ServerResponse, body: Record<string, unknown>) => void,
  run: (origin: string) => Promise<void>,
) {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const parsed = chunks.length
      ? (JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>)
      : {};
    handler(req, res, parsed);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function makeConfig(origin: string): AppConfig {
  return {
    gateway: origin,
    model: 'claude-sonnet-4-5',
    maxTurns: 1,
    timeoutMs: 30_000,
  };
}

const sampleUnits: CommitPlanUnit[] = [
  {
    id: 'u1',
    path: 'src/a.ts',
    layer: 'staged',
    description: 'add feature a',
    diff: '+export const a = 1;',
  },
];

const sampleDraft = {
  version: '1',
  branch: 'main',
  suggestion: null,
  fileCount: 1,
  added: 4,
  removed: 0,
  partial: false,
  files: [{ path: 'src/a.ts', added: 4, removed: 0 }],
};

test('suggestCommitPlan succeeds on slow streaming SSE beyond idle timeout and aborts when stalled', async () => {
  const seenStreams: unknown[] = [];
  const planJson = JSON.stringify({
    groups: [{ title: 'feat: add a', body: '', unitIds: ['u1'] }],
    unassignedUnitIds: [],
  });
  const pieces = [
    planJson.slice(0, 15),
    planJson.slice(15, 35),
    planJson.slice(35, 55),
    planJson.slice(55),
  ];

  await withLoopbackServer(
    (_req, res, body) => {
      seenStreams.push(body.stream);
      void writeSlowSseText(res, pieces, 90);
    },
    async (origin) => {
      // Total stream ~360ms > timeoutMs 250ms, but each chunk arrives in 90ms.
      const result = await suggestCommitPlan(
        makeConfig(origin),
        'en',
        sampleUnits,
        AbortSignal.timeout(5000),
        { timeoutMs: 250, totalTimeoutMs: 3000 },
      );
      assert.equal(seenStreams[0], true);
      assert.equal(result.status, 'ready');
      if (result.status !== 'ready') return;
      assert.equal(result.groups[0]?.title, 'feat: add a');
    },
  );

  await withLoopbackServer(
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(sseEvent('ping', { type: 'ping' }));
      // Stay silent until idle timeout fires.
    },
    async (origin) => {
      const result = await suggestCommitPlan(
        makeConfig(origin),
        'en',
        sampleUnits,
        AbortSignal.timeout(5000),
        { timeoutMs: 100, totalTimeoutMs: 3000 },
      );
      assert.equal(result.status, 'manual');
      if (result.status === 'manual') assert.equal(result.reason, 'timeout');
    },
  );
});

test('suggestCommitMessage succeeds on slow SSE, returns null on idle stall, and propagates caller abort', async (t) => {
  const writable = commitSuggestionLimits as { idleTimeoutMs: number; totalTimeoutMs: number };
  const origIdle = writable.idleTimeoutMs;
  const origTotal = writable.totalTimeoutMs;
  t.after(() => {
    writable.idleTimeoutMs = origIdle;
    writable.totalTimeoutMs = origTotal;
  });
  writable.idleTimeoutMs = 250;
  writable.totalTimeoutMs = 3000;

  let seenStream: unknown;
  await withLoopbackServer(
    (_req, res, body) => {
      seenStream = body.stream;
      void writeSlowSseText(res, ['feat: ', 'stream ', 'commit\n\n', 'Keep alive.'], 90);
    },
    async (origin) => {
      const suggestion = await suggestCommitMessage(
        makeConfig(origin),
        'en',
        sampleDraft,
        '+export const a = 1;',
        AbortSignal.timeout(5000),
      );
      assert.equal(seenStream, true);
      assert.deepEqual(suggestion, { title: 'feat: stream commit', body: 'Keep alive.' });
    },
  );

  writable.idleTimeoutMs = 100;
  await withLoopbackServer(
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(sseEvent('ping', { type: 'ping' }));
    },
    async (origin) => {
      const stalled = await suggestCommitMessage(
        makeConfig(origin),
        'en',
        sampleDraft,
        '+export const a = 1;',
        AbortSignal.timeout(5000),
      );
      assert.equal(stalled, null);

      const controller = new AbortController();
      controller.abort(new Error('caller cancelled'));
      await assert.rejects(
        suggestCommitMessage(makeConfig(origin), 'en', sampleDraft, '+x', controller.signal),
        /caller cancelled/u,
      );
    },
  );
});

test('generateScheduleScriptDraft succeeds on slow SSE, throws 504 on idle stall, and propagates caller abort', async (t) => {
  const writable = scriptGeneratorLimits as { idleTimeoutMs: number; totalTimeoutMs: number };
  const origIdle = writable.idleTimeoutMs;
  const origTotal = writable.totalTimeoutMs;
  t.after(() => {
    writable.idleTimeoutMs = origIdle;
    writable.totalTimeoutMs = origTotal;
  });
  writable.idleTimeoutMs = 250;
  writable.totalTimeoutMs = 3000;

  const draftJson = JSON.stringify({
    title: 'Check git status',
    script: 'set -euo pipefail\ngit status -s\n',
    suggestedTiming: { kind: 'daily', time: '09:00', everyDays: 1 },
  });
  const pieces = [
    draftJson.slice(0, 20),
    draftJson.slice(20, 50),
    draftJson.slice(50, 80),
    draftJson.slice(80),
  ];
  const project = { id: 'p1', name: 'demo', path: '/tmp/demo' };

  let seenStream: unknown;
  await withLoopbackServer(
    (_req, res, body) => {
      seenStream = body.stream;
      void writeSlowSseText(res, pieces, 90);
    },
    async (origin) => {
      const draft = await generateScheduleScriptDraft(
        makeConfig(origin),
        'en',
        project,
        { projectId: 'p1', goal: 'check git status' },
        AbortSignal.timeout(5000),
      );
      assert.equal(seenStream, true);
      assert.equal(draft.title, 'Check git status');
      assert.match(draft.script, /git status -s/u);
    },
  );

  writable.idleTimeoutMs = 100;
  await withLoopbackServer(
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(sseEvent('ping', { type: 'ping' }));
    },
    async (origin) => {
      await assert.rejects(
        generateScheduleScriptDraft(
          makeConfig(origin),
          'en',
          project,
          { projectId: 'p1', goal: 'check git status' },
          AbortSignal.timeout(5000),
        ),
        (err: unknown) =>
          err instanceof AppError && err.code === 'SCRIPT_DRAFT_TIMEOUT' && err.status === 504,
      );

      const controller = new AbortController();
      controller.abort(new Error('user aborted'));
      await assert.rejects(
        generateScheduleScriptDraft(
          makeConfig(origin),
          'en',
          project,
          { projectId: 'p1', goal: 'check git status' },
          controller.signal,
        ),
        /user aborted/u,
      );
    },
  );
});
