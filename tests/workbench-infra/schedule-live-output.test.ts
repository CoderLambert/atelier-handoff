/**
 * @file 验证自动化脚本任务的实时日志流推送、活跃缓冲快照与失败摘要提取。
 * @implementation 覆盖 script-runner 的增量回调与噪声过滤失败摘要、live-output-buffer 的只读快照与 16KB/UTF-8 分片边界、script-dispatcher 节流瞬态 SSE 推送（零高频落库）及 /live 只读快照端点。
 * @updated 2026-12-29T04:10:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  SCHEDULE_SCRIPT_LIVE_CHUNK_MAX_BYTES,
  scheduleRunLiveOutputResponseSchema,
  scheduleRunOutputEventSchema,
  type ScheduleRunOutputEvent,
} from '../../shared/schedules.js';
import { createScheduleRoutes } from '../../server/http/schedules/routes.js';
import { createSchedulesRuntime } from '../../server/modules/schedules/index.js';
import { createScriptLiveOutputTracker } from '../../server/modules/schedules/live-output-buffer.js';
import {
  extractScriptFailureSummary,
  runScheduledScript,
} from '../../server/modules/schedules/script-runner.js';
import { Store } from '../../server/store.js';

function createTempDir(prefix: string) {
  return mkdtempSync(join(tmpdir(), prefix));
}

test('extractScriptFailureSummary skips npm/build noise and highlights real error lines', () => {
  const summary1 = extractScriptFailureSummary(
    1,
    null,
    '[ensure-markdown-build] up to date\n---\n[checks:query-boundaries] FAILED: test-helpers/browser-mount.ts:29\n',
    'npm warn Unknown project config "foo"\nnpm notice New minor version of npm available!\n',
  );
  assert.equal(
    summary1,
    '脚本退出码 1：[checks:query-boundaries] FAILED: test-helpers/browser-mount.ts:29',
  );

  const summary2 = extractScriptFailureSummary(
    2,
    null,
    'step 1 ok\n',
    'npm warn deprecated pkg@1.0.0\nError: EACCES permission denied /tmp/x\nsome trailing note\n',
  );
  assert.equal(summary2, '脚本退出码 2：Error: EACCES permission denied /tmp/x');

  const summary3 = extractScriptFailureSummary(
    1,
    null,
    'line 1\nfinal stdout detail\n',
    'npm warn only noise\n=====\n',
  );
  assert.equal(summary3, '脚本退出码 1：final stdout detail');

  const longError = `Error: ${'x'.repeat(300)}`;
  const summary4 = extractScriptFailureSummary(1, null, '', longError);
  assert.ok(summary4.startsWith('脚本退出码 1：Error: '));
  assert.ok(summary4.length <= '脚本退出码 1：'.length + 240);

  const summary5 = extractScriptFailureSummary(null, 'SIGTERM', '', '');
  assert.equal(summary5, '脚本退出码 SIGTERM。');
});

test('createScriptLiveOutputTracker keeps getSnapshot read-only, flushes at 16KB with safe UTF-8 boundaries, and supports dispose(false)', async () => {
  const emitted: ScheduleRunOutputEvent[] = [];
  const tracker = createScriptLiveOutputTracker((event) => {
    emitted.push(event.payload);
  });

  // 1. getSnapshot must be strictly read-only: no SSE emissions, no seq mutation
  const handle = tracker.start('task-unit', 'run-unit-1');
  handle.push({
    stream: 'stdout',
    chunk: 'buffered-before-timer\n',
    totalBytes: 22,
    truncated: false,
  });
  assert.equal(emitted.length, 0);

  const snapBeforeFlush = tracker.getSnapshot('task-unit', 'run-unit-1');
  assert.ok(snapBeforeFlush);
  assert.equal(emitted.length, 0, 'getSnapshot must not emit SSE events as a side effect');
  assert.equal(snapBeforeFlush.seq, 0);
  assert.equal(snapBeforeFlush.stdout, '');

  // After explicit flush, getSnapshot reflects flushed output and seq without emitting again
  handle.flush();
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0]?.seq, 1);
  const snapAfterFlush = tracker.getSnapshot('task-unit', 'run-unit-1');
  assert.ok(snapAfterFlush);
  assert.equal(snapAfterFlush.seq, 1);
  assert.equal(snapAfterFlush.stdout, 'buffered-before-timer\n');
  assert.equal(emitted.length, 1);

  // 2. dispose(false) cancels pending timer and drops un-flushed chunks without emitting
  handle.push({
    stream: 'stderr',
    chunk: 'dropped-on-abort\n',
    totalBytes: 17,
    truncated: false,
  });
  handle.dispose(false);
  assert.equal(tracker.getSnapshot('task-unit', 'run-unit-1'), null);
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(emitted.length, 1, 'dispose(false) must not flush pending output');

  // 3. 16KB threshold triggers immediate flush and splits multi-byte UTF-8 without corrupting codepoints
  const emitted2: ScheduleRunOutputEvent[] = [];
  const tracker2 = createScriptLiveOutputTracker((event) => {
    emitted2.push(event.payload);
  });
  const handle2 = tracker2.start('task-unit', 'run-unit-2');
  // 3-byte Chinese char + 4-byte emoji repeated past 16KB
  const bigUtf8 = '日志🚀'.repeat(3000); // 7 bytes * 3000 = 21000 bytes > 16384
  handle2.push({
    stream: 'stdout',
    chunk: bigUtf8,
    totalBytes: Buffer.byteLength(bigUtf8, 'utf8'),
    truncated: false,
  });
  assert.ok(emitted2.length >= 2, '16KB+ chunk must flush immediately into multiple frames');
  for (const frame of emitted2) {
    assert.ok(
      Buffer.byteLength(frame.chunk, 'utf8') <= SCHEDULE_SCRIPT_LIVE_CHUNK_MAX_BYTES,
      'each frame must respect 16KB byte limit',
    );
    assert.equal(frame.chunk.includes('\uFFFD'), false, 'must not split UTF-8 codepoints');
  }
  assert.equal(emitted2.map((e) => e.chunk).join(''), bigUtf8);
  handle2.dispose(true);
});

test('runScheduledScript streams stdout/stderr via onOutputChunk and signals truncation once', async () => {
  const root = createTempDir('atelier-script-stream-');
  try {
    const chunks: Array<{
      stream: 'stdout' | 'stderr';
      chunk: string;
      totalBytes: number;
      truncated: boolean;
    }> = [];
    const ok = await runScheduledScript({
      script: 'printf "line-1\\n"; echo "err-1" >&2; printf "line-2\\n"',
      projectRoot: root,
      onOutputChunk: (event) => {
        chunks.push(event);
      },
    });
    assert.equal(ok.exitCode, 0);
    const joinedOut = chunks
      .filter((c) => c.stream === 'stdout')
      .map((c) => c.chunk)
      .join('');
    const joinedErr = chunks
      .filter((c) => c.stream === 'stderr')
      .map((c) => c.chunk)
      .join('');
    assert.equal(joinedOut, 'line-1\nline-2\n');
    assert.equal(joinedErr.trim(), 'err-1');
    assert.ok(chunks.every((c) => c.truncated === false));

    const truncEvents: Array<{ stream: 'stdout' | 'stderr'; chunk: string; truncated: boolean }> =
      [];
    const truncated = await runScheduledScript({
      script: 'head -c 256 /dev/zero | tr "\\0" "a"; head -c 256 /dev/zero | tr "\\0" "b"',
      projectRoot: root,
      maxOutputBytes: 64,
      onOutputChunk: (event) => {
        truncEvents.push({
          stream: event.stream,
          chunk: event.chunk,
          truncated: event.truncated,
        });
      },
    });
    assert.equal(truncated.outputTruncated, true);
    assert.equal(Buffer.byteLength(truncated.stdout, 'utf8'), 64);
    const truncatedSignalCount = truncEvents.filter((e) => e.truncated).length;
    assert.equal(truncatedSignalCount, 1);

    const failed = await runScheduledScript({
      script: 'echo "npm warn ignored" >&2; echo "[checks:ui] FAILED contrast check"; exit 1',
      projectRoot: root,
    });
    assert.equal(failed.exitCode, 1);
    assert.equal(failed.error, '脚本退出码 1：[checks:ui] FAILED contrast check');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('script dispatcher broadcasts ephemeral schedule.run.output without SQLite writes and serves /live snapshot', async () => {
  const dataDir = createTempDir('atelier-live-db-');
  const projectDir = createTempDir('atelier-live-proj-');
  const store = new Store(dataDir);
  try {
    const nowIso = new Date().toISOString();
    const project = store.put('projects', {
      id: 'proj-live-test',
      name: 'Live Repo',
      path: projectDir,
      branch: 'main',
      available: true,
      createdAt: nowIso,
    });
    const runtime = createSchedulesRuntime({
      store,
      agents: {
        requireReady: () => {
          throw new Error('unused');
        },
      },
      nativeExecution: true,
      sameSessionRunning: () => false,
      isShuttingDown: () => false,
    });

    const task = runtime.service.create({
      projectId: project.id,
      executorKind: 'script',
      slug: 'live-stream-task',
      title: 'Live Stream Task',
      prompt: 'echo "phase-1"; sleep 0.35; echo "phase-2"; echo "warn-line" >&2',
      timing: { kind: 'manual' },
    });

    const ephemeralEvents: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const onEphemeral = (event: { type: string; payload: Record<string, unknown> }) => {
      ephemeralEvents.push(event);
    };
    store.events.on('ephemeral', onEphemeral);

    const scheduler = runtime.attach({
      createSession: async () => {
        throw new Error('unused');
      },
      createRun: async () => ({ run: null, queued: null }) as never,
    });

    const routeHandler = createScheduleRoutes(runtime.service, scheduler);
    const callLiveRoute = async (taskId: string, runId: string) => {
      let statusCode = 200;
      let rawBody = '';
      const res = {
        writeHead: (code: number) => {
          statusCode = code;
        },
        end: (chunk?: string) => {
          if (chunk) rawBody += chunk;
        },
      } as ServerResponse;
      const url = new URL(`http://localhost/api/schedules/${taskId}/runs/${runId}/live`);
      const handled = await routeHandler({
        req: {} as IncomingMessage,
        res,
        url,
        parts: ['api', 'schedules', taskId, 'runs', runId, 'live'],
        method: 'GET',
      });
      assert.equal(handled, true);
      return {
        statusCode,
        body: scheduleRunLiveOutputResponseSchema.parse(JSON.parse(rawBody)),
      };
    };

    const run = await scheduler.runNow(task.id);
    assert.equal(run.status, 'dispatched');

    // Poll briefly until first output appears in live buffer while still running
    let liveSnap = scheduler.getLiveRunOutput(task.id, run.id);
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline && (!liveSnap || !liveSnap.stdout.includes('phase-1'))) {
      await new Promise((r) => setTimeout(r, 30));
      liveSnap = scheduler.getLiveRunOutput(task.id, run.id);
    }
    assert.ok(liveSnap, 'expected active live snapshot while script is running');
    assert.ok(liveSnap.stdout.includes('phase-1'));

    const activeRouteRes = await callLiveRoute(task.id, run.id);
    assert.equal(activeRouteRes.statusCode, 200);
    assert.equal(activeRouteRes.body.active, true);
    if (activeRouteRes.body.active) {
      assert.ok(activeRouteRes.body.stdout.includes('phase-1'));
    }

    await scheduler.drainScripts();
    store.events.off('ephemeral', onEphemeral);

    // Ephemeral events must be valid, strictly increasing seq, and include both phases
    const outputEvents = ephemeralEvents
      .filter((e) => e.type === 'schedule.run.output')
      .map((e) => scheduleRunOutputEventSchema.parse(e.payload));
    assert.ok(outputEvents.length >= 1, 'expected at least one schedule.run.output event');
    for (let i = 1; i < outputEvents.length; i += 1) {
      const curr = outputEvents[i];
      const prev = outputEvents[i - 1];
      assert.ok(curr && prev && curr.seq > prev.seq, 'seq must be strictly increasing');
    }
    const streamedStdout = outputEvents
      .filter((e) => e.stream === 'stdout')
      .map((e) => e.chunk)
      .join('');
    assert.ok(streamedStdout.includes('phase-1'));
    assert.ok(streamedStdout.includes('phase-2'));

    // Zero SQLite writes for schedule.run.output
    const persistedEvents = store.since(0, 1000);
    assert.equal(
      persistedEvents.some((e) => e.type === 'schedule.run.output'),
      false,
      'schedule.run.output must not be persisted into SQLite events table',
    );

    // After completion, active buffer is cleared and /live returns active: false
    assert.equal(scheduler.getLiveRunOutput(task.id, run.id), null);
    const inactiveRouteRes = await callLiveRoute(task.id, run.id);
    assert.equal(inactiveRouteRes.statusCode, 200);
    assert.equal(inactiveRouteRes.body.active, false);

    await scheduler.stop();
  } finally {
    store.close();
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(projectDir, { recursive: true, force: true });
  }
});
