/**
 * @file examples/plugins/task-runner/src/worker/index.ts
 * @implementation Task Runner Tier 2 Extension Host Worker: auto-discovers project tasks
 *   (package.json, Makefile, pyproject.toml, Cargo.toml), executes tasks inside host PTYs with
 *   credit-window flow control, strips ANSI codes, and forwards live output via streams & events.
 * @updated 2026-12-26
 */

import { createWorkerHostBridge, type HostCallResultMessage } from '@atelier/plugin-sdk/worker';

type TaskSource = 'npm' | 'make' | 'python' | 'cargo';
type RunStatus = 'running' | 'passed' | 'failed' | 'stopped';

interface DiscoveredTask {
  id: string;
  name: string;
  command: string;
  detail: string;
  source: TaskSource;
  file: string;
}

interface TaskRun {
  runId: string;
  name: string;
  command: string;
  status: RunStatus;
  exitCode: number | null;
  startedAt: string;
  durationMs: number;
  output: string;
}

interface StreamQueueItem {
  data: string;
  bytes: number;
}

interface StreamState {
  streamId: string;
  cancelled: boolean;
  sentBytes: number;
  ackedBytes: number;
  queue: StreamQueueItem[];
  pendingEnd: TaskRun | null;
  ctx: RunContext | null;
}

interface RunContext {
  run: TaskRun;
  startedAtMs: number;
  terminalId: string | null;
  stopped: boolean;
  finished: boolean;
  streams: Set<StreamState>;
  donePromise: Promise<TaskRun>;
  resolveDone: (run: TaskRun) => void;
}

interface EarlyExitPayload {
  exitCode?: number | null;
  signal?: string | null;
}

const PLUGIN_ID = 'community.task-runner';
const MAX_HISTORY = 20;
const MAX_OUTPUT_BYTES = 40 * 1024;
const STREAM_WINDOW_BYTES = 262144;
const DEFAULT_WAIT_TIMEOUT_MS = 60_000;

const bridge = createWorkerHostBridge({ idPrefix: 'tr-hc' });

const activeStreams = new Map<string, StreamState>();
const runsByTerminal = new Map<string, RunContext>();
const runContextsById = new Map<string, RunContext>();
const earlyExitByTerminal = new Map<string, EarlyExitPayload>();

const runHistory: TaskRun[] = [];

let runSeq = 0;
let activeRunId: string | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/* ── Text & ANSI Utilities ── */

