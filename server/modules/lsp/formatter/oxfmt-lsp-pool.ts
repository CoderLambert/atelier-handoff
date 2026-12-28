/**
 * @file 维护按工作区复用的常驻 `oxfmt --lsp` 格式化客户端池。
 * @implementation 直接基于 vscode-jsonrpc 与 vscode-languageserver-protocol 驱动标准 stdio `oxfmt --lsp`（无文件监听开销、无 workspace/configuration 竞态），提供单客户端串行队列、空闲 TTL 自动回收、故障剔除与超时/AbortSignal 保护；失败时返回 null 交由上层无缝回退至 `--stdin-filepath` 子进程。
 * @updated 2026-12-28T11:15:00-08:00
 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CancellationTokenSource,
  StreamMessageReader,
  StreamMessageWriter,
  createMessageConnection,
  type MessageConnection,
} from 'vscode-jsonrpc/node';
import {
  DidChangeTextDocumentNotification,
  DidOpenTextDocumentNotification,
  DocumentFormattingRequest,
  ExitNotification,
  InitializeRequest,
  InitializedNotification,
  ShutdownRequest,
} from 'vscode-languageserver-protocol';
import type { LspTextEdit } from '#shared/lsp/index.js';
import { buildSafeSpawnCommand } from '#server/infra/platform/toolchain-paths.js';
import type { ResolvedExtensionExecutable } from '#server/modules/editor-extensions/index.js';
import { languageIdForPath } from '../registry.js';

const MAX_OXFMT_LSP_CLIENTS = 8;
const OXFMT_LSP_IDLE_TTL_MS = 5 * 60_000;
const OXFMT_LSP_SHUTDOWN_TIMEOUT_MS = 1_500;

interface OxfmtLspSession {
  format(params: {
    readonly relativePath: string;
    readonly content: string;
    readonly tabSize: number;
    readonly insertSpaces: boolean;
    readonly signal: AbortSignal;
  }): Promise<readonly LspTextEdit[] | null>;
  dispose(): Promise<void>;
}

interface PooledOxfmtClient {
  readonly key: string;
  readonly sessionPromise: Promise<OxfmtLspSession>;
  tail: Promise<void>;
  idleTimer: NodeJS.Timeout | null;
  broken: boolean;
}

const pool = new Map<string, PooledOxfmtClient>();

function buildPoolKey(
  projectId: string,
  projectRoot: string,
  resolved: ResolvedExtensionExecutable,
): string {
  return [projectId, projectRoot, resolved.command, ...resolved.args].join('\0');
}

function clearIdleTimer(entry: PooledOxfmtClient): void {
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
    entry.idleTimer = null;
  }
}

function evictEntry(entry: PooledOxfmtClient): void {
  clearIdleTimer(entry);
  if (pool.get(entry.key) === entry) {
    pool.delete(entry.key);
  }
  void entry.sessionPromise.then((session) => session.dispose()).catch(() => undefined);
}

function touchIdleTimer(entry: PooledOxfmtClient): void {
  clearIdleTimer(entry);
  entry.idleTimer = setTimeout(() => {
    evictEntry(entry);
  }, OXFMT_LSP_IDLE_TTL_MS);
  entry.idleTimer.unref();
}

async function createOxfmtLspSession(params: {
  readonly projectRoot: string;
  readonly resolved: ResolvedExtensionExecutable;
  readonly onBroken: () => void;
}): Promise<OxfmtLspSession> {
  const spawnSpec = buildSafeSpawnCommand(params.resolved.command, [
    ...params.resolved.args,
    '--lsp',
  ]);
  const proc = spawn(spawnSpec.command, [...spawnSpec.args], {
    cwd: params.projectRoot,
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: false,
    ...(spawnSpec.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    windowsHide: true,
  });

  if (!proc.stdin || !proc.stdout) {
    proc.kill('SIGKILL');
    throw new Error('Failed to open stdio pipes for oxfmt --lsp');
  }

  // Drain stderr to avoid blocking the child process pipe buffer.
  proc.stderr?.resume();

  let disposed = false;
  const openVersions = new Map<string, number>();
  const connection: MessageConnection = createMessageConnection(
    new StreamMessageReader(proc.stdout),
    new StreamMessageWriter(proc.stdin),
  );

  proc.once('error', () => {
    if (!disposed) params.onBroken();
  });
  proc.once('exit', () => {
    if (!disposed) params.onBroken();
  });

  const killProcess = () => {
    try {
      proc.kill('SIGKILL');
    } catch {
      // Ignore already-exited process.
    }
  };

  try {
    connection.listen();
    const rootUri = pathToFileURL(params.projectRoot).href;
    const initResult = await connection.sendRequest(InitializeRequest.type, {
      processId: process.pid,
      rootUri,
      workspaceFolders: [{ uri: rootUri, name: 'oxfmt' }],
      capabilities: {},
    });
    if (!initResult.capabilities?.documentFormattingProvider) {
      throw new Error('oxfmt --lsp did not advertise documentFormattingProvider');
    }
    await connection.sendNotification(InitializedNotification.type, {});
  } catch (error) {
    disposed = true;
    connection.dispose();
    killProcess();
    throw error;
  }

  return {
    async format(req) {
      if (disposed || req.signal.aborted) return null;
      const uri = pathToFileURL(resolve(params.projectRoot, req.relativePath)).href;
      const prevVersion = openVersions.get(uri);
      if (prevVersion === undefined) {
        openVersions.set(uri, 1);
        await connection.sendNotification(DidOpenTextDocumentNotification.type, {
          textDocument: {
            uri,
            languageId: languageIdForPath(req.relativePath) ?? 'plaintext',
            version: 1,
            text: req.content,
          },
        });
      } else {
        const nextVersion = prevVersion + 1;
        openVersions.set(uri, nextVersion);
        await connection.sendNotification(DidChangeTextDocumentNotification.type, {
          textDocument: { uri, version: nextVersion },
          contentChanges: [{ text: req.content }],
        });
      }

      if (disposed || req.signal.aborted) return null;

      const cts = new CancellationTokenSource();
      const onAbort = () => cts.cancel();
      req.signal.addEventListener('abort', onAbort, { once: true });
      try {
        const raw = await connection.sendRequest(
          DocumentFormattingRequest.type,
          {
            textDocument: { uri },
            options: {
              tabSize: req.tabSize,
              insertSpaces: req.insertSpaces,
            },
          },
          cts.token,
        );
        if (raw === null || raw === undefined) return [];
        if (!Array.isArray(raw)) return null;
        return raw.map((edit) => ({
          range: {
            line: edit.range.start.line + 1,
            column: edit.range.start.character + 1,
            endLine: edit.range.end.line + 1,
            endColumn: edit.range.end.character + 1,
          },
          newText: edit.newText,
        }));
      } finally {
        req.signal.removeEventListener('abort', onAbort);
        cts.dispose();
      }
    },

    async dispose() {
      if (disposed) return;
      disposed = true;
      try {
        const timer = setTimeout(killProcess, OXFMT_LSP_SHUTDOWN_TIMEOUT_MS);
        timer.unref();
        try {
          await connection.sendRequest(ShutdownRequest.type);
          await connection.sendNotification(ExitNotification.type);
        } catch {
          killProcess();
        } finally {
          clearTimeout(timer);
        }
      } finally {
        connection.dispose();
        killProcess();
      }
    },
  };
}

function getOrCreatePooledClient(params: {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly resolved: ResolvedExtensionExecutable;
}): PooledOxfmtClient {
  const key = buildPoolKey(params.projectId, params.projectRoot, params.resolved);
  const existing = pool.get(key);
  if (existing && !existing.broken) {
    pool.delete(key);
    pool.set(key, existing);
    touchIdleTimer(existing);
    return existing;
  }
  if (existing) {
    evictEntry(existing);
  }

  while (pool.size >= MAX_OXFMT_LSP_CLIENTS) {
    const oldest = pool.values().next().value;
    if (!oldest) break;
    evictEntry(oldest);
  }

  let entryRef: PooledOxfmtClient | null = null;
  const sessionPromise = createOxfmtLspSession({
    projectRoot: params.projectRoot,
    resolved: params.resolved,
    onBroken: () => {
      if (entryRef) {
        entryRef.broken = true;
        evictEntry(entryRef);
      }
    },
  });

  const entry: PooledOxfmtClient = {
    key,
    sessionPromise,
    tail: Promise.resolve(),
    idleTimer: null,
    broken: false,
  };
  entryRef = entry;
  pool.set(key, entry);
  touchIdleTimer(entry);

  void sessionPromise.catch(() => {
    entry.broken = true;
    evictEntry(entry);
  });

  return entry;
}

function createCombinedSignal(
  timeoutMs: number,
  outerSignal?: AbortSignal,
): { readonly signal: AbortSignal; readonly cleanup: () => void } {
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort(outerSignal?.reason);
  if (outerSignal) {
    if (outerSignal.aborted) {
      controller.abort(outerSignal.reason);
    } else {
      outerSignal.addEventListener('abort', onOuterAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    controller.abort(new Error(`oxfmt --lsp timed out after ${timeoutMs}ms`));
  }, timeoutMs);
  timer.unref();
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      outerSignal?.removeEventListener('abort', onOuterAbort);
    },
  };
}

export async function formatWithOxfmtLsp(params: {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly resolved: ResolvedExtensionExecutable;
  readonly relativePath: string;
  readonly content: string;
  readonly tabSize?: number;
  readonly insertSpaces?: boolean;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}): Promise<{ readonly ok: true; readonly edits: readonly LspTextEdit[] } | null> {
  if (params.signal?.aborted) {
    return null;
  }

  const entry = getOrCreatePooledClient({
    projectId: params.projectId,
    projectRoot: params.projectRoot,
    resolved: params.resolved,
  });

  const runTask = async (): Promise<{
    readonly ok: true;
    readonly edits: readonly LspTextEdit[];
  } | null> => {
    const { signal, cleanup } = createCombinedSignal(params.timeoutMs, params.signal);
    try {
      const session = await entry.sessionPromise;
      if (signal.aborted || entry.broken) {
        return null;
      }
      const edits = await session.format({
        relativePath: params.relativePath,
        content: params.content,
        tabSize: params.tabSize ?? 2,
        insertSpaces: params.insertSpaces ?? true,
        signal,
      });
      touchIdleTimer(entry);
      if (!edits) {
        return null;
      }
      return { ok: true, edits };
    } catch {
      entry.broken = true;
      evictEntry(entry);
      return null;
    } finally {
      cleanup();
    }
  };

  // Serialize document sync + formatting per pooled client to prevent version races.
  const chained = entry.tail.then(runTask, runTask);
  entry.tail = chained.then(
    () => undefined,
    () => undefined,
  );
  return chained;
}

export async function disposeOxfmtLspPool(): Promise<void> {
  const entries = [...pool.values()];
  pool.clear();
  await Promise.all(
    entries.map(async (entry) => {
      clearIdleTimer(entry);
      entry.broken = true;
      try {
        const session = await entry.sessionPromise;
        await session.dispose();
      } catch {
        // Ignore disposal errors for broken or already-exited sessions.
      }
    }),
  );
}
