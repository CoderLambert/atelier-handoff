/**
 * @file Code Explorer IDE — Tier 2 Extension Host Worker 主入口。
 * @implementation 复用 @atelier/plugin-sdk/worker 宿主通信底座，提供文件读写/目录监听协调、Git 查询、流式分块读取、有界全局搜索替换与双引擎 Agent Hook。
 * @updated 2026-12-26T11:55:00-06:00
 */
import { createWorkerHostBridge, type HostCallResultMessage } from '@atelier/plugin-sdk/worker';
import {
  extractTouchedPathsFromToolInput,
  mergeAiTouchedFiles,
  type AiTouchedFileEntry,
} from './ai-activity-utils.js';
import {
  listAllFiles,
  normalizeRelativePath,
  replaceWorkspace,
  searchWorkspace,
  sortDirEntries,
  statIfExists,
  type HostDirEntry,
  type HostStatResult,
} from './workspace-ops.js';

interface StreamState {
  cancelled: boolean;
  sentBytes: number;
  ackedBytes: number;
  resume: (() => void) | null;
}

interface GitStatusPayload {
  branch?: string;
  files?: Array<{
    indexStatus?: string;
    workingTreeStatus?: string;
    path?: string;
  }>;
  [key: string]: unknown;
}

interface GitCommitPayload {
  oid?: string;
  summary?: string;
  author?: string;
  [key: string]: unknown;
}

const bridge = createWorkerHostBridge({
  idPrefix: 'ce-hc',
  timeoutMs: 30_000,
  respectEnvTimeout: true,
});

const activeStreams = new Map<string, StreamState>();
let recentToolCalls = 0;
const pendingAiToolPaths = new Map<string, string[][]>();
let aiTouchedFiles: AiTouchedFileEntry[] = [];
const MAX_WATCHED_DIRS = 12;
const watchedFileSet = new Set<string>();
const activeDirWatchers = new Map<string, string>();
const pendingWatchChanges = new Map<string, 'rename' | 'change'>();
let watchFlushTimer: ReturnType<typeof setTimeout> | null = null;
let watchGeneration = 0;
let watchReconcileChain: Promise<unknown> = Promise.resolve();

process.on('disconnect', () => {
  bridge.dispose('Worker IPC channel disconnected.');
});

function normalizeWatchedRelPath(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
}

function parentDirOf(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx >= 0 ? relPath.slice(0, idx) : '';
}

function scheduleFlushWatchChanges(): void {
  if (watchFlushTimer) return;
  watchFlushTimer = setTimeout(() => {
    watchFlushTimer = null;
    if (pendingWatchChanges.size === 0) return;
    const changes = Array.from(pendingWatchChanges.entries()).map(([path, eventType]) => ({
      path,
      eventType,
    }));
    pendingWatchChanges.clear();
    bridge.emitEvent('workspace.filesChanged', { changes });
  }, 120);
}

async function runReconcileWatchedFiles(
  rawPaths: unknown,
  generation: number,
): Promise<{ watchedFiles: number; watchedDirs: number }> {
  if (generation !== watchGeneration) {
    return {
      watchedFiles: watchedFileSet.size,
      watchedDirs: activeDirWatchers.size,
    };
  }
  watchedFileSet.clear();
  const neededDirs = new Set<string>();
  if (Array.isArray(rawPaths)) {
    for (const raw of rawPaths) {
      const norm = normalizeWatchedRelPath(raw);
      if (!norm) continue;
      watchedFileSet.add(norm);
      if (neededDirs.size < MAX_WATCHED_DIRS) {
        neededDirs.add(parentDirOf(norm));
      }
    }
  }

  for (const [dir, subId] of Array.from(activeDirWatchers.entries())) {
    if (!neededDirs.has(dir)) {
      activeDirWatchers.delete(dir);
      try {
        await bridge.hostCall('fs', 'unwatch', { subscriptionId: subId });
      } catch {
        // Ignore already-closed watcher handles.
      }
    }
  }

  for (const dir of neededDirs) {
    if (generation !== watchGeneration) break;
    if (activeDirWatchers.has(dir)) continue;
    try {
      const res = await bridge.hostCall<{ subscriptionId?: string }>('fs', 'watch', { path: dir });
      if (res && typeof res.subscriptionId === 'string') {
        if (generation !== watchGeneration) {
          try {
            await bridge.hostCall('fs', 'unwatch', { subscriptionId: res.subscriptionId });
          } catch {
            // Ignore cleanup failure on superseded watch handle.
          }
          break;
        }
        activeDirWatchers.set(dir, res.subscriptionId);
      }
    } catch {
      // Directory may not exist yet or watcher quota reached; ignore gracefully.
    }
  }

  return {
    watchedFiles: watchedFileSet.size,
    watchedDirs: activeDirWatchers.size,
  };
}

