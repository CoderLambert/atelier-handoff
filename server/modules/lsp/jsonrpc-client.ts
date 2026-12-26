/**
 * @file 基于微软官方 vscode-jsonrpc 与 vscode-languageserver-protocol 实现标准 stdio LSP 客户端装配入口。
 * @implementation 负责子进程拉起、JSON-RPC 传输连接、initialize/initialized 握手与 2s 优雅停机，将能力注册、文档同步与诊断、导航补全及代码动作格式化委托给 server/modules/lsp/client/* 子模块。
 * @updated 2026-12-26T02:25:00-06:00
 */
import { spawn } from 'node:child_process';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  StreamMessageReader,
  StreamMessageWriter,
  createMessageConnection,
  type MessageConnection,
} from 'vscode-jsonrpc/node';
import {
  DidChangeConfigurationNotification,
  DidChangeWatchedFilesNotification,
  ExitNotification,
  InitializeRequest,
  InitializedNotification,
  ShutdownRequest,
} from 'vscode-languageserver-protocol';
import { AppError } from '#shared/errors.js';
import type { LspDiagnosticsEvent, LspProgressEvent, LspServerStatus } from '#shared/lsp/index.js';
import { buildSafeSpawnCommand } from '#server/infra/platform/toolchain-paths.js';
import { createActionsAndFormattingHandlers } from './client/actions-and-formatting.js';
import {
  createCapabilitiesTracker,
  wireConnectionHandlers,
} from './client/capabilities-and-notifications.js';
import { createDocumentsAndDiagnosticsController } from './client/documents-and-diagnostics.js';
import { createNavigationAndCompletionHandlers } from './client/navigation-and-completion.js';
import {
  buildClientCapabilities,
  DEFAULT_INITIALIZE_TIMEOUT_MS,
  sendCancellableRequest,
  SHUTDOWN_TIMEOUT_MS,
  type CommandEditCollector,
  type LspClientSharedContext,
} from './client/protocol-helpers.js';
import { createLspFileWatcherBridge } from './file-watcher.js';
import { createLspLogBuffer } from './log-buffer.js';
import type {
  LspBackendClient,
  LspExternalLocationResolution,
  LspServerSpawnSpec,
} from './types.js';

