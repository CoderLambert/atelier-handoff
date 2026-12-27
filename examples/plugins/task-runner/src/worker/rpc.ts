/**
 * @file examples/plugins/task-runner/src/worker/rpc.ts
 * @implementation Task Runner Worker RPC、斜杠命令、MCP 工具与流打开处理器。
 * @updated 2026-12-26
 */

import { discoverTasks, findDiscoveredTask } from './discovery';
import { cloneRun, getErrorMessage, isRecord, summarizeRun, tailLines } from './output';
import { startTaskRun, stopTaskRun, waitForRunWithTimeout } from './runner';
import { drainStream, finishStream, pushToStream } from './stream-queue';
import {
  activeStreams,
  DEFAULT_WAIT_TIMEOUT_MS,
  getActiveRunId,
  MAX_HISTORY,
  PLUGIN_ID,
  runContextsById,
  runHistory,
  STREAM_WINDOW_BYTES,
  type DiscoveredTask,
  type RunContext,
  type StreamState,
  type TaskRun,
  type TaskSource,
} from './types';

export async function resolveTaskInput(
  input: Record<string, unknown>,
): Promise<{ name: string; command: string }> {
  const rawCommand = typeof input.command === 'string' ? input.command.trim() : '';
  const rawName = typeof input.name === 'string' ? input.name.trim() : '';
  const rawScript = typeof input.script === 'string' ? input.script.trim() : '';

  if (rawCommand) {
    return { name: rawName || rawScript || rawCommand, command: rawCommand };
  }
  const lookup = rawScript || rawName;
  if (!lookup) {
    throw new Error('Provide a script name or command to run.');
  }
  const { tasks } = await discoverTasks();
  const matched = findDiscoveredTask(tasks, lookup);
  if (matched) {
    return { name: matched.name, command: matched.command };
  }
  return { name: lookup, command: lookup };
}

