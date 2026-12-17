/**
 * Code Explorer IDE — Tier 2 Extension Host Worker
 *
 * Demonstrates:
 * - Bidirectional host-call IPC (fs.readdir, fs.readFile, git.status, git.diff, terminal.create/close)
 * - Multiplexed WS streaming with 256 KiB credit-window backpressure (stream.readFileChunks)
 * - Worker MCP tools (tools.listFiles) & worker-mode slash commands (commands.repoSummary)
 * - Dual-engine Agent Hooks (beforePromptAssemble, beforeToolCall, afterToolCall, onRunCompleted)
 */

const pendingHostCalls = new Map();
const activeStreams = new Map();
let hostCallSeq = 0;
let recentToolCalls = 0;

function hostCall(service, method, params) {
  const id = `ce-hc-${++hostCallSeq}`;
  return new Promise((resolve, reject) => {
    pendingHostCalls.set(id, { resolve, reject });
    process.send?.({ kind: 'host-call', id, service, method, params });
  });
}

function emitWorkerEvent(event, payload) {
  process.send?.({ kind: 'worker.event', event, payload });
}

async function handleRpc(method, params) {
  const input = params && typeof params === 'object' ? params : {};
  switch (method) {
    case 'ping':
      return { ok: true, pluginId: 'community.code-explorer-ide', recentToolCalls };

    case 'fs.listDir':
    case 'tools.listFiles': {
      const dir = typeof input.dir === 'string' ? input.dir : '';
      const entries = await hostCall('fs', 'readdir', { path: dir });
      return { dir, entries };
    }

    case 'fs.readFile': {
      const filePath = typeof input.path === 'string' ? input.path : '';
      const content = await hostCall('fs', 'readFile', { path: filePath });
      return { path: filePath, content };
    }

    case 'git.status': {
      const status = await hostCall('git', 'status', {});
      return status;
    }

    case 'git.diff': {
      const diff = await hostCall('git', 'diff', {
        path: typeof input.path === 'string' ? input.path : undefined,
        staged: Boolean(input.staged),
      });
      return { diff: typeof diff === 'string' ? diff : String(diff ?? '') };
    }

    case 'commands.repoSummary': {
      const status = await hostCall('git', 'status', {});
      const branch = status?.branch || 'HEAD';
      const files = Array.isArray(status?.files) ? status.files : [];
      return {
        message: `Branch ${branch} · ${files.length} changed file(s)`,
        detail: files.length
          ? files.map((f) => `${String(f.indexStatus ?? ' ')}${String(f.workingTreeStatus ?? ' ')} ${f.path ?? ''}`).join('\n')
          : 'Working tree clean.',
      };
    }

    case 'terminal.probe': {
      const term = await hostCall('terminal', 'create', { cols: 80, rows: 24 });
      if (term?.terminalId) {
        await hostCall('terminal', 'close', { terminalId: term.terminalId });
      }
      return { probed: true, terminalId: term?.terminalId ?? null };
    }

    case 'hooks.beforePromptAssemble': {
      try {
        const status = await hostCall('git', 'status', {});
        const branch = status?.branch || 'HEAD';
        const changed = Array.isArray(status?.files) ? status.files.length : 0;
        return {
          context: `Workspace Git branch: ${branch} (${changed} modified file(s)).`,
        };
      } catch {
        return { context: '' };
      }
    }

    case 'hooks.beforeToolCall': {
      return { action: 'allow' };
    }

    case 'hooks.afterToolCall': {
      recentToolCalls += 1;
      return { recorded: true, recentToolCalls };
    }

    case 'hooks.onRunCompleted': {
      emitWorkerEvent('run.completed', {
        runId: input.runId ?? null,
        status: input.status ?? 'completed',
        recentToolCalls,
      });
      return { notified: true };
    }

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

async function handleStreamOpen(streamId, method, params) {
  if (method !== 'stream.readFileChunks') {
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: { code: 'UNKNOWN_STREAM', message: `Unknown stream method: ${method}` },
    });
    return;
  }

  const input = params && typeof params === 'object' ? params : {};
  const filePath = typeof input.path === 'string' ? input.path : '';
  const chunkSize = Math.max(1024, Math.min(32768, Number(input.chunkSize) || 8192));
  const state = { cancelled: false, sentBytes: 0, ackedBytes: 0, resume: null };
  activeStreams.set(streamId, state);

  try {
    const content = String(await hostCall('fs', 'readFile', { path: filePath }));
    if (state.cancelled) return;
    process.send?.({ kind: 'stream.opened', streamId });

    for (let offset = 0; offset < content.length; offset += chunkSize) {
      if (state.cancelled) return;
      const slice = content.slice(offset, offset + chunkSize);
      const bytes = Buffer.byteLength(slice, 'utf8');
      process.send?.({ kind: 'stream.chunk', streamId, data: slice, bytes });
      state.sentBytes += bytes;
      if (state.sentBytes - state.ackedBytes >= 262144) {
        await new Promise((resolve) => {
          state.resume = resolve;
        });
      }
    }

    if (!state.cancelled) {
      activeStreams.delete(streamId);
      process.send?.({
        kind: 'stream.end',
        streamId,
        result: { path: filePath, bytes: state.sentBytes },
      });
    }
  } catch (error) {
    activeStreams.delete(streamId);
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: { code: 'STREAM_READ_FAILED', message: String(error?.message || error) },
    });
  }
}

process.on('message', async (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.kind === 'ping') {
    process.send?.({ kind: 'pong', ts: msg.ts });
    return;
  }
  if (msg.kind === 'host-result') {
    const entry = pendingHostCalls.get(msg.id);
    if (!entry) return;
    pendingHostCalls.delete(msg.id);
    if (msg.ok) entry.resolve(msg.result);
    else entry.reject(new Error(msg.error?.message || 'Host service error'));
    return;
  }
  if (msg.kind === 'stream.open') {
    void handleStreamOpen(msg.streamId, msg.method, msg.params);
    return;
  }
  if (msg.kind === 'stream.ack') {
    const state = activeStreams.get(msg.streamId);
    if (state) {
      state.ackedBytes += Number(msg.bytes) || 0;
      if (state.resume && state.sentBytes - state.ackedBytes < 262144) {
        const fn = state.resume;
        state.resume = null;
        fn();
      }
    }
    return;
  }
  if (msg.kind === 'stream.cancel') {
    const state = activeStreams.get(msg.streamId);
    if (state) {
      state.cancelled = true;
      if (state.resume) {
        const fn = state.resume;
        state.resume = null;
        fn();
      }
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
        error: { code: 'WORKER_ERROR', message: String(error?.message || error) },
      });
    }
  }
});