const ANSI_REGEX =
  // eslint-disable-next-line no-control-regex
  /[\u001b\u009b](?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/gu;

function stripAnsi(raw: unknown): string {
  return String(raw ?? '')
    .replace(ANSI_REGEX, '')
    .replace(/\r\n/gu, '\n')
    .replace(/\r/gu, '\n');
}

function appendCappedOutput(current: string, chunk: string): string {
  if (!chunk) return current;
  const combined = current + chunk;
  const totalBytes = Buffer.byteLength(combined, 'utf8');
  if (totalBytes <= MAX_OUTPUT_BYTES) return combined;
  const buf = Buffer.from(combined, 'utf8');
  let sliced = buf.subarray(buf.length - MAX_OUTPUT_BYTES).toString('utf8');
  sliced = sliced.replace(/^\uFFFD+/u, '');
  return sliced;
}

function tailLines(text: unknown, maxLines: unknown = 120): string {
  const limit = Math.max(1, Math.min(1000, Number(maxLines) || 120));
  const normalized = String(text ?? '');
  if (!normalized) return '';
  const lines = normalized.split('\n');
  if (lines.length <= limit) return normalized;
  return lines.slice(-limit).join('\n');
}

function cloneRun(run: TaskRun): TaskRun {
  return {
    runId: run.runId,
    name: run.name,
    command: run.command,
    status: run.status,
    exitCode: run.exitCode,
    startedAt: run.startedAt,
    durationMs: run.durationMs,
    output: run.output,
  };
}

function summarizeRun(run: TaskRun) {
  return {
    runId: run.runId,
    name: run.name,
    command: run.command,
    status: run.status,
    exitCode: run.exitCode,
    startedAt: run.startedAt,
    durationMs: run.durationMs,
  };
}

/* ── Task Auto-Discovery ── */

async function readWorkspaceFile(path: string): Promise<string | null> {
  try {
    const content = await bridge.hostCall('fs', 'readFile', { path });
    return typeof content === 'string' ? content : String(content ?? '');
  } catch {
    return null;
  }
}

function parsePackageJsonTasks(content: string): DiscoveredTask[] {
  const tasks: DiscoveredTask[] = [];
  try {
    const pkg: unknown = JSON.parse(content);
    const scripts = isRecord(pkg) && isRecord(pkg.scripts) ? pkg.scripts : null;
    if (!scripts) return tasks;
    for (const [name, scriptBody] of Object.entries(scripts)) {
      if (!name || typeof scriptBody !== 'string') continue;
      tasks.push({
        id: `npm:${name}`,
        name,
        command: `npm run ${name}`,
        detail: scriptBody.trim(),
        source: 'npm',
        file: 'package.json',
      });
    }
  } catch {
    /* Ignore malformed package.json. */
  }
  return tasks;
}

function parseMakefileTasks(content: string): DiscoveredTask[] {
  const tasks: DiscoveredTask[] = [];
  const seen = new Set<string>();
  const lines = content.replace(/\r\n/gu, '\n').split('\n');
  for (const line of lines) {
    const match = /^([a-zA-Z0-9_.-]+)\s*:(?![=:])/u.exec(line);
    if (!match || !match[1]) continue;
    const target = match[1];
    if (target.startsWith('.') || seen.has(target)) continue;
    seen.add(target);
    tasks.push({
      id: `make:${target}`,
      name: target,
      command: `make ${target}`,
      detail: `Makefile target ${target}`,
      source: 'make',
      file: 'Makefile',
    });
  }
  return tasks;
}

function parsePyprojectTasks(content: string): DiscoveredTask[] {
  const tasks: DiscoveredTask[] = [];
  const seen = new Set<string>();
  const lines = content.replace(/\r\n/gu, '\n').split('\n');
  let inProjectScripts = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[')) {
      inProjectScripts = /^\[project\.scripts\]\s*(?:#.*)?$/u.test(line);
      continue;
    }
    if (inProjectScripts) {
      const m = /^["']?([a-zA-Z0-9_.-]+)["']?\s*=\s*["']([^"']+)["']/u.exec(line);
      if (m && m[1] && m[2]) {
        const name = m[1];
        if (!seen.has(name)) {
          seen.add(name);
          tasks.push({
            id: `python:${name}`,
            name,
            command: name,
            detail: m[2],
            source: 'python',
            file: 'pyproject.toml',
          });
        }
      }
    }
  }

  if (/\[tool\.pytest(?:\.|\])/u.test(content) && !seen.has('pytest')) {
    tasks.push({
      id: 'python:pytest',
      name: 'pytest',
      command: 'pytest',
      detail: 'Run pytest test suite',
      source: 'python',
      file: 'pyproject.toml',
    });
  }

  return tasks;
}

function parseCargoTasks(content: string): DiscoveredTask[] {
  if (!content.trim()) return [];
  return [
    {
      id: 'cargo:test',
      name: 'cargo test',
      command: 'cargo test',
      detail: 'Run Cargo unit and integration tests',
      source: 'cargo',
      file: 'Cargo.toml',
    },
    {
      id: 'cargo:check',
      name: 'cargo check',
      command: 'cargo check',
      detail: 'Check Cargo package for compilation errors',
      source: 'cargo',
      file: 'Cargo.toml',
    },
    {
      id: 'cargo:build',
      name: 'cargo build',
      command: 'cargo build',
      detail: 'Compile Cargo package',
      source: 'cargo',
      file: 'Cargo.toml',
    },
  ];
}

async function discoverTasks() {
  const [pkgContent, makeContent, pyContent, cargoContent] = await Promise.all([
    readWorkspaceFile('package.json'),
    readWorkspaceFile('Makefile'),
    readWorkspaceFile('pyproject.toml'),
    readWorkspaceFile('Cargo.toml'),
  ]);

  const tasks: DiscoveredTask[] = [
    ...(pkgContent ? parsePackageJsonTasks(pkgContent) : []),
    ...(makeContent ? parseMakefileTasks(makeContent) : []),
    ...(pyContent ? parsePyprojectTasks(pyContent) : []),
    ...(cargoContent ? parseCargoTasks(cargoContent) : []),
  ];

  const counts: Record<'total' | TaskSource, number> = {
    total: tasks.length,
    npm: 0,
    make: 0,
    python: 0,
    cargo: 0,
  };
  for (const t of tasks) {
    counts[t.source] += 1;
  }
  return { tasks, counts };
}

function findDiscoveredTask(
  tasks: readonly DiscoveredTask[],
  query: unknown,
): DiscoveredTask | null {
  const needle = String(query || '').trim();
  if (!needle) return null;
  const lower = needle.toLowerCase();
  return (
    tasks.find((t) => t.name === needle || t.id === needle || t.command === needle) ??
    tasks.find((t) => t.name.toLowerCase() === lower || t.id.toLowerCase() === lower) ??
    null
  );
}

/* ── WS Stream Backpressure Helpers ── */

function pushToStream(streamState: StreamState | null, chunk: string): void {
  if (!streamState || streamState.cancelled || !chunk) return;
  const bytes = Buffer.byteLength(chunk, 'utf8');
  streamState.queue.push({ data: chunk, bytes });
  drainStream(streamState);
}

function drainStream(streamState: StreamState | null): void {
  if (!streamState || streamState.cancelled) return;
  while (
    streamState.queue.length > 0 &&
    streamState.sentBytes - streamState.ackedBytes < STREAM_WINDOW_BYTES
  ) {
    const item = streamState.queue.shift();
    if (!item) break;
    process.send?.({
      kind: 'stream.chunk',
      streamId: streamState.streamId,
      data: item.data,
      bytes: item.bytes,
    });
    streamState.sentBytes += item.bytes;
  }
  if (streamState.pendingEnd && streamState.queue.length === 0) {
    const result = streamState.pendingEnd;
    streamState.pendingEnd = null;
    activeStreams.delete(streamState.streamId);
    process.send?.({
      kind: 'stream.end',
      streamId: streamState.streamId,
      result,
    });
  }
}

function finishStream(streamState: StreamState | null, result: TaskRun): void {
  if (!streamState || streamState.cancelled) return;
  streamState.pendingEnd = result;
  drainStream(streamState);
}

/* ── PTY Task Execution Engine ── */

function recordRunInHistory(run: TaskRun): void {
  runHistory.unshift(run);
  while (runHistory.length > MAX_HISTORY) {
    const removed = runHistory.pop();
    if (removed) runContextsById.delete(removed.runId);
  }
}

function finalizeRun(ctx: RunContext, status: RunStatus, exitCode: number | null): void {
  if (ctx.finished) return;
  ctx.finished = true;
  ctx.run.status = status;
  ctx.run.exitCode = typeof exitCode === 'number' ? exitCode : null;
  ctx.run.durationMs = Math.max(0, Date.now() - ctx.startedAtMs);

  if (ctx.terminalId) {
    runsByTerminal.delete(ctx.terminalId);
  }
  if (activeRunId === ctx.run.runId) {
    activeRunId = null;
  }

  bridge.emitEvent('task.status', summarizeRun(ctx.run));

  const finalSummary = cloneRun(ctx.run);
  for (const streamState of ctx.streams) {
    finishStream(streamState, finalSummary);
  }
  ctx.streams.clear();
  ctx.resolveDone(finalSummary);
}

async function startTaskRun({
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
  const runId = `run-${Date.now()}-${++runSeq}`;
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
  activeRunId = runId;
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

async function stopTaskRun(targetRunId: string | null) {
  const id = targetRunId || activeRunId;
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

async function waitForRunWithTimeout(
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

async function resolveTaskInput(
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

async function handleRpc(method: string, params: unknown): Promise<unknown> {
  const input = isRecord(params) ? params : {};

  switch (method) {
    case 'ping':
      return {
        ok: true,
        pluginId: PLUGIN_ID,
        activeRunId,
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
      return { activeRunId, runs };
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

async function handleStreamOpen(streamId: string, method: string, params: unknown): Promise<void> {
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

process.on('disconnect', () => {
  bridge.dispose('Worker IPC channel disconnected.');
});

process.on('message', async (msg: unknown) => {
  if (!isRecord(msg)) return;
  if (msg.kind === 'host-result' && typeof msg.id === 'string') {
    bridge.handleHostResult(msg as unknown as HostCallResultMessage);
    return;
  }

  if (msg.kind === 'host-stream.chunk' && msg.source === 'terminal') {
    const terminalId = String(msg.streamId || '');
    const rawData = typeof msg.data === 'string' ? msg.data : String(msg.data ?? '');
    const bytes = Math.max(1, Number(msg.bytes) || Buffer.byteLength(rawData, 'utf8') || 1);

    if (terminalId) {
      void bridge.hostCall('terminal', 'ack', { terminalId, bytes }).catch(() => undefined);
    }

    const ctx = runsByTerminal.get(terminalId);
    if (!ctx || ctx.finished) return;

    const cleanChunk = stripAnsi(rawData);
    if (!cleanChunk) return;

    ctx.run.output = appendCappedOutput(ctx.run.output, cleanChunk);
    ctx.run.durationMs = Math.max(0, Date.now() - ctx.startedAtMs);

    bridge.emitEvent('task.output', {
      runId: ctx.run.runId,
      name: ctx.run.name,
      command: ctx.run.command,
      chunk: cleanChunk,
      totalBytes: Buffer.byteLength(ctx.run.output, 'utf8'),
    });

    for (const streamState of ctx.streams) {
      pushToStream(streamState, cleanChunk);
    }
    return;
  }

  if (msg.kind === 'host-stream.end' && msg.source === 'terminal') {
    const terminalId = String(msg.streamId || '');
    const ctx = runsByTerminal.get(terminalId);
    const resultObj = isRecord(msg.result) ? msg.result : null;
    if (!ctx) {
      if (terminalId) {
        earlyExitByTerminal.set(terminalId, {
          exitCode: typeof resultObj?.exitCode === 'number' ? resultObj.exitCode : 1,
          signal: typeof resultObj?.signal === 'string' ? resultObj.signal : null,
        });
      }
      return;
    }
    const exitCode = typeof resultObj?.exitCode === 'number' ? resultObj.exitCode : null;
    const status: RunStatus = ctx.stopped ? 'stopped' : exitCode === 0 ? 'passed' : 'failed';
    finalizeRun(ctx, status, exitCode);
    return;
  }

  if (
    msg.kind === 'stream.open' &&
    typeof msg.streamId === 'string' &&
    typeof msg.method === 'string'
  ) {
    void handleStreamOpen(msg.streamId, msg.method, msg.params);
    return;
  }

  if (msg.kind === 'stream.ack' && typeof msg.streamId === 'string') {
    const state = activeStreams.get(msg.streamId);
    if (state) {
      state.ackedBytes += Number(msg.bytes) || 0;
      drainStream(state);
    }
    return;
  }

  if (msg.kind === 'stream.cancel' && typeof msg.streamId === 'string') {
    const state = activeStreams.get(msg.streamId);
    if (state) {
      state.cancelled = true;
      state.queue = [];
      state.ctx?.streams.delete(state);
      activeStreams.delete(msg.streamId);
    }
    return;
  }

  if (typeof msg.id === 'string' && typeof msg.method === 'string') {
    try {
      const result = await handleRpc(msg.method, msg.params);
      process.send?.({ id: msg.id, ok: true, result });
    } catch (error) {
      process.send?.({
        id: msg.id,
        ok: false,
        error: { code: 'WORKER_ERROR', message: getErrorMessage(error) },
      });
    }
  }
});