function reconcileWatchedFiles(
  rawPaths: unknown,
): Promise<{ watchedFiles: number; watchedDirs: number }> {
  const generation = ++watchGeneration;
  const task = watchReconcileChain.then(
    () => runReconcileWatchedFiles(rawPaths, generation),
    () => runReconcileWatchedFiles(rawPaths, generation),
  );
  watchReconcileChain = task.catch(() => {});
  return task;
}

async function handleRpc(method: string, params: unknown): Promise<unknown> {
  const input: Record<string, unknown> =
    params && typeof params === 'object' && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : {};
  switch (method) {
    case 'ping':
      return { ok: true, pluginId: 'community.code-explorer-ide', recentToolCalls };

    case 'fs.listAllFiles':
      return await listAllFiles(bridge, input);

    case 'fs.listDir':
    case 'tools.listFiles': {
      const rawDir = typeof input.dir === 'string' ? input.dir.trim() : '';
      const dir = rawDir ? normalizeRelativePath(rawDir, 'dir') : '';
      const rawEntries = await bridge.hostCall<HostDirEntry[]>('fs', 'readdir', { path: dir });
      const entries = sortDirEntries(rawEntries).filter((e) => e?.name !== '.git');
      return { dir, entries };
    }

    case 'fs.readFile': {
      const filePath = normalizeRelativePath(input.path, 'path');
      const content = await bridge.hostCall<string>('fs', 'readFile', { path: filePath });
      return { path: filePath, content };
    }

    case 'fs.stat': {
      const filePath = normalizeRelativePath(input.path, 'path');
      const stat = await bridge.hostCall<HostStatResult>('fs', 'stat', { path: filePath });
      return { path: filePath, ...(stat && typeof stat === 'object' ? stat : {}) };
    }

    case 'fs.writeFile': {
      const filePath = normalizeRelativePath(input.path, 'path');
      if (typeof input.content !== 'string') {
        throw new Error('content must be a string');
      }
      if (typeof input.expectedMtimeMs === 'number' && Number.isFinite(input.expectedMtimeMs)) {
        const currentStat = await statIfExists(bridge, filePath);
        if (
          currentStat &&
          typeof currentStat.mtimeMs === 'number' &&
          Math.abs(currentStat.mtimeMs - input.expectedMtimeMs) > 1
        ) {
          throw new Error(`File modified on disk since last read: ${filePath}`);
        }
      }
      const written = await bridge.hostCall<{ bytesWritten?: number }>('fs', 'writeFile', {
        path: filePath,
        content: input.content,
      });
      const updatedStat = await statIfExists(bridge, filePath);
      return {
        path: filePath,
        size: Number(
          updatedStat?.size ?? written?.bytesWritten ?? Buffer.byteLength(input.content, 'utf8'),
        ),
        ...(typeof updatedStat?.mtimeMs === 'number' ? { mtimeMs: updatedStat.mtimeMs } : {}),
      };
    }

    case 'fs.createFile': {
      const filePath = normalizeRelativePath(input.path, 'path');
      const existing = await statIfExists(bridge, filePath);
      if (existing) {
        throw new Error(`File or directory already exists: ${filePath}`);
      }
      const content = typeof input.content === 'string' ? input.content : '';
      const written = await bridge.hostCall<{ bytesWritten?: number }>('fs', 'writeFile', {
        path: filePath,
        content,
      });
      return {
        path: filePath,
        created: true,
        bytesWritten: Number(written?.bytesWritten ?? Buffer.byteLength(content, 'utf8')),
      };
    }

    case 'fs.createDir': {
      const dirPath = normalizeRelativePath(input.path, 'path');
      const existing = await statIfExists(bridge, dirPath);
      if (existing) {
        throw new Error(`File or directory already exists: ${dirPath}`);
      }
      await bridge.hostCall('fs', 'mkdir', { path: dirPath });
      return { path: dirPath, created: true };
    }

    case 'fs.rename': {
      const fromPath = normalizeRelativePath(input.fromPath, 'fromPath');
      const toPath = normalizeRelativePath(input.toPath, 'toPath');
      if (fromPath === toPath) {
        return { fromPath, toPath, unchanged: true };
      }
      const isCaseOnlyRename = fromPath.toLowerCase() === toPath.toLowerCase();
      if (isCaseOnlyRename) {
        const slashIdx = toPath.lastIndexOf('/');
        const parentDir = slashIdx >= 0 ? toPath.slice(0, slashIdx) : '';
        const targetName = slashIdx >= 0 ? toPath.slice(slashIdx + 1) : toPath;
        const siblings = await bridge.hostCall<HostDirEntry[]>('fs', 'readdir', {
          path: parentDir,
        });
        if (Array.isArray(siblings) && siblings.some((entry) => entry?.name === targetName)) {
          throw new Error(`Destination already exists: ${toPath}`);
        }
      } else {
        const existing = await statIfExists(bridge, toPath);
        if (existing) {
          throw new Error(`Destination already exists: ${toPath}`);
        }
      }
      await bridge.hostCall('fs', 'rename', { fromPath, toPath });
      return { fromPath, toPath, unchanged: false };
    }

    case 'fs.copy': {
      const fromPath = normalizeRelativePath(input.fromPath, 'fromPath');
      const toPath = normalizeRelativePath(input.toPath, 'toPath');
      if (fromPath === toPath || toPath.startsWith(`${fromPath}/`)) {
        throw new Error('Cannot copy an item into itself.');
      }
      const res = await bridge.hostCall<{ kind?: string; copiedCount?: number }>('fs', 'copy', {
        fromPath,
        toPath,
      });
      return {
        fromPath,
        toPath,
        kind: res?.kind === 'directory' ? 'directory' : 'file',
        copiedCount: typeof res?.copiedCount === 'number' ? res.copiedCount : 1,
      };
    }

    case 'fs.reveal': {
      const rawPath = typeof input.path === 'string' ? input.path.trim() : '';
      const targetPath = rawPath ? normalizeRelativePath(rawPath, 'path') : '';
      await bridge.hostCall('fs', 'reveal', { path: targetPath });
      return { path: targetPath, revealed: true };
    }

    case 'fs.delete': {
      const targetPath = normalizeRelativePath(input.path, 'path');
      const info = await bridge.hostCall<HostStatResult>('fs', 'stat', { path: targetPath });
      if (info?.isDirectory) {
        await bridge.hostCall('fs', 'rm', {
          path: targetPath,
          recursive: Boolean(input.recursive),
        });
        return { path: targetPath, deleted: true, kind: 'directory' };
      }
      await bridge.hostCall('fs', 'unlink', { path: targetPath });
      return { path: targetPath, deleted: true, kind: 'file' };
    }

    case 'git.status':
      return await bridge.hostCall<GitStatusPayload>('git', 'status', {});

    case 'git.diff': {
      const rawPath = typeof input.path === 'string' ? input.path.trim() : '';
      const targetPath = rawPath ? normalizeRelativePath(rawPath, 'path') : undefined;
      const diff = await bridge.hostCall<unknown>('git', 'diff', {
        path: targetPath,
        staged: Boolean(input.staged),
      });
      return { diff: typeof diff === 'string' ? diff : String(diff ?? '') };
    }

    case 'git.log': {
      const limit = Math.max(1, Math.min(100, Number(input.limit) || 30));
      const skip = Math.max(0, Math.trunc(Number(input.skip) || 0));
      const targetPath =
        typeof input.path === 'string' && input.path.trim()
          ? normalizeRelativePath(input.path, 'path')
          : undefined;
      const commits = await bridge.hostCall<GitCommitPayload[]>('git', 'log', {
        limit,
        ...(skip > 0 ? { skip } : {}),
        ...(targetPath ? { path: targetPath } : {}),
      });
      return { commits: Array.isArray(commits) ? commits : [] };
    }

    case 'git.commitDiff': {
      const oid = typeof input.oid === 'string' ? input.oid.trim() : '';
      if (!oid) {
        throw new Error('Commit oid is required.');
      }
      if (!/^[0-9a-f]{4,40}$/iu.test(oid)) {
        throw new Error(`Invalid commit oid: ${oid}`);
      }
      const targetPath =
        typeof input.path === 'string' && input.path.trim()
          ? normalizeRelativePath(input.path, 'path')
          : undefined;
      const compareWithWorkingTree = Boolean(input.compareWithWorkingTree);
      return await bridge.hostCall('git', 'commitDiff', {
        oid,
        ...(targetPath ? { path: targetPath } : {}),
        ...(compareWithWorkingTree ? { compareWithWorkingTree: true } : {}),
      });
    }

    case 'search.grep':
    case 'tools.searchCode':
      return await searchWorkspace(bridge, input);

    case 'search.replace':
      return await replaceWorkspace(bridge, input);

    case 'commands.searchCode': {
      const query =
        typeof input.args === 'string' ? input.args.trim() : String(input.query || '').trim();
      if (!query) {
        return {
          message: 'Usage: /search <keyword>',
          detail: 'Provide a search term to scan workspace files.',
        };
      }
      const res = await searchWorkspace(bridge, { query, maxMatches: 30 });
      const detail = res.matches.length
        ? res.matches.map((m) => `${m.path}:${m.line}  ${m.preview}`).join('\n')
        : `No matches found in ${res.scannedFiles} scanned file(s).`;
      return {
        message: `Search "${query}" · ${res.matches.length} match(es)${res.truncated ? '+' : ''} (${res.scannedFiles} files)`,
        detail,
      };
    }

    case 'commands.recentCommits': {
      const commits = await bridge.hostCall<GitCommitPayload[]>('git', 'log', { limit: 12 });
      const list = Array.isArray(commits) ? commits : [];
      return {
        message: `Recent ${list.length} commit(s)`,
        detail: list.length
          ? list
              .map(
                (c) =>
                  `${String(c.oid || '').slice(0, 7)}  ${c.summary || ''}  (${c.author || 'unknown'})`,
              )
              .join('\n')
          : 'No commits found.',
      };
    }

    case 'commands.repoSummary': {
      const status = await bridge.hostCall<GitStatusPayload>('git', 'status', {});
      const branch = status?.branch || 'HEAD';
      const files = Array.isArray(status?.files) ? status.files : [];
      return {
        message: `Branch ${branch} · ${files.length} changed file(s)`,
        detail: files.length
          ? files
              .map(
                (f) =>
                  `${String(f.indexStatus ?? ' ')}${String(f.workingTreeStatus ?? ' ')} ${f.path ?? ''}`,
              )
              .join('\n')
          : 'Working tree clean.',
      };
    }

    case 'terminal.probe': {
      const term = await bridge.hostCall<{ terminalId?: string }>('terminal', 'create', {
        cols: 80,
        rows: 24,
      });
      if (term?.terminalId) {
        await bridge.hostCall('terminal', 'close', { terminalId: term.terminalId });
      }
      return { probed: true, terminalId: term?.terminalId ?? null };
    }

    case 'hooks.beforePromptAssemble': {
      try {
        const status = await bridge.hostCall<GitStatusPayload>('git', 'status', {});
        const branch = status?.branch || 'HEAD';
        const files = Array.isArray(status?.files) ? status.files : [];
        const preview = files
          .slice(0, 8)
          .map((f) => f.path)
          .filter(Boolean)
          .join(', ');
        const suffix = files.length > 8 ? ` (+${files.length - 8} more)` : '';
        return {
          context: preview
            ? `Workspace Git branch: ${branch} (${files.length} modified: ${preview}${suffix}).`
            : `Workspace Git branch: ${branch} (clean working tree).`,
        };
      } catch {
        return { context: '' };
      }
    }

    case 'activity.getAiTouchedFiles':
      return { files: aiTouchedFiles };

    case 'fs.setWatchedFiles':
      return await reconcileWatchedFiles(input.paths);

    case 'activity.clearAiTouchedFiles': {
      aiTouchedFiles = [];
      pendingAiToolPaths.clear();
      bridge.emitEvent('workspace.aiTouched', { files: aiTouchedFiles, latestPaths: [] });
      return { cleared: true };
    }

    case 'hooks.beforeToolCall': {
      const toolName = typeof input.toolName === 'string' ? input.toolName : '';
      const runId = typeof input.runId === 'string' ? input.runId : '';
      const toolCallId = typeof input.toolCallId === 'string' ? input.toolCallId.trim() : '';
      const workspacePath = typeof input.workspacePath === 'string' ? input.workspacePath : '';
      const touched = extractTouchedPathsFromToolInput(toolName, input.toolInput, workspacePath);
      if (touched.length > 0) {
        const key = toolCallId ? `call:${runId}:${toolCallId}` : `fifo:${runId}:${toolName}`;
        const prev = pendingAiToolPaths.get(key) || [];
        prev.push(touched);
        if (prev.length > 32) {
          prev.splice(0, prev.length - 32);
        }
        pendingAiToolPaths.set(key, prev);
        if (pendingAiToolPaths.size > 128) {
          const oldestKey = pendingAiToolPaths.keys().next().value;
          if (oldestKey !== undefined) pendingAiToolPaths.delete(oldestKey);
        }
      }
      return { action: 'allow' };
    }

    case 'hooks.afterToolCall': {
      recentToolCalls += 1;
      const toolName = typeof input.toolName === 'string' ? input.toolName : '';
      const runId = typeof input.runId === 'string' ? input.runId : '';
      const toolCallId = typeof input.toolCallId === 'string' ? input.toolCallId.trim() : '';
      const callKey = toolCallId ? `call:${runId}:${toolCallId}` : '';
      const key =
        callKey && pendingAiToolPaths.has(callKey) ? callKey : `fifo:${runId}:${toolName}`;
      const queue = pendingAiToolPaths.get(key);
      const batch = queue && queue.length > 0 ? queue.shift() : [];
      if (queue && queue.length === 0) {
        pendingAiToolPaths.delete(key);
      }
      if (input.ok === true && Array.isArray(batch) && batch.length > 0) {
        aiTouchedFiles = mergeAiTouchedFiles(aiTouchedFiles, batch, {
          toolName,
          runId: runId || null,
          at: Date.now(),
        });
        bridge.emitEvent('workspace.aiTouched', {
          files: aiTouchedFiles,
          latestPaths: batch,
        });
      }
      bridge.emitEvent('workspace.activity', {
        recentToolCalls,
        toolName: toolName || null,
      });
      return { recorded: true, recentToolCalls };
    }

    case 'hooks.onRunCompleted': {
      const completedRunId = typeof input.runId === 'string' ? input.runId : '';
      if (completedRunId) {
        for (const pendingKey of Array.from(pendingAiToolPaths.keys())) {
          if (
            pendingKey.startsWith(`call:${completedRunId}:`) ||
            pendingKey.startsWith(`fifo:${completedRunId}:`)
          ) {
            pendingAiToolPaths.delete(pendingKey);
          }
        }
      }
      bridge.emitEvent('run.completed', {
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

async function handleStreamOpen(streamId: string, method: string, params: unknown): Promise<void> {
  if (method !== 'stream.readFileChunks') {
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: { code: 'UNKNOWN_STREAM', message: `Unknown stream method: ${method}` },
    });
    return;
  }

  const input: Record<string, unknown> =
    params && typeof params === 'object' && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : {};
  let filePath = '';
  try {
    filePath = normalizeRelativePath(input.path, 'path');
  } catch (error) {
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: {
        code: 'INVALID_PATH',
        message: error instanceof Error ? error.message : String(error),
      },
    });
    return;
  }
  const chunkSize = Math.max(1024, Math.min(32768, Number(input.chunkSize) || 8192));
  const state: StreamState = { cancelled: false, sentBytes: 0, ackedBytes: 0, resume: null };
  activeStreams.set(streamId, state);

  try {
    const content = String(await bridge.hostCall<string>('fs', 'readFile', { path: filePath }));
    if (state.cancelled) return;
    process.send?.({ kind: 'stream.opened', streamId });

    for (let offset = 0; offset < content.length; offset += chunkSize) {
      if (state.cancelled) return;
      const slice = content.slice(offset, offset + chunkSize);
      const bytes = Buffer.byteLength(slice, 'utf8');
      process.send?.({ kind: 'stream.chunk', streamId, data: slice, bytes });
      state.sentBytes += bytes;
      if (state.sentBytes - state.ackedBytes >= 262144) {
        await new Promise<void>((resolve) => {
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
      error: {
        code: 'STREAM_READ_FAILED',
        message: error instanceof Error ? error.message : String(error),
      },
    });
  }
}

process.on('message', async (rawMsg: unknown) => {
  if (!rawMsg || typeof rawMsg !== 'object') return;
  const msg = rawMsg as Record<string, unknown>;
  if (msg.kind === 'host-event' && msg.service === 'fs.watch') {
    const data =
      msg.data && typeof msg.data === 'object' ? (msg.data as Record<string, unknown>) : null;
    const changedPath = normalizeWatchedRelPath(data?.path);
    if (changedPath && watchedFileSet.has(changedPath)) {
      const eventType = data?.eventType === 'rename' ? 'rename' : 'change';
      pendingWatchChanges.set(changedPath, eventType);
      scheduleFlushWatchChanges();
    }
    return;
  }
  if (msg.kind === 'host-result' && typeof msg.id === 'string') {
    bridge.handleHostResult(msg as unknown as HostCallResultMessage);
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
      if (state.resume && state.sentBytes - state.ackedBytes < 262144) {
        const fn = state.resume;
        state.resume = null;
        fn();
      }
    }
    return;
  }
  if (msg.kind === 'stream.cancel' && typeof msg.streamId === 'string') {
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
        error: {
          code: 'WORKER_ERROR',
          message: error instanceof Error ? error.message : String(error),
        },
      });
    }
  }
});