export async function createStdioLspClient(options: {
  readonly spec: LspServerSpawnSpec;
  readonly projectId: string;
  readonly projectRoot: string;
  readonly onDiagnostics: (event: LspDiagnosticsEvent) => void;
  readonly onProgress?: (event: LspProgressEvent) => void;
  readonly onBroken: (reason: string) => void;
  readonly resolveExternalLocation?: (uri: string) => Promise<LspExternalLocationResolution | null>;
}): Promise<LspBackendClient> {
  const { spec, projectId, projectRoot, onDiagnostics, onBroken, resolveExternalLocation } =
    options;
  if (!spec.command) {
    throw new AppError('LSP_UNAVAILABLE', `LSP 适配器「${spec.serverId}」缺少启动命令。`, 503);
  }

  const spawnEnv: NodeJS.ProcessEnv = spec.env ? { ...process.env, ...spec.env } : process.env;
  const spawnSpec = buildSafeSpawnCommand(spec.command, spec.args ?? []);
  const proc = spawn(spawnSpec.command, [...spawnSpec.args], {
    cwd: spec.root,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: spawnEnv,
    shell: false,
    ...(spawnSpec.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    windowsHide: true,
  });

  if (!proc.stdin || !proc.stdout) {
    proc.kill();
    throw new AppError('LSP_SPAWN_FAILED', `无法建立 LSP 进程 stdio 管道：${spec.serverId}`, 500);
  }

  let state: LspServerStatus['state'] = 'starting';
  let lastError: string | undefined;
  let disposed = false;
  let stderrTail = '';
  const logBuffer = createLspLogBuffer();

  proc.stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    stderrTail = (stderrTail + text).slice(-1024);
    logBuffer.pushChunk('stderr', text);
  });

  const connection: MessageConnection = createMessageConnection(
    new StreamMessageReader(proc.stdout),
    new StreamMessageWriter(proc.stdin),
  );

  const uriForRelative = (relativePath: string): string =>
    pathToFileURL(resolve(projectRoot, relativePath)).href;

  const ctx: LspClientSharedContext = {
    spec,
    projectId,
    projectRoot,
    connection,
    isDisposed: () => disposed,
    uriForRelative,
    resolveExternalLocation,
  };

  const capabilities = createCapabilitiesTracker(() => disposed);
  const documents = createDocumentsAndDiagnosticsController({
    ctx,
    capabilities,
    onDiagnostics,
  });

  const markBroken = (reason: string) => {
    if (disposed) return;
    state = 'broken';
    lastError = reason;
    documents.wakeAllWaiters();
    onBroken(reason);
  };

  proc.once('error', (error) => {
    markBroken(error.message);
  });
  proc.once('exit', (code, signal) => {
    if (!disposed) {
      markBroken(
        `LSP 进程异常退出（code=${String(code)}, signal=${String(signal)}）${stderrTail ? `: ${stderrTail.trim()}` : ''}`,
      );
    }
  });

  let activeCommandEditCollector: CommandEditCollector | null = null;
  let currentSettings: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined =
    spec.defaultSettings;

  const fileWatcherBridge = createLspFileWatcherBridge({
    defaultRoot: spec.root,
    projectRoot,
    onFileEvents: (changes) => {
      if (disposed || changes.length === 0) return;
      void connection
        .sendNotification(DidChangeWatchedFilesNotification.type, { changes: [...changes] })
        .catch(() => undefined);
    },
  });

  const { endActiveProgress } = wireConnectionHandlers({
    ctx,
    capabilities,
    fileWatcherBridge,
    logBuffer,
    getSettings: () => currentSettings,
    getActiveCommandEditCollector: () => activeCommandEditCollector,
    onDiagnosticRefresh: () => documents.markAllPullPending(),
    onProgress: options.onProgress,
  });

  let disposeSessionBridge: (() => void) | undefined;
  const safeDisposeSessionBridge = () => {
    const fn = disposeSessionBridge;
    disposeSessionBridge = undefined;
    if (!fn) return;
    try {
      fn();
    } catch {
      // Ignore session bridge cleanup errors so teardown always completes.
    }
  };

  try {
    const bridgeDisposer = spec.attachSessionBridge?.({
      connection,
      serverId: spec.serverId,
      root: spec.root,
      projectRoot,
      projectId,
    });
    if (typeof bridgeDisposer === 'function') {
      disposeSessionBridge = bridgeDisposer;
    }

    connection.listen();
    const rootUri = pathToFileURL(spec.root).href;
    const initResult = await sendCancellableRequest(
      (token) =>
        connection.sendRequest(
          InitializeRequest.type,
          {
            processId: process.pid,
            rootUri,
            workspaceFolders: [{ uri: rootUri, name: spec.serverId }],
            ...(spec.initializationOptions
              ? { initializationOptions: spec.initializationOptions }
              : {}),
            capabilities: buildClientCapabilities(),
          },
          token,
        ),
      undefined,
      spec.initializeTimeoutMs ?? DEFAULT_INITIALIZE_TIMEOUT_MS,
    );
    capabilities.applyInitializeCapabilities(initResult.capabilities);
    await connection.sendNotification(InitializedNotification.type, {});
    state = 'ready';
  } catch (error) {
    disposed = true;
    safeDisposeSessionBridge();
    await fileWatcherBridge.dispose();
    connection.dispose();
    proc.kill();
    const message = error instanceof Error ? error.message : String(error);
    throw new AppError('LSP_INIT_FAILED', `LSP 初始化失败（${spec.serverId}）：${message}`, 502);
  }

  const navigationAndCompletion = createNavigationAndCompletionHandlers({
    ctx,
    capabilities,
    documents,
  });

  const actionsAndFormatting = createActionsAndFormattingHandlers({
    ctx,
    capabilities,
    documents,
    setActiveCommandEditCollector: (collector) => {
      activeCommandEditCollector = collector;
    },
    getActiveCommandEditCollector: () => activeCommandEditCollector,
  });

  return {
    serverId: spec.serverId,
    backend: spec.backend,
    languageIds: spec.languageIds,
    root: spec.root,
    projectRoot,
    get state() {
      return state;
    },
    get lastError() {
      return lastError;
    },

    syncDocument: documents.syncDocument,
    notifySaved: documents.notifySaved,
    closeDocument: documents.closeDocument,
    ensureFileOpened: documents.ensureFileOpened,
    waitForDiagnostics: documents.waitForDiagnostics,
    getDiagnostics: documents.getDiagnostics,

    ...navigationAndCompletion,
    ...actionsAndFormatting,

    async updateConfiguration(settings) {
      if (disposed) return;
      currentSettings = settings;
      await connection.sendNotification(DidChangeConfigurationNotification.type, {
        settings,
      });
    },

    getLogs() {
      return logBuffer.getEntries();
    },

    supportsCapability: capabilities.supportsCapability,
    hasDiagnosticsAtRange: documents.hasDiagnosticsAtRange,

    getStatus() {
      const { errorCount, warningCount } = documents.countTotals();
      return {
        serverId: spec.serverId,
        backend: spec.backend,
        languageIds: [...spec.languageIds],
        root: relative(projectRoot, spec.root).replace(/\\/gu, '/') || '.',
        state,
        errorCount,
        warningCount,
        ...(lastError ? { lastError } : {}),
        ...(capabilities.completionTriggerChars.size > 0
          ? { completionTriggerCharacters: [...capabilities.completionTriggerChars] }
          : {}),
      };
    },

    async dispose() {
      if (disposed) return;
      disposed = true;
      endActiveProgress();
      documents.dispose();
      capabilities.clearWaiters();
      safeDisposeSessionBridge();
      await fileWatcherBridge.dispose();

      try {
        await sendCancellableRequest(
          (token) => connection.sendRequest(ShutdownRequest.type, token),
          undefined,
          SHUTDOWN_TIMEOUT_MS,
        );
        await connection.sendNotification(ExitNotification.type);
      } catch {
        // Fallback to process termination below.
      }
      connection.dispose();
      if (!proc.killed && proc.exitCode === null) {
        proc.kill();
        await new Promise<void>((resolveKill) => {
          const forceTimer = setTimeout(() => {
            if (proc.exitCode === null) proc.kill('SIGKILL');
            resolveKill();
          }, SHUTDOWN_TIMEOUT_MS);
          forceTimer.unref?.();
          proc.once('exit', () => {
            clearTimeout(forceTimer);
            resolveKill();
          });
        });
      }
    },
  };
}
