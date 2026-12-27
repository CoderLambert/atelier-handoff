/**
 * @file examples/plugins/task-runner/src/worker/runner.ts
 * @implementation Task Runner 任务进程启动、停止、超时等待与历史记录管理。
 * @updated 2026-12-26
 */

import {
  appendCappedOutput,
  cloneRun,
  getErrorMessage,
  isRecord,
  stripAnsi,
  summarizeRun,
} from './output';
import { finishStream, pushToStream } from './stream-queue';
import {
  bridge,
  DEFAULT_WAIT_TIMEOUT_MS,
  earlyExitByTerminal,
  getActiveRunId,
  MAX_HISTORY,
  nextRunSeq,
  runContextsById,
  runHistory,
  runsByTerminal,
  setActiveRunId,
  type RunContext,
  type StreamState,
  type RunStatus,
  type TaskRun,
  type TaskSource,
} from './types';

export function recordRunInHistory(run: TaskRun): void {
  runHistory.unshift(run);
  while (runHistory.length > MAX_HISTORY) {
    const removed = runHistory.pop();
    if (removed) runContextsById.delete(removed.runId);
  }
}

export function finalizeRun(ctx: RunContext, status: RunStatus, exitCode: number | null): void {
  if (ctx.finished) return;
  ctx.finished = true;
  ctx.run.status = status;
  ctx.run.exitCode = typeof exitCode === 'number' ? exitCode : null;
  ctx.run.durationMs = Math.max(0, Date.now() - ctx.startedAtMs);

  if (ctx.terminalId) {
    runsByTerminal.delete(ctx.terminalId);
  }
  if (getActiveRunId() === ctx.run.runId) {
    setActiveRunId(null);
  }

  bridge.emitEvent('task.status', summarizeRun(ctx.run));

  const finalSummary = cloneRun(ctx.run);
  for (const streamState of ctx.streams) {
    finishStream(streamState, finalSummary);
  }
  ctx.streams.clear();
  ctx.resolveDone(finalSummary);
}

export async function startTaskRun({
  name,
  command,
}: {
  name: string;
  command: string;
}): Promise<RunContext> {
  const cleanCommand = String(command || '').trim();
  if (!cleanCommand) {
    throw new Error('Command is required to run a task.');
  }
  const cleanName = String(name || cleanCommand).trim();
  const runId = `run-${Date.now()}-${nextRunSeq()}`;
  const startedAtMs = Date.now();
  const run: TaskRun = {
    runId,
    name: cleanName,
    command: cleanCommand,
    status: 'running',
    exitCode: null,
    startedAt: new Date(startedAtMs).toISOString(),
    durationMs: 0,
    output: '',
  };

  let resolveDone: (completedRun: TaskRun) => void = () => undefined;
  const donePromise = new Promise<TaskRun>((resolve) => {
    resolveDone = resolve;
  });

  const ctx: RunContext = {
    run,
    startedAtMs,
    terminalId: null,
    stopped: false,
    finished: false,
    streams: new Set<StreamState>(),
    donePromise,
    resolveDone,
  };

  recordRunInHistory(run);
  runContextsById.set(runId, ctx);
  setActiveRunId(runId);
  bridge.emitEvent('task.status', summarizeRun(run));

  try {
    const created = await bridge.hostCall('terminal', 'create', { cols: 100, rows: 28 });
    const terminalId =
      isRecord(created) && typeof created.terminalId === 'string' ? created.terminalId : '';
    if (!terminalId) {
      throw new Error('Host terminal service did not return a terminalId.');
    }
    ctx.terminalId = terminalId;
    runsByTerminal.set(terminalId, ctx);

    if (earlyExitByTerminal.has(terminalId)) {
      const earlyExit = earlyExitByTerminal.get(terminalId);
      earlyExitByTerminal.delete(terminalId);
      const code = typeof earlyExit?.exitCode === 'number' ? earlyExit.exitCode : 1;
      finalizeRun(ctx, ctx.stopped ? 'stopped' : code === 0 ? 'passed' : 'failed', code);
      return ctx;
    }

    if (ctx.stopped) {
      await bridge.hostCall('terminal', 'close', { terminalId }).catch(() => undefined);
      finalizeRun(ctx, 'stopped', null);
      return ctx;
    }

    await bridge.hostCall('terminal', 'write', {
      terminalId,
      data: `${cleanCommand}; exit $?\n`,
    });

    return ctx;
  } catch (err) {
    const errMsg = `Failed to start task "${cleanName}": ${getErrorMessage(err)}\n`;
    run.output = appendCappedOutput(run.output, errMsg);
    bridge.emitEvent('task.output', {
      runId: run.runId,
      name: run.name,
      command: run.command,
      chunk: errMsg,
      totalBytes: Buffer.byteLength(run.output, 'utf8'),
    });
    finalizeRun(ctx, 'failed', 1);
    return ctx;
  }
}

export async function stopTaskRun(targetRunId: string | null) {
  const id = targetRunId || getActiveRunId();
  if (!id) return { stopped: false, run: null };
  const ctx = runContextsById.get(id);
  if (!ctx || ctx.finished) {
    return { stopped: false, run: ctx ? cloneRun(ctx.run) : null };
  }
  ctx.stopped = true;
  const termId = ctx.terminalId;
  if (termId) {
    await bridge.hostCall('terminal', 'close', { terminalId: termId }).catch(() => undefined);
  }
  finalizeRun(ctx, 'stopped', null);
  return { stopped: true, run: cloneRun(ctx.run) };
}

export async function waitForRunWithTimeout(
  ctx: RunContext,
  timeoutMs = DEFAULT_WAIT_TIMEOUT_MS,
): Promise<{ completed: boolean; run: TaskRun }> {
  if (ctx.finished) return { completed: true, run: cloneRun(ctx.run) };
  let timer: ReturnType<typeof setTimeout> | null = null;
  const result = await Promise.race([
    ctx.donePromise.then((run) => ({ completed: true, run })),
    new Promise<{ completed: boolean; run: TaskRun }>((resolve) => {
      timer = setTimeout(() => {
        resolve({
          completed: false,
          run: {
            ...cloneRun(ctx.run),
            durationMs: Math.max(0, Date.now() - ctx.startedAtMs),
          },
        });
      }, timeoutMs);
    }),
  ]);
  if (timer) clearTimeout(timer);
  return result;
}

/* ── RPC Handler ── */