export async function handleRpc(method: string, params: unknown): Promise<unknown> {
  const input = isRecord(params) ? params : {};

  switch (method) {
    case 'ping':
      return {
        ok: true,
        pluginId: PLUGIN_ID,
        activeRunId: getActiveRunId(),
        historyCount: runHistory.length,
      };

    case 'tasks.discover':
      return await discoverTasks();

    case 'tools.listTasks': {
      const discovered = await discoverTasks();
      const sourceFilter =
        typeof input.source === 'string' && input.source.trim()
          ? input.source.trim().toLowerCase()
          : 'all';
      const filtered =
        sourceFilter === 'all'
          ? discovered.tasks
          : discovered.tasks.filter((t) => String(t.source || '').toLowerCase() === sourceFilter);
      return {
        sourceFilter,
        total: filtered.length,
        counts: discovered.counts,
        tasks: filtered.slice(0, 100),
        truncated: filtered.length > 100,
      };
    }

    case 'tasks.run': {
      const resolved = await resolveTaskInput(input);
      const ctx = await startTaskRun(resolved);
      if (input.wait) {
        const timeoutMs = Math.max(
          1000,
          Math.min(180_000, Number(input.timeoutMs) || DEFAULT_WAIT_TIMEOUT_MS),
        );
        const awaited = await waitForRunWithTimeout(ctx, timeoutMs);
        return { ...awaited.run, timedOut: !awaited.completed };
      }
      return cloneRun(ctx.run);
    }

    case 'tasks.stop': {
      const targetId =
        typeof input.runId === 'string' && input.runId.trim() ? input.runId.trim() : null;
      return await stopTaskRun(targetId);
    }

    case 'tasks.history': {
      const limit = Math.max(1, Math.min(MAX_HISTORY, Number(input.limit) || MAX_HISTORY));
      const runs = runHistory.slice(0, limit).map((r) => {
        const ctx = runContextsById.get(r.runId);
        const durationMs =
          r.status === 'running' && ctx ? Math.max(0, Date.now() - ctx.startedAtMs) : r.durationMs;
        return { ...cloneRun(r), durationMs };
      });
      return { activeRunId: getActiveRunId(), runs };
    }

    case 'tasks.lastOutput':
    case 'tools.getLastOutput': {
      const requestedId =
        typeof input.runId === 'string' && input.runId.trim() ? input.runId.trim() : null;
      const run = requestedId
        ? (runHistory.find((r) => r.runId === requestedId) ?? null)
        : (runHistory[0] ?? null);

      if (!run) {
        return {
          found: false,
          message: 'No tasks have been executed yet in this workspace session.',
          run: null,
        };
      }
      const ctx = runContextsById.get(run.runId);
      const durationMs =
        run.status === 'running' && ctx
          ? Math.max(0, Date.now() - ctx.startedAtMs)
          : run.durationMs;
      const tailed = tailLines(run.output, input.tailLines ?? 120);
      return {
        found: true,
        runId: run.runId,
        name: run.name,
        command: run.command,
        status: run.status,
        exitCode: run.exitCode,
        startedAt: run.startedAt,
        durationMs,
        output: tailed,
      };
    }

    case 'tools.runScript': {
      const scriptName = typeof input.script === 'string' ? input.script.trim() : '';
      if (!scriptName) {
        throw new Error('Parameter "script" is required.');
      }
      const { tasks } = await discoverTasks();
      const matched = findDiscoveredTask(tasks, scriptName);
      if (!matched) {
        const available = tasks.map((t) => `${t.name} (${t.source})`).join(', ');
        throw new Error(
          available
            ? `Script "${scriptName}" was not found. Available scripts: ${available}`
            : `Script "${scriptName}" was not found and no project scripts were discovered.`,
        );
      }
      const ctx = await startTaskRun({ name: matched.name, command: matched.command });
      const timeoutMs = Math.max(
        1000,
        Math.min(180_000, Number(input.timeoutMs) || DEFAULT_WAIT_TIMEOUT_MS),
      );
      const awaited = await waitForRunWithTimeout(ctx, timeoutMs);
      return {
        runId: awaited.run.runId,
        name: awaited.run.name,
        command: awaited.run.command,
        status: awaited.run.status,
        exitCode: awaited.run.exitCode,
        durationMs: awaited.run.durationMs,
        timedOut: !awaited.completed,
        output: tailLines(awaited.run.output, input.tailLines ?? 120),
      };
    }

    case 'commands.runTask': {
      const rawArgs = typeof input.args === 'string' ? input.args.trim() : '';
      if (!rawArgs) {
        const { tasks } = await discoverTasks();
        return {
          message: 'Usage: /run <script or command>',
          detail: tasks.length
            ? `Discovered tasks:\n${tasks.map((t) => `• [${t.source}] ${t.name}  →  ${t.command}`).join('\n')}`
            : 'No project tasks discovered. Pass any shell command, e.g. /run echo hello',
        };
      }
      const { tasks } = await discoverTasks();
      const matched = findDiscoveredTask(tasks, rawArgs);
      const spec = matched
        ? { name: matched.name, command: matched.command }
        : { name: rawArgs, command: rawArgs };

      const ctx = await startTaskRun(spec);
      const awaited = await waitForRunWithTimeout(ctx, DEFAULT_WAIT_TIMEOUT_MS);
      const r = awaited.run;
      const statusLabel =
        r.status === 'passed'
          ? 'Passed (exit 0)'
          : r.status === 'failed'
            ? `Failed (exit ${r.exitCode ?? '?'})`
            : r.status === 'stopped'
              ? 'Stopped'
              : 'Still running';
      return {
        message: `${r.name} · ${statusLabel} · ${r.durationMs}ms`,
        detail: tailLines(r.output, 80) || '(no output)',
      };
    }

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

/* ── WS Stream Handler (stream.runTask) ── */

export async function handleStreamOpen(
  streamId: string,
  method: string,
  params: unknown,
): Promise<void> {
  if (method !== 'stream.runTask') {
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: { code: 'UNKNOWN_STREAM', message: `Unknown stream method: ${method}` },
    });
    return;
  }

  const input = isRecord(params) ? params : {};
  const streamState: StreamState = {
    streamId,
    cancelled: false,
    sentBytes: 0,
    ackedBytes: 0,
    queue: [],
    pendingEnd: null,
    ctx: null,
  };
  activeStreams.set(streamId, streamState);

  try {
    let ctx: RunContext | null = null;
    if (typeof input.runId === 'string' && input.runId.trim()) {
      ctx = runContextsById.get(input.runId.trim()) ?? null;
      if (!ctx) {
        throw new Error(`Run "${input.runId}" not found.`);
      }
    } else {
      const resolved = await resolveTaskInput(input);
      if (streamState.cancelled) return;
      ctx = await startTaskRun(resolved);
    }

    if (streamState.cancelled) return;
    streamState.ctx = ctx;
    process.send?.({ kind: 'stream.opened', streamId });

    if (ctx.run.output) {
      pushToStream(streamState, ctx.run.output);
    }

    if (ctx.finished) {
      finishStream(streamState, cloneRun(ctx.run));
    } else {
      ctx.streams.add(streamState);
    }
  } catch (error) {
    activeStreams.delete(streamId);
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: { code: 'TASK_STREAM_FAILED', message: getErrorMessage(error) },
    });
  }
}

/* ── Host Terminal Stream & IPC Dispatcher ── */
