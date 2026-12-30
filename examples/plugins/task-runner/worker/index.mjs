// Built by scripts/build-plugins.mts from src/worker — do not edit worker/index.mjs directly.
import { createRequire as __atelierCreateRequire } from 'node:module';
const require = __atelierCreateRequire(import.meta.url);

// server/infra/plugins/worker-host-bridge.ts
var DEFAULT_HOST_CALL_TIMEOUT_MS = 15e3;
function resolveDefaultTimeout(options) {
  if (options?.respectEnvTimeout) {
    const envVal = Number(process.env.ATELIER_WORKER_HOST_CALL_TIMEOUT_MS);
    if (Number.isFinite(envVal) && envVal >= 50 && envVal <= 3e5) {
      return Math.trunc(envVal);
    }
  }
  return Math.max(10, Math.trunc(options?.timeoutMs ?? DEFAULT_HOST_CALL_TIMEOUT_MS));
}
function createCodedError(message, code) {
  const err = new Error(message);
  if (code) err.code = code;
  return err;
}
function normalizeHostCallResult(msg) {
  if (typeof msg.id !== "string") return null;
  const rawError = msg.error !== null && typeof msg.error === "object" && !Array.isArray(msg.error) ? msg.error : null;
  const error = rawError ? {
    ...typeof rawError.code === "string" ? { code: rawError.code } : {},
    ...typeof rawError.message === "string" ? { message: rawError.message } : {}
  } : void 0;
  return {
    id: msg.id,
    ok: Boolean(msg.ok),
    result: msg.result,
    ...error ? { error } : {}
  };
}
function createWorkerHostBridge(options) {
  const pending = /* @__PURE__ */ new Map();
  const prefix = options?.idPrefix?.trim() || "plugin-hc";
  const defaultTimeoutMs = resolveDefaultTimeout(options);
  let seq = 0;
  let disposed = false;
  let detachDisconnect = null;
  const sendMessage = (msg) => {
    if (options?.send) {
      options.send(msg);
      return true;
    }
    if (typeof process.send === "function") {
      process.send(msg);
      return true;
    }
    return false;
  };
  const bridge2 = {
    hostCall(service, method, params = {}, timeoutMsOverride) {
      if (disposed) {
        return Promise.reject(createCodedError("Host bridge is disposed.", "IPC_DISCONNECTED"));
      }
      const timeoutMs = typeof timeoutMsOverride === "number" && Number.isFinite(timeoutMsOverride) ? Math.max(10, Math.trunc(timeoutMsOverride)) : defaultTimeoutMs;
      const id = `${prefix}-${++seq}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const entry = pending.get(id);
          if (!entry) return;
          pending.delete(id);
          entry.reject(
            createCodedError(
              `Host call "${service}.${method}" timed out after ${timeoutMs}ms.`,
              "HOST_CALL_TIMEOUT"
            )
          );
        }, timeoutMs);
        timer.unref?.();
        pending.set(id, {
          resolve: (value) => resolve(value),
          reject,
          timer
        });
        try {
          const sent = sendMessage({ kind: "host-call", id, service, method, params });
          if (!sent) {
            clearTimeout(timer);
            pending.delete(id);
            reject(
              createCodedError(
                `Host IPC channel is unavailable for "${service}.${method}".`,
                "IPC_DISCONNECTED"
              )
            );
          }
        } catch (err) {
          clearTimeout(timer);
          pending.delete(id);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    },
    emitEvent(event, payload) {
      if (disposed) return;
      sendMessage({ kind: "worker.event", event, payload });
    },
    handleHostResult(msg) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(createCodedError(msg.error?.message || "Host service error", msg.error?.code));
      }
    },
    dispose(reason = "Host bridge disconnected.") {
      disposed = true;
      if (detachDisconnect) {
        detachDisconnect();
        detachDisconnect = null;
      }
      const err = createCodedError(reason, "IPC_DISCONNECTED");
      for (const [id, entry] of Array.from(pending.entries())) {
        clearTimeout(entry.timer);
        pending.delete(id);
        entry.reject(err);
      }
    }
  };
  const shouldAutoDispose = options?.autoDisposeOnDisconnect ?? !options?.send;
  if (shouldAutoDispose && typeof process !== "undefined" && typeof process.on === "function") {
    const onDisconnect = () => {
      bridge2.dispose("Worker IPC channel disconnected.");
    };
    process.on("disconnect", onDisconnect);
    detachDisconnect = () => {
      if (typeof process.off === "function") {
        process.off("disconnect", onDisconnect);
      } else if (typeof process.removeListener === "function") {
        process.removeListener("disconnect", onDisconnect);
      }
    };
  }
  return bridge2;
}

// examples/plugins/task-runner/src/worker/types.ts
var PLUGIN_ID = "community.task-runner";
var MAX_HISTORY = 20;
var MAX_OUTPUT_BYTES = 40 * 1024;
var STREAM_WINDOW_BYTES = 262144;
var DEFAULT_WAIT_TIMEOUT_MS = 6e4;
var bridge = createWorkerHostBridge({ idPrefix: "tr-hc" });
var activeStreams = /* @__PURE__ */ new Map();
var runsByTerminal = /* @__PURE__ */ new Map();
var runContextsById = /* @__PURE__ */ new Map();
var earlyExitByTerminal = /* @__PURE__ */ new Map();
var runHistory = [];
var runSeq = 0;
var activeRunId = null;
function nextRunSeq() {
  return ++runSeq;
}
function getActiveRunId() {
  return activeRunId;
}
function setActiveRunId(next) {
  activeRunId = next;
}

// examples/plugins/task-runner/src/worker/output.ts
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function getErrorMessage(error) {
  if (error instanceof Error) return error.message;
  return String(error);
}
var ANSI_REGEX = (
  // eslint-disable-next-line no-control-regex
  /[\u001b\u009b](?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/gu
);
function stripAnsi(raw) {
  return String(raw ?? "").replace(ANSI_REGEX, "").replace(/\r\n/gu, "\n").replace(/\r/gu, "\n");
}
function appendCappedOutput(current, chunk) {
  if (!chunk) return current;
  const combined = current + chunk;
  const totalBytes = Buffer.byteLength(combined, "utf8");
  if (totalBytes <= MAX_OUTPUT_BYTES) return combined;
  const buf = Buffer.from(combined, "utf8");
  let sliced = buf.subarray(buf.length - MAX_OUTPUT_BYTES).toString("utf8");
  sliced = sliced.replace(/^\uFFFD+/u, "");
  return sliced;
}
function tailLines(text, maxLines = 120) {
  const limit = Math.max(1, Math.min(1e3, Number(maxLines) || 120));
  const normalized = String(text ?? "");
  if (!normalized) return "";
  const lines = normalized.split("\n");
  if (lines.length <= limit) return normalized;
  return lines.slice(-limit).join("\n");
}
function cloneRun(run) {
  return {
    runId: run.runId,
    name: run.name,
    command: run.command,
    status: run.status,
    exitCode: run.exitCode,
    startedAt: run.startedAt,
    durationMs: run.durationMs,
    output: run.output
  };
}
function summarizeRun(run) {
  return {
    runId: run.runId,
    name: run.name,
    command: run.command,
    status: run.status,
    exitCode: run.exitCode,
    startedAt: run.startedAt,
    durationMs: run.durationMs
  };
}

// examples/plugins/task-runner/src/worker/discovery.ts
async function readWorkspaceFile(path) {
  try {
    const content = await bridge.hostCall("fs", "readFile", { path });
    return typeof content === "string" ? content : String(content ?? "");
  } catch {
    return null;
  }
}
function parsePackageJsonTasks(content) {
  const tasks = [];
  try {
    const pkg = JSON.parse(content);
    const scripts = isRecord(pkg) && isRecord(pkg.scripts) ? pkg.scripts : null;
    if (!scripts) return tasks;
    for (const [name, scriptBody] of Object.entries(scripts)) {
      if (!name || typeof scriptBody !== "string") continue;
      tasks.push({
        id: `npm:${name}`,
        name,
        command: `npm run ${name}`,
        detail: scriptBody.trim(),
        source: "npm",
        file: "package.json"
      });
    }
  } catch {
  }
  return tasks;
}
function parseMakefileTasks(content) {
  const tasks = [];
  const seen = /* @__PURE__ */ new Set();
  const lines = content.replace(/\r\n/gu, "\n").split("\n");
  for (const line of lines) {
    const match = /^([a-zA-Z0-9_.-]+)\s*:(?![=:])/u.exec(line);
    if (!match || !match[1]) continue;
    const target = match[1];
    if (target.startsWith(".") || seen.has(target)) continue;
    seen.add(target);
    tasks.push({
      id: `make:${target}`,
      name: target,
      command: `make ${target}`,
      detail: `Makefile target ${target}`,
      source: "make",
      file: "Makefile"
    });
  }
  return tasks;
}
function parsePyprojectTasks(content) {
  const tasks = [];
  const seen = /* @__PURE__ */ new Set();
  const lines = content.replace(/\r\n/gu, "\n").split("\n");
  let inProjectScripts = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("[")) {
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
            source: "python",
            file: "pyproject.toml"
          });
        }
      }
    }
  }
  if (/\[tool\.pytest(?:\.|\])/u.test(content) && !seen.has("pytest")) {
    tasks.push({
      id: "python:pytest",
      name: "pytest",
      command: "pytest",
      detail: "Run pytest test suite",
      source: "python",
      file: "pyproject.toml"
    });
  }
  return tasks;
}
function parseCargoTasks(content) {
  if (!content.trim()) return [];
  return [
    {
      id: "cargo:test",
      name: "cargo test",
      command: "cargo test",
      detail: "Run Cargo unit and integration tests",
      source: "cargo",
      file: "Cargo.toml"
    },
    {
      id: "cargo:check",
      name: "cargo check",
      command: "cargo check",
      detail: "Check Cargo package for compilation errors",
      source: "cargo",
      file: "Cargo.toml"
    },
    {
      id: "cargo:build",
      name: "cargo build",
      command: "cargo build",
      detail: "Compile Cargo package",
      source: "cargo",
      file: "Cargo.toml"
    }
  ];
}
async function discoverTasks() {
  const [pkgContent, makeContent, pyContent, cargoContent] = await Promise.all([
    readWorkspaceFile("package.json"),
    readWorkspaceFile("Makefile"),
    readWorkspaceFile("pyproject.toml"),
    readWorkspaceFile("Cargo.toml")
  ]);
  const tasks = [
    ...pkgContent ? parsePackageJsonTasks(pkgContent) : [],
    ...makeContent ? parseMakefileTasks(makeContent) : [],
    ...pyContent ? parsePyprojectTasks(pyContent) : [],
    ...cargoContent ? parseCargoTasks(cargoContent) : []
  ];
  const counts = {
    total: tasks.length,
    npm: 0,
    make: 0,
    python: 0,
    cargo: 0
  };
  for (const t of tasks) {
    counts[t.source] += 1;
  }
  return { tasks, counts };
}
function findDiscoveredTask(tasks, query) {
  const needle = String(query || "").trim();
  if (!needle) return null;
  const lower = needle.toLowerCase();
  return tasks.find((t) => t.name === needle || t.id === needle || t.command === needle) ?? tasks.find((t) => t.name.toLowerCase() === lower || t.id.toLowerCase() === lower) ?? null;
}

// examples/plugins/task-runner/src/worker/stream-queue.ts
function pushToStream(streamState, chunk) {
  if (!streamState || streamState.cancelled || !chunk) return;
  const bytes = Buffer.byteLength(chunk, "utf8");
  streamState.queue.push({ data: chunk, bytes });
  drainStream(streamState);
}
function drainStream(streamState) {
  if (!streamState || streamState.cancelled) return;
  while (streamState.queue.length > 0 && streamState.sentBytes - streamState.ackedBytes < STREAM_WINDOW_BYTES) {
    const item = streamState.queue.shift();
    if (!item) break;
    process.send?.({
      kind: "stream.chunk",
      streamId: streamState.streamId,
      data: item.data,
      bytes: item.bytes
    });
    streamState.sentBytes += item.bytes;
  }
  if (streamState.pendingEnd && streamState.queue.length === 0) {
    const result = streamState.pendingEnd;
    streamState.pendingEnd = null;
    activeStreams.delete(streamState.streamId);
    process.send?.({
      kind: "stream.end",
      streamId: streamState.streamId,
      result
    });
  }
}
function finishStream(streamState, result) {
  if (!streamState || streamState.cancelled) return;
  streamState.pendingEnd = result;
  drainStream(streamState);
}

// examples/plugins/task-runner/src/worker/runner.ts
function recordRunInHistory(run) {
  runHistory.unshift(run);
  while (runHistory.length > MAX_HISTORY) {
    const removed = runHistory.pop();
    if (removed) runContextsById.delete(removed.runId);
  }
}
function finalizeRun(ctx, status, exitCode) {
  if (ctx.finished) return;
  ctx.finished = true;
  ctx.run.status = status;
  ctx.run.exitCode = typeof exitCode === "number" ? exitCode : null;
  ctx.run.durationMs = Math.max(0, Date.now() - ctx.startedAtMs);
  if (ctx.terminalId) {
    runsByTerminal.delete(ctx.terminalId);
  }
  if (getActiveRunId() === ctx.run.runId) {
    setActiveRunId(null);
  }
  bridge.emitEvent("task.status", summarizeRun(ctx.run));
  const finalSummary = cloneRun(ctx.run);
  for (const streamState of ctx.streams) {
    finishStream(streamState, finalSummary);
  }
  ctx.streams.clear();
  ctx.resolveDone(finalSummary);
}
async function startTaskRun({
  name,
  command
}) {
  const cleanCommand = String(command || "").trim();
  if (!cleanCommand) {
    throw new Error("Command is required to run a task.");
  }
  const cleanName = String(name || cleanCommand).trim();
  const runId = `run-${Date.now()}-${nextRunSeq()}`;
  const startedAtMs = Date.now();
  const run = {
    runId,
    name: cleanName,
    command: cleanCommand,
    status: "running",
    exitCode: null,
    startedAt: new Date(startedAtMs).toISOString(),
    durationMs: 0,
    output: ""
  };
  let resolveDone = () => void 0;
  const donePromise = new Promise((resolve) => {
    resolveDone = resolve;
  });
  const ctx = {
    run,
    startedAtMs,
    terminalId: null,
    stopped: false,
    finished: false,
    streams: /* @__PURE__ */ new Set(),
    donePromise,
    resolveDone
  };
  recordRunInHistory(run);
  runContextsById.set(runId, ctx);
  setActiveRunId(runId);
  bridge.emitEvent("task.status", summarizeRun(run));
  try {
    const created = await bridge.hostCall("terminal", "create", { cols: 100, rows: 28 });
    const terminalId = isRecord(created) && typeof created.terminalId === "string" ? created.terminalId : "";
    if (!terminalId) {
      throw new Error("Host terminal service did not return a terminalId.");
    }
    ctx.terminalId = terminalId;
    runsByTerminal.set(terminalId, ctx);
    if (earlyExitByTerminal.has(terminalId)) {
      const earlyExit = earlyExitByTerminal.get(terminalId);
      earlyExitByTerminal.delete(terminalId);
      const code = typeof earlyExit?.exitCode === "number" ? earlyExit.exitCode : 1;
      finalizeRun(ctx, ctx.stopped ? "stopped" : code === 0 ? "passed" : "failed", code);
      return ctx;
    }
    if (ctx.stopped) {
      await bridge.hostCall("terminal", "close", { terminalId }).catch(() => void 0);
      finalizeRun(ctx, "stopped", null);
      return ctx;
    }
    await bridge.hostCall("terminal", "write", {
      terminalId,
      data: `${cleanCommand}; exit $?
`
    });
    return ctx;
  } catch (err) {
    const errMsg = `Failed to start task "${cleanName}": ${getErrorMessage(err)}
`;
    run.output = appendCappedOutput(run.output, errMsg);
    bridge.emitEvent("task.output", {
      runId: run.runId,
      name: run.name,
      command: run.command,
      chunk: errMsg,
      totalBytes: Buffer.byteLength(run.output, "utf8")
    });
    finalizeRun(ctx, "failed", 1);
    return ctx;
  }
}
async function stopTaskRun(targetRunId) {
  const id = targetRunId || getActiveRunId();
  if (!id) return { stopped: false, run: null };
  const ctx = runContextsById.get(id);
  if (!ctx || ctx.finished) {
    return { stopped: false, run: ctx ? cloneRun(ctx.run) : null };
  }
  ctx.stopped = true;
  const termId = ctx.terminalId;
  if (termId) {
    await bridge.hostCall("terminal", "close", { terminalId: termId }).catch(() => void 0);
  }
  finalizeRun(ctx, "stopped", null);
  return { stopped: true, run: cloneRun(ctx.run) };
}
async function waitForRunWithTimeout(ctx, timeoutMs = DEFAULT_WAIT_TIMEOUT_MS) {
  if (ctx.finished) return { completed: true, run: cloneRun(ctx.run) };
  let timer = null;
  const result = await Promise.race([
    ctx.donePromise.then((run) => ({ completed: true, run })),
    new Promise((resolve) => {
      timer = setTimeout(() => {
        resolve({
          completed: false,
          run: {
            ...cloneRun(ctx.run),
            durationMs: Math.max(0, Date.now() - ctx.startedAtMs)
          }
        });
      }, timeoutMs);
    })
  ]);
  if (timer) clearTimeout(timer);
  return result;
}

// examples/plugins/task-runner/src/worker/rpc.ts
async function resolveTaskInput(input) {
  const rawCommand = typeof input.command === "string" ? input.command.trim() : "";
  const rawName = typeof input.name === "string" ? input.name.trim() : "";
  const rawScript = typeof input.script === "string" ? input.script.trim() : "";
  if (rawCommand) {
    return { name: rawName || rawScript || rawCommand, command: rawCommand };
  }
  const lookup = rawScript || rawName;
  if (!lookup) {
    throw new Error("Provide a script name or command to run.");
  }
  const { tasks } = await discoverTasks();
  const matched = findDiscoveredTask(tasks, lookup);
  if (matched) {
    return { name: matched.name, command: matched.command };
  }
  return { name: lookup, command: lookup };
}
async function handleRpc(method, params) {
  const input = isRecord(params) ? params : {};
  switch (method) {
    case "ping":
      return {
        ok: true,
        pluginId: PLUGIN_ID,
        activeRunId: getActiveRunId(),
        historyCount: runHistory.length
      };
    case "tasks.discover":
      return await discoverTasks();
    case "tools.listTasks": {
      const discovered = await discoverTasks();
      const sourceFilter = typeof input.source === "string" && input.source.trim() ? input.source.trim().toLowerCase() : "all";
      const filtered = sourceFilter === "all" ? discovered.tasks : discovered.tasks.filter((t) => String(t.source || "").toLowerCase() === sourceFilter);
      return {
        sourceFilter,
        total: filtered.length,
        counts: discovered.counts,
        tasks: filtered.slice(0, 100),
        truncated: filtered.length > 100
      };
    }
    case "tasks.run": {
      const resolved = await resolveTaskInput(input);
      const ctx = await startTaskRun(resolved);
      if (input.wait) {
        const timeoutMs = Math.max(
          1e3,
          Math.min(18e4, Number(input.timeoutMs) || DEFAULT_WAIT_TIMEOUT_MS)
        );
        const awaited = await waitForRunWithTimeout(ctx, timeoutMs);
        return { ...awaited.run, timedOut: !awaited.completed };
      }
      return cloneRun(ctx.run);
    }
    case "tasks.stop": {
      const targetId = typeof input.runId === "string" && input.runId.trim() ? input.runId.trim() : null;
      return await stopTaskRun(targetId);
    }
    case "tasks.history": {
      const limit = Math.max(1, Math.min(MAX_HISTORY, Number(input.limit) || MAX_HISTORY));
      const runs = runHistory.slice(0, limit).map((r) => {
        const ctx = runContextsById.get(r.runId);
        const durationMs = r.status === "running" && ctx ? Math.max(0, Date.now() - ctx.startedAtMs) : r.durationMs;
        return { ...cloneRun(r), durationMs };
      });
      return { activeRunId: getActiveRunId(), runs };
    }
    case "tasks.lastOutput":
    case "tools.getLastOutput": {
      const requestedId = typeof input.runId === "string" && input.runId.trim() ? input.runId.trim() : null;
      const run = requestedId ? runHistory.find((r) => r.runId === requestedId) ?? null : runHistory[0] ?? null;
      if (!run) {
        return {
          found: false,
          message: "No tasks have been executed yet in this workspace session.",
          run: null
        };
      }
      const ctx = runContextsById.get(run.runId);
      const durationMs = run.status === "running" && ctx ? Math.max(0, Date.now() - ctx.startedAtMs) : run.durationMs;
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
        output: tailed
      };
    }
    case "tools.runScript": {
      const scriptName = typeof input.script === "string" ? input.script.trim() : "";
      if (!scriptName) {
        throw new Error('Parameter "script" is required.');
      }
      const { tasks } = await discoverTasks();
      const matched = findDiscoveredTask(tasks, scriptName);
      if (!matched) {
        const available = tasks.map((t) => `${t.name} (${t.source})`).join(", ");
        throw new Error(
          available ? `Script "${scriptName}" was not found. Available scripts: ${available}` : `Script "${scriptName}" was not found and no project scripts were discovered.`
        );
      }
      const ctx = await startTaskRun({ name: matched.name, command: matched.command });
      const timeoutMs = Math.max(
        1e3,
        Math.min(18e4, Number(input.timeoutMs) || DEFAULT_WAIT_TIMEOUT_MS)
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
        output: tailLines(awaited.run.output, input.tailLines ?? 120)
      };
    }
    case "commands.runTask": {
      const rawArgs = typeof input.args === "string" ? input.args.trim() : "";
      if (!rawArgs) {
        const { tasks: tasks2 } = await discoverTasks();
        return {
          message: "Usage: /run <script or command>",
          detail: tasks2.length ? `Discovered tasks:
${tasks2.map((t) => `\u2022 [${t.source}] ${t.name}  \u2192  ${t.command}`).join("\n")}` : "No project tasks discovered. Pass any shell command, e.g. /run echo hello"
        };
      }
      const { tasks } = await discoverTasks();
      const matched = findDiscoveredTask(tasks, rawArgs);
      const spec = matched ? { name: matched.name, command: matched.command } : { name: rawArgs, command: rawArgs };
      const ctx = await startTaskRun(spec);
      const awaited = await waitForRunWithTimeout(ctx, DEFAULT_WAIT_TIMEOUT_MS);
      const r = awaited.run;
      const statusLabel = r.status === "passed" ? "Passed (exit 0)" : r.status === "failed" ? `Failed (exit ${r.exitCode ?? "?"})` : r.status === "stopped" ? "Stopped" : "Still running";
      return {
        message: `${r.name} \xB7 ${statusLabel} \xB7 ${r.durationMs}ms`,
        detail: tailLines(r.output, 80) || "(no output)"
      };
    }
    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}
async function handleStreamOpen(streamId, method, params) {
  if (method !== "stream.runTask") {
    process.send?.({
      kind: "stream.error",
      streamId,
      error: { code: "UNKNOWN_STREAM", message: `Unknown stream method: ${method}` }
    });
    return;
  }
  const input = isRecord(params) ? params : {};
  const streamState = {
    streamId,
    cancelled: false,
    sentBytes: 0,
    ackedBytes: 0,
    queue: [],
    pendingEnd: null,
    ctx: null
  };
  activeStreams.set(streamId, streamState);
  try {
    let ctx = null;
    if (typeof input.runId === "string" && input.runId.trim()) {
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
    process.send?.({ kind: "stream.opened", streamId });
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
      kind: "stream.error",
      streamId,
      error: { code: "TASK_STREAM_FAILED", message: getErrorMessage(error) }
    });
  }
}

// examples/plugins/task-runner/src/worker/index.ts
process.on("disconnect", () => {
  bridge.dispose("Worker IPC channel disconnected.");
});
process.on("message", (msg) => {
  void (async () => {
    if (!isRecord(msg)) return;
    if (msg.kind === "host-result") {
      const hostResult = normalizeHostCallResult(msg);
      if (hostResult) bridge.handleHostResult(hostResult);
      return;
    }
    if (msg.kind === "host-stream.chunk" && msg.source === "terminal") {
      const terminalId = String(msg.streamId || "");
      const rawData = typeof msg.data === "string" ? msg.data : String(msg.data ?? "");
      const bytes = Math.max(1, Number(msg.bytes) || Buffer.byteLength(rawData, "utf8") || 1);
      if (terminalId) {
        void bridge.hostCall("terminal", "ack", { terminalId, bytes }).catch(() => void 0);
      }
      const ctx = runsByTerminal.get(terminalId);
      if (!ctx || ctx.finished) return;
      const cleanChunk = stripAnsi(rawData);
      if (!cleanChunk) return;
      ctx.run.output = appendCappedOutput(ctx.run.output, cleanChunk);
      ctx.run.durationMs = Math.max(0, Date.now() - ctx.startedAtMs);
      bridge.emitEvent("task.output", {
        runId: ctx.run.runId,
        name: ctx.run.name,
        command: ctx.run.command,
        chunk: cleanChunk,
        totalBytes: Buffer.byteLength(ctx.run.output, "utf8")
      });
      for (const streamState of ctx.streams) {
        pushToStream(streamState, cleanChunk);
      }
      return;
    }
    if (msg.kind === "host-stream.end" && msg.source === "terminal") {
      const terminalId = String(msg.streamId || "");
      const ctx = runsByTerminal.get(terminalId);
      const resultObj = isRecord(msg.result) ? msg.result : null;
      if (!ctx) {
        if (terminalId) {
          earlyExitByTerminal.set(terminalId, {
            exitCode: typeof resultObj?.exitCode === "number" ? resultObj.exitCode : 1,
            signal: typeof resultObj?.signal === "string" ? resultObj.signal : null
          });
        }
        return;
      }
      const exitCode = typeof resultObj?.exitCode === "number" ? resultObj.exitCode : null;
      const status = ctx.stopped ? "stopped" : exitCode === 0 ? "passed" : "failed";
      finalizeRun(ctx, status, exitCode);
      return;
    }
    if (msg.kind === "stream.open" && typeof msg.streamId === "string" && typeof msg.method === "string") {
      void handleStreamOpen(msg.streamId, msg.method, msg.params);
      return;
    }
    if (msg.kind === "stream.ack" && typeof msg.streamId === "string") {
      const state = activeStreams.get(msg.streamId);
      if (state) {
        state.ackedBytes += Number(msg.bytes) || 0;
        drainStream(state);
      }
      return;
    }
    if (msg.kind === "stream.cancel" && typeof msg.streamId === "string") {
      const state = activeStreams.get(msg.streamId);
      if (state) {
        state.cancelled = true;
        state.queue = [];
        state.ctx?.streams.delete(state);
        activeStreams.delete(msg.streamId);
      }
      return;
    }
    if (typeof msg.id === "string" && typeof msg.method === "string") {
      try {
        const result = await handleRpc(msg.method, msg.params);
        process.send?.({ id: msg.id, ok: true, result });
      } catch (error) {
        process.send?.({
          id: msg.id,
          ok: false,
          error: { code: "WORKER_ERROR", message: getErrorMessage(error) }
        });
      }
    }
  })();
});
