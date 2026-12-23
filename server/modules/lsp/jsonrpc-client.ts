/**
 * @file 基于微软官方 vscode-jsonrpc 与 vscode-languageserver-protocol 实现标准 stdio LSP 客户端。
 * @implementation 负责子进程拉起、initialize/initialized 握手、动态能力注册/注销、文档版本同步、publishDiagnostics 150ms 防抖与 Pull/Push 诊断已结算/脏态追踪（含 in-flight 去重与 workspace/diagnostic/refresh 失效）、onlyQuickFix 零诊断短路、definition/typeDefinition/implementation/references/documentHighlight/hover/formatting 查询、AbortSignal 取消与 2s 优雅停机兜底。
 * @updated 2026-12-24T01:22:00+08:00
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CancellationTokenSource,
  StreamMessageReader,
  StreamMessageWriter,
  createMessageConnection,
  type MessageConnection,
} from 'vscode-jsonrpc/node';
import {
  ApplyWorkspaceEditRequest,
  CodeActionRequest,
  CodeActionResolveRequest,
  CompletionRequest,
  CompletionResolveRequest,
  ConfigurationRequest,
  DefinitionRequest,
  DiagnosticRefreshRequest,
  DidChangeConfigurationNotification,
  DidChangeWatchedFilesNotification,
  DidChangeTextDocumentNotification,
  DidCloseTextDocumentNotification,
  DidOpenTextDocumentNotification,
  DidSaveTextDocumentNotification,
  DocumentColorRequest,
  DocumentFormattingRequest,
  DocumentDiagnosticReportKind,
  DocumentDiagnosticRequest,
  DocumentHighlightRequest,
  DocumentSymbolRequest,
  ExecuteCommandRequest,
  ExitNotification,
  HoverRequest,
  ImplementationRequest,
  LogMessageNotification,
  InitializeRequest,
  InitializedNotification,
  PrepareRenameRequest,
  PublishDiagnosticsNotification,
  ReferencesRequest,
  RegistrationRequest,
  RenameRequest,
  ShowMessageNotification,
  ShowMessageRequest,
  ShutdownRequest,
  SignatureHelpRequest,
  SignatureHelpTriggerKind,
  TypeDefinitionRequest,
  UnregistrationRequest,
  WorkDoneProgressCreateRequest,
  type Diagnostic as ProtocolDiagnostic,
  type DocumentHighlight as ProtocolDocumentHighlight,
  type Hover as ProtocolHover,
  type Location as ProtocolLocation,
  type LocationLink as ProtocolLocationLink,
  type MarkedString,
  type MarkupContent,
} from 'vscode-languageserver-protocol';
import { AppError } from '#shared/errors.js';
import type {
  LspColorInformation,
  LspDiagnostic,
  LspDocumentHighlight,
  LspDocumentHighlightKind,
  LspDiagnosticsEvent,
  LspHoverResult,
  LspLocation,
  LspProgressEvent,
  LspRange,
  LspServerStatus,
  LspSeverity,
} from '#shared/lsp/index.js';
import { isPathInside, pathsEqual } from '#server/infra/platform/path.js';
import {
  extractCompletionPrefixFromText,
  normalizeCompletionItem,
  normalizeCompletionList,
  normalizeSignatureHelp,
  toProtocolCompletionItem,
} from './completion.js';
import { normalizeDocumentSymbols } from './document-symbols.js';
import { createLspFileWatcherBridge } from './file-watcher.js';
import { buildSafeSpawnCommand } from '#server/infra/platform/toolchain-paths.js';
import { createLspLogBuffer } from './log-buffer.js';
import { buildSupplementalTsQuickFixes, hasUnusedImportDiagnostic } from './ts-quickfixes.js';
import {
  normalizeProtocolCodeActions,
  normalizeProtocolPrepareRename,
  normalizeProtocolWorkspaceEdit,
  normalizeProtocolWorkspaceEditStrict,
} from './workspace-edit.js';
import { languageIdForPath } from './registry.js';
import type {
  LspBackendClient,
  LspExternalLocationResolution,
  LspServerSpawnSpec,
} from './types.js';

const MAX_DIAGNOSTICS_PER_FILE = 200;
const MAX_DIAGNOSTICS_PER_CLIENT = 2000;
const MAX_REFERENCES = 100;
const DIAGNOSTICS_DEBOUNCE_MS = 150;
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_INITIALIZE_TIMEOUT_MS = 15_000;
const SHUTDOWN_TIMEOUT_MS = 2_000;
const DYNAMIC_CAPABILITY_WARMUP_MS = 8_000;
const DYNAMIC_CAPABILITY_WAIT_MS = 4_000;

interface OpenDocumentState {
  version: number;
  lastClientVersion: number | null;
  mtimeMs: number;
  dirty: boolean;
  text: string;
}

function mapSeverity(severity?: number): LspSeverity {
  switch (severity) {
    case 1:
      return 'error';
    case 2:
      return 'warning';
    case 3:
      return 'info';
    case 4:
      return 'hint';
    default:
      return 'warning';
  }
}

function filterDiagnosticsAtRange(
  items: readonly LspDiagnostic[],
  range: LspRange,
): LspDiagnostic[] {
  return items.filter(
    (diag) =>
      !(
        diag.endLine < range.line ||
        diag.line > range.endLine ||
        (diag.endLine === range.line && diag.endColumn < range.column) ||
        (diag.line === range.endLine && diag.column > range.endColumn)
      ),
  );
}

function isOnlyQuickFixKinds(only?: readonly string[]): boolean {
  return (
    only !== undefined &&
    only.length > 0 &&
    only.every((kind) => kind === 'quickfix' || kind.startsWith('quickfix.'))
  );
}

function toProjectRelativePath(uri: string, projectRoot: string): string | null {
  if (!uri.startsWith('file://')) return null;
  let absolutePath: string;
  try {
    absolutePath = resolve(fileURLToPath(uri));
  } catch {
    return null;
  }
  const normalizedRoot = resolve(projectRoot);
  if (!pathsEqual(absolutePath, normalizedRoot) && !isPathInside(normalizedRoot, absolutePath)) {
    return null;
  }
  return relative(normalizedRoot, absolutePath).replace(/\\/gu, '/');
}

function normalizeDiagnostic(
  raw: ProtocolDiagnostic,
  relPath: string,
  serverId: string,
): LspDiagnostic {
  return {
    path: relPath,
    line: Math.max(1, raw.range.start.line + 1),
    column: Math.max(1, raw.range.start.character + 1),
    endLine: Math.max(1, raw.range.end.line + 1),
    endColumn: Math.max(1, raw.range.end.character + 1),
    severity: mapSeverity(raw.severity),
    ...(raw.code !== undefined ? { code: raw.code } : {}),
    source: raw.source ?? serverId,
    serverId,
    message: typeof raw.message === 'string' ? raw.message : raw.message.value,
  };
}

function isLocationLink(
  item: ProtocolLocation | ProtocolLocationLink,
): item is ProtocolLocationLink {
  return 'targetUri' in item;
}

async function normalizeLocations(
  raw: ProtocolLocation | ProtocolLocation[] | ProtocolLocationLink[] | null | undefined,
  projectRoot: string,
  limit: number,
  resolveExternalLocation?: (uri: string) => Promise<LspExternalLocationResolution | null>,
): Promise<LspLocation[]> {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : [raw];
  const results: LspLocation[] = [];
  for (const item of items) {
    if (results.length >= limit) break;
    const uri = isLocationLink(item) ? item.targetUri : item.uri;
    const range = isLocationLink(item) ? item.targetSelectionRange : item.range;
    const relPath = toProjectRelativePath(uri, projectRoot);
    if (relPath) {
      results.push({
        path: relPath,
        line: Math.max(1, range.start.line + 1),
        column: Math.max(1, range.start.character + 1),
        endLine: Math.max(1, range.end.line + 1),
        endColumn: Math.max(1, range.end.character + 1),
      });
      continue;
    }
    if (resolveExternalLocation) {
      const ext = await resolveExternalLocation(uri);
      if (ext) {
        results.push({
          path: ext.path,
          displayPath: ext.displayPath,
          readOnly: true,
          line: Math.max(1, range.start.line + 1),
          column: Math.max(1, range.start.character + 1),
          endLine: Math.max(1, range.end.line + 1),
          endColumn: Math.max(1, range.end.character + 1),
        });
      }
    }
  }
  return results;
}

function isMarkupContent(value: unknown): value is MarkupContent {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    'value' in value &&
    typeof (value as { value?: unknown }).value === 'string'
  );
}

function formatMarkedString(item: MarkedString): string {
  if (typeof item === 'string') return item;
  return `\`\`\`${item.language}\n${item.value}\n\`\`\``;
}

function normalizeHover(raw: ProtocolHover | null | undefined): LspHoverResult | null {
  if (!raw) return null;
  let contents = '';
  if (typeof raw.contents === 'string') {
    contents = raw.contents;
  } else if (Array.isArray(raw.contents)) {
    contents = raw.contents.map(formatMarkedString).filter(Boolean).join('\n\n');
  } else if (isMarkupContent(raw.contents)) {
    contents = raw.contents.value;
  } else {
    contents = formatMarkedString(raw.contents);
  }
  const trimmed = contents.trim();
  if (!trimmed) return null;
  return {
    contents: trimmed,
    ...(raw.range
      ? {
          range: {
            line: Math.max(1, raw.range.start.line + 1),
            column: Math.max(1, raw.range.start.character + 1),
            endLine: Math.max(1, raw.range.end.line + 1),
            endColumn: Math.max(1, raw.range.end.character + 1),
          },
        }
      : {}),
  };
}

function sendCancellableRequest<TResult>(
  run: (token: CancellationTokenSource['token']) => Promise<TResult>,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
): Promise<TResult> {
  if (signal?.aborted) {
    return Promise.reject(new AppError('LSP_ABORTED', 'LSP 请求已取消。', 499));
  }
  const tokenSource = new CancellationTokenSource();
  return new Promise<TResult>((resolvePromise, rejectPromise) => {
    const safeCancel = () => {
      try {
        tokenSource.cancel();
      } catch {
        // Ignore ConnectionError when the JSON-RPC connection already closed before timeout/abort
      }
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      safeCancel();
      rejectPromise(new AppError('LSP_TIMEOUT', 'LSP 请求超时。', 504));
    }, timeoutMs);
    timer.unref?.();

    const onAbort = () => {
      clearTimeout(timer);
      safeCancel();
      rejectPromise(new AppError('LSP_ABORTED', 'LSP 请求已取消。', 499));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    run(tokenSource.token).then(
      (value) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        tokenSource.dispose();
        resolvePromise(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        tokenSource.dispose();
        rejectPromise(error);
      },
    );
  });
}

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

  const openDocuments = new Map<string, OpenDocumentState>();
  const openingDocuments = new Map<string, Promise<void>>();
  const pendingPushFiles = new Set<string>();
  const pendingPullFiles = new Set<string>();
  const diagnosticsSettledFiles = new Set<string>();
  const inflightPulls = new Map<
    string,
    {
      readonly version: number | null;
      readonly promise: Promise<readonly LspDiagnostic[]>;
    }
  >();
  const diagnosticsByFile = new Map<string, LspDiagnostic[]>();
  const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const diagnosticWaiters = new Map<string, Set<() => void>>();

  const notifyWaiters = (relPath: string) => {
    const waiters = diagnosticWaiters.get(relPath);
    if (!waiters) return;
    diagnosticWaiters.delete(relPath);
    for (const wake of waiters) wake();
  };

  const countTotals = (): { errorCount: number; warningCount: number } => {
    let errorCount = 0;
    let warningCount = 0;
    for (const list of diagnosticsByFile.values()) {
      for (const item of list) {
        if (item.severity === 'error') errorCount += 1;
        else if (item.severity === 'warning') warningCount += 1;
      }
    }
    return { errorCount, warningCount };
  };

  const trimTotalDiagnostics = () => {
    let total = 0;
    for (const list of diagnosticsByFile.values()) total += list.length;
    if (total <= MAX_DIAGNOSTICS_PER_CLIENT) return;
    for (const [fileKey, list] of [...diagnosticsByFile.entries()]) {
      if (total <= MAX_DIAGNOSTICS_PER_CLIENT) break;
      if (!openDocuments.has(fileKey)) {
        total -= list.length;
        diagnosticsByFile.delete(fileKey);
        diagnosticsSettledFiles.delete(fileKey);
      }
    }
    if (total > MAX_DIAGNOSTICS_PER_CLIENT) {
      for (const [fileKey, list] of [...diagnosticsByFile.entries()]) {
        if (total <= MAX_DIAGNOSTICS_PER_CLIENT) break;
        total -= list.length;
        diagnosticsByFile.delete(fileKey);
        diagnosticsSettledFiles.delete(fileKey);
      }
    }
  };

  const emitFileDiagnostics = (relPath: string) => {
    if (disposed) return;
    const latest = diagnosticsByFile.get(relPath) ?? [];
    let errorCount = 0;
    let warningCount = 0;
    for (const d of latest) {
      if (d.severity === 'error') errorCount += 1;
      else if (d.severity === 'warning') warningCount += 1;
    }
    onDiagnostics({
      projectId,
      path: relPath,
      errorCount,
      warningCount,
      diagnostics: latest,
    });
    notifyWaiters(relPath);
  };

  const storeDiagnostics = (
    relPath: string,
    rawItems: readonly ProtocolDiagnostic[],
    immediate: boolean,
  ): readonly LspDiagnostic[] => {
    pendingPushFiles.delete(relPath);
    pendingPullFiles.delete(relPath);
    diagnosticsSettledFiles.add(relPath);
    const normalized = rawItems
      .slice(0, MAX_DIAGNOSTICS_PER_FILE)
      .map((item) => normalizeDiagnostic(item, relPath, spec.serverId));

    if (normalized.length === 0) {
      diagnosticsByFile.delete(relPath);
    } else {
      diagnosticsByFile.set(relPath, normalized);
      trimTotalDiagnostics();
    }

    const existingTimer = debounceTimers.get(relPath);
    if (existingTimer) clearTimeout(existingTimer);

    if (immediate) {
      debounceTimers.delete(relPath);
      emitFileDiagnostics(relPath);
    } else {
      const timer = setTimeout(() => {
        debounceTimers.delete(relPath);
        emitFileDiagnostics(relPath);
      }, DIAGNOSTICS_DEBOUNCE_MS);
      timer.unref?.();
      debounceTimers.set(relPath, timer);
    }
    return normalized;
  };

  connection.onNotification(PublishDiagnosticsNotification.type, (params) => {
    if (disposed) return;
    const relPath = toProjectRelativePath(params.uri, projectRoot);
    if (!relPath) return;
    storeDiagnostics(relPath, params.diagnostics, false);
  });

  const markBroken = (reason: string) => {
    if (disposed) return;
    state = 'broken';
    lastError = reason;
    for (const relPath of [...diagnosticWaiters.keys()]) {
      notifyWaiters(relPath);
    }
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

  let supportsPullDiagnostics = false;
  let supportsDocumentSymbols = false;
  let supportsDocumentColor = false;
  let supportsHover = false;
  let supportsDefinition = false;
  let supportsReferences = false;
  let supportsTypeDefinition = false;
  let supportsImplementation = false;
  let supportsDocumentHighlight = false;
  let supportsCompletion = false;
  let supportsCompletionResolve = false;
  const completionTriggerChars = new Set<string>();
  const recordTriggerCharacters = (raw: unknown) => {
    if (!Array.isArray(raw)) return;
    for (const ch of raw) {
      if (typeof ch === 'string' && ch.length === 1) {
        completionTriggerChars.add(ch);
      }
    }
  };
  let supportsSignatureHelp = false;
  let supportsCodeAction = false;
  let supportsDocumentFormatting = false;
  let supportsCodeActionResolve = false;
  let supportsExecuteCommand = false;
  let activeCommandEditCollector: {
    changes: Array<{
      path: string;
      edits: Array<{
        range: { line: number; column: number; endLine: number; endColumn: number };
        newText: string;
      }>;
      createIfMissing?: boolean;
    }>;
  } | null = null;
  let commandExecutionQueue: Promise<unknown> = Promise.resolve();
  let supportsRename = false;
  let supportsPrepareRename = false;

  let currentSettings: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined =
    spec.defaultSettings;
  let initializedAtMs = 0;
  let serverHasStaticCapabilities = false;
  let serverHasStaticNavCapabilities = false;
  const capabilityWaiters = new Set<() => void>();
  const notifyCapabilityChange = () => {
    for (const wake of [...capabilityWaiters]) wake();
  };

  const waitForDynamicCapability = async (
    isReady: () => boolean,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<boolean> => {
    if (isReady()) return true;
    if (disposed || signal?.aborted) return false;
    if (serverHasStaticCapabilities) return false;
    if (initializedAtMs > 0 && Date.now() - initializedAtMs > DYNAMIC_CAPABILITY_WARMUP_MS) {
      return false;
    }
    const waitMs = Math.max(
      100,
      Math.min(Math.floor(timeoutMs * 0.75), DYNAMIC_CAPABILITY_WAIT_MS),
    );
    return new Promise<boolean>((resolveWait) => {
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        capabilityWaiters.delete(onCapabilityChange);
      };
      const onCapabilityChange = () => {
        if (isReady() || disposed) {
          cleanup();
          resolveWait(!disposed && isReady());
        }
      };
      const onAbort = () => {
        cleanup();
        resolveWait(false);
      };
      const timer = setTimeout(() => {
        cleanup();
        resolveWait(!disposed && isReady());
      }, waitMs);
      timer.unref?.();
      capabilityWaiters.add(onCapabilityChange);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  };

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

  const lookupConfigSection = (section?: string): unknown => {
    const settings = currentSettings;
    if (!settings) return {};
    if (!section) return settings;
    if (section in settings) return settings[section] ?? {};
    const parts = section.split('.');
    let cursor: unknown = settings;
    for (const part of parts) {
      if (typeof cursor !== 'object' || cursor === null || !(part in cursor)) {
        return {};
      }
      cursor = (cursor as Record<string, unknown>)[part];
    }
    return cursor ?? {};
  };

  connection.onRequest(ConfigurationRequest.type, (params) => {
    const items = Array.isArray(params?.items) ? params.items : [];
    return items.map((item) => lookupConfigSection(item?.section));
  });

  connection.onRequest(RegistrationRequest.type, (params) => {
    const registrations = Array.isArray(params?.registrations) ? params.registrations : [];
    for (const reg of registrations) {
      const method = reg?.method;
      const opts =
        typeof reg?.registerOptions === 'object' && reg.registerOptions !== null
          ? (reg.registerOptions as Record<string, unknown>)
          : undefined;
      if (method === 'textDocument/completion') {
        supportsCompletion = true;
        if (opts?.resolveProvider) supportsCompletionResolve = true;
        recordTriggerCharacters(opts?.triggerCharacters);
      } else if (method === 'textDocument/signatureHelp') {
        supportsSignatureHelp = true;
      } else if (method === 'textDocument/codeAction') {
        supportsCodeAction = true;
      } else if (method === 'textDocument/documentSymbol') {
        supportsDocumentSymbols = true;
      } else if (method === 'textDocument/hover') {
        supportsHover = true;
      } else if (method === 'textDocument/definition') {
        supportsDefinition = true;
      } else if (method === 'textDocument/references') {
        supportsReferences = true;
      } else if (method === 'textDocument/typeDefinition') {
        supportsTypeDefinition = true;
      } else if (method === 'textDocument/implementation') {
        supportsImplementation = true;
      } else if (method === 'textDocument/documentHighlight') {
        supportsDocumentHighlight = true;
      } else if (method === 'textDocument/documentColor') {
        supportsDocumentColor = true;
      } else if (method === 'textDocument/diagnostic') {
        supportsPullDiagnostics = true;
      } else if (method === 'textDocument/rename') {
        supportsRename = true;
        if (opts?.prepareProvider) supportsPrepareRename = true;
      } else if (
        method === 'workspace/didChangeWatchedFiles' &&
        typeof reg.id === 'string' &&
        Array.isArray(opts?.watchers)
      ) {
        fileWatcherBridge.register(reg.id, opts.watchers);
      }
    }
    notifyCapabilityChange();
  });

  connection.onRequest(UnregistrationRequest.type, (params) => {
    const unregistrations = Array.isArray(params?.unregisterations) ? params.unregisterations : [];
    for (const unreg of unregistrations) {
      const method = unreg?.method;
      if (method === 'workspace/didChangeWatchedFiles' && typeof unreg.id === 'string') {
        void fileWatcherBridge.unregister(unreg.id);
      } else if (method === 'textDocument/completion') {
        supportsCompletion = false;
        supportsCompletionResolve = false;
      } else if (method === 'textDocument/codeAction') {
        supportsCodeAction = false;
        supportsCodeActionResolve = false;
      } else if (method === 'textDocument/hover') {
        supportsHover = false;
      } else if (method === 'textDocument/definition') {
        supportsDefinition = false;
      } else if (method === 'textDocument/references') {
        supportsReferences = false;
      } else if (method === 'textDocument/typeDefinition') {
        supportsTypeDefinition = false;
      } else if (method === 'textDocument/implementation') {
        supportsImplementation = false;
      } else if (method === 'textDocument/documentHighlight') {
        supportsDocumentHighlight = false;
      } else if (method === 'textDocument/documentColor') {
        supportsDocumentColor = false;
      }
    }
  });
  connection.onRequest(DiagnosticRefreshRequest.type, () => {
    if (disposed) return undefined;
    if (supportsPullDiagnostics) {
      for (const relPath of openDocuments.keys()) {
        pendingPullFiles.add(relPath);
      }
    }
    return undefined;
  });
  connection.onRequest(WorkDoneProgressCreateRequest.type, () => undefined);
  const activeProgressTokens = new Map<
    string,
    { title: string; message?: string; percentage?: number; lastEmitAt: number }
  >();
  const PROGRESS_REPORT_THROTTLE_MS = 150;
  connection.onNotification('$/progress', (params: unknown) => {
    if (disposed || !options.onProgress || typeof params !== 'object' || params === null) return;
    const raw = params as { token?: string | number; value?: Record<string, unknown> };
    if (
      raw.token === undefined ||
      raw.token === null ||
      !raw.value ||
      typeof raw.value !== 'object'
    ) {
      return;
    }
    const token = String(raw.token);
    const kind = raw.value.kind;
    if (kind === 'begin') {
      const title =
        typeof raw.value.title === 'string' && raw.value.title.trim()
          ? raw.value.title.trim()
          : spec.serverId;
      const message =
        typeof raw.value.message === 'string' && raw.value.message.trim()
          ? raw.value.message.trim()
          : undefined;
      const percentage =
        typeof raw.value.percentage === 'number' && Number.isFinite(raw.value.percentage)
          ? Math.max(0, Math.min(100, Math.round(raw.value.percentage)))
          : undefined;
      activeProgressTokens.set(token, { title, message, percentage, lastEmitAt: Date.now() });
      options.onProgress({
        projectId,
        serverId: spec.serverId,
        token,
        phase: 'begin',
        kind: 'indexing',
        title,
        ...(message ? { message } : {}),
        ...(percentage !== undefined ? { percentage } : {}),
      });
    } else if (kind === 'report') {
      const prev = activeProgressTokens.get(token);
      if (!prev) return;
      const message =
        typeof raw.value.message === 'string' && raw.value.message.trim()
          ? raw.value.message.trim()
          : prev.message;
      const percentage =
        typeof raw.value.percentage === 'number' && Number.isFinite(raw.value.percentage)
          ? Math.max(0, Math.min(100, Math.round(raw.value.percentage)))
          : prev.percentage;
      const now = Date.now();
      prev.message = message;
      prev.percentage = percentage;
      if (now - prev.lastEmitAt < PROGRESS_REPORT_THROTTLE_MS) return;
      prev.lastEmitAt = now;
      options.onProgress({
        projectId,
        serverId: spec.serverId,
        token,
        phase: 'report',
        kind: 'indexing',
        title: prev.title,
        ...(message ? { message } : {}),
        ...(percentage !== undefined ? { percentage } : {}),
      });
    } else if (kind === 'end') {
      const prev = activeProgressTokens.get(token);
      activeProgressTokens.delete(token);
      const message =
        typeof raw.value.message === 'string' && raw.value.message.trim()
          ? raw.value.message.trim()
          : undefined;
      options.onProgress({
        projectId,
        serverId: spec.serverId,
        token,
        phase: 'end',
        kind: 'indexing',
        title: prev?.title ?? spec.serverId,
        ...(message ? { message } : {}),
      });
    }
  });
  const mapMessageType = (type?: number): 'error' | 'warning' | 'info' | 'log' => {
    if (type === 1) return 'error';
    if (type === 2) return 'warning';
    if (type === 3) return 'info';
    return 'log';
  };
  connection.onNotification(LogMessageNotification.type, (params) => {
    if (params?.message) {
      logBuffer.push({
        source: 'logMessage',
        level: mapMessageType(params.type),
        message: params.message,
      });
    }
  });
  connection.onNotification(ShowMessageNotification.type, (params) => {
    if (params?.message) {
      logBuffer.push({
        source: 'showMessage',
        level: mapMessageType(params.type),
        message: params.message,
      });
    }
  });
  connection.onRequest(ShowMessageRequest.type, () => null);
  connection.onRequest(ApplyWorkspaceEditRequest.type, (params) => {
    if (!activeCommandEditCollector || !params?.edit) {
      return { applied: false, failureReason: 'No active command execution context' };
    }
    const { edit: normalized, rejectedOutsideRoot } = normalizeProtocolWorkspaceEditStrict(
      params.edit,
      projectRoot,
    );
    if (rejectedOutsideRoot) {
      return { applied: false, failureReason: 'WorkspaceEdit targeted path outside project root' };
    }
    if (!normalized || normalized.changes.length === 0) {
      return { applied: false, failureReason: 'WorkspaceEdit had no valid project changes' };
    }
    const existingPaths = new Set(activeCommandEditCollector.changes.map((c) => c.path));
    if (normalized.changes.some((c) => existingPaths.has(c.path))) {
      return {
        applied: false,
        failureReason:
          'Sequential applyEdit calls targeting the same file in one command are unsupported',
      };
    }
    for (const fileChange of normalized.changes) {
      const isNewFileInsertion =
        !fileChange.createIfMissing &&
        fileChange.edits.length > 0 &&
        fileChange.edits.every(
          (e) =>
            e.range.line === 1 &&
            e.range.column === 1 &&
            e.range.endLine === 1 &&
            e.range.endColumn === 1,
        ) &&
        !existsSync(resolve(projectRoot, fileChange.path));
      activeCommandEditCollector.changes.push({
        path: fileChange.path,
        edits: [...fileChange.edits],
        ...(fileChange.createIfMissing || isNewFileInsertion ? { createIfMissing: true } : {}),
      });
    }
    return { applied: true };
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
            capabilities: {
              workspace: {
                applyEdit: true,
                workspaceEdit: {
                  documentChanges: true,
                  resourceOperations: ['create'],
                },
                executeCommand: { dynamicRegistration: false },
                configuration: true,
                workspaceFolders: true,
                didChangeWatchedFiles: {
                  dynamicRegistration: true,
                  relativePatternSupport: true,
                },
                diagnostics: {
                  refreshSupport: true,
                },
              },
              textDocument: {
                synchronization: {
                  didSave: true,
                  dynamicRegistration: false,
                },
                publishDiagnostics: {
                  relatedInformation: false,
                },
                diagnostic: {
                  dynamicRegistration: false,
                },
                definition: {
                  linkSupport: true,
                },
                typeDefinition: {
                  dynamicRegistration: true,
                  linkSupport: true,
                },
                implementation: {
                  dynamicRegistration: true,
                  linkSupport: true,
                },
                references: {},
                documentHighlight: {
                  dynamicRegistration: true,
                },
                hover: {
                  dynamicRegistration: true,
                  contentFormat: ['markdown', 'plaintext'],
                },
                documentSymbol: {
                  hierarchicalDocumentSymbolSupport: true,
                },
                colorProvider: {
                  dynamicRegistration: true,
                },
                completion: {
                  dynamicRegistration: true,
                  contextSupport: true,
                  completionItem: {
                    snippetSupport: true,
                    documentationFormat: ['markdown', 'plaintext'],
                    resolveSupport: {
                      properties: ['documentation', 'detail', 'additionalTextEdits'],
                    },
                  },
                },
                signatureHelp: {
                  contextSupport: true,
                  signatureInformation: {
                    documentationFormat: ['markdown', 'plaintext'],
                    parameterInformation: {
                      labelOffsetSupport: true,
                    },
                  },
                },
                codeAction: {
                  codeActionLiteralSupport: {
                    codeActionKind: {
                      valueSet: [
                        'quickfix',
                        'refactor',
                        'refactor.extract',
                        'refactor.inline',
                        'refactor.rewrite',
                        'source',
                        'source.organizeImports',
                        'source.organizeImports.ts',
                        'source.removeUnusedImports.ts',
                        'source.sortImports.ts',
                        'source.fixAll',
                        'source.fixAll.ts',
                      ],
                    },
                  },
                  isPreferredSupport: true,
                  dataSupport: true,
                  resolveSupport: {
                    properties: ['edit'],
                  },
                },
                formatting: {},
                rename: {
                  prepareSupport: true,
                },
              },
            },
          },
          token,
        ),
      undefined,
      spec.initializeTimeoutMs ?? DEFAULT_INITIALIZE_TIMEOUT_MS,
    );
    supportsPullDiagnostics = Boolean(initResult.capabilities?.diagnosticProvider);
    supportsDocumentSymbols = Boolean(initResult.capabilities?.documentSymbolProvider);
    supportsDocumentColor = Boolean(initResult.capabilities?.colorProvider);
    supportsHover = Boolean(initResult.capabilities?.hoverProvider);
    supportsDefinition = Boolean(initResult.capabilities?.definitionProvider);
    supportsReferences = Boolean(initResult.capabilities?.referencesProvider);
    supportsTypeDefinition = Boolean(initResult.capabilities?.typeDefinitionProvider);
    supportsImplementation = Boolean(initResult.capabilities?.implementationProvider);
    supportsDocumentHighlight = Boolean(initResult.capabilities?.documentHighlightProvider);
    const completionCap = initResult.capabilities?.completionProvider;
    supportsCompletion = Boolean(completionCap);
    supportsCompletionResolve = Boolean(
      typeof completionCap === 'object' && completionCap !== null && completionCap.resolveProvider,
    );
    if (typeof completionCap === 'object' && completionCap !== null) {
      recordTriggerCharacters(completionCap.triggerCharacters);
    }
    supportsSignatureHelp = Boolean(initResult.capabilities?.signatureHelpProvider);
    const codeActionCap = initResult.capabilities?.codeActionProvider;
    supportsCodeAction = Boolean(codeActionCap);
    supportsDocumentFormatting = Boolean(initResult.capabilities?.documentFormattingProvider);
    supportsCodeActionResolve = Boolean(
      typeof codeActionCap === 'object' && codeActionCap !== null && codeActionCap.resolveProvider,
    );
    supportsExecuteCommand = Boolean(initResult.capabilities?.executeCommandProvider);
    const renameCap = initResult.capabilities?.renameProvider;
    supportsRename = Boolean(renameCap);
    supportsPrepareRename = Boolean(
      typeof renameCap === 'object' && renameCap !== null && renameCap.prepareProvider,
    );
    // Servers like @tailwindcss/language-server omit completionProvider on initialize
    // (even if codeActionProvider is static) and dynamically register completion/hover/colorProvider after warmup.
    serverHasStaticCapabilities = supportsCompletion;
    serverHasStaticNavCapabilities =
      supportsCompletion ||
      Boolean(initResult.capabilities?.definitionProvider) ||
      Boolean(initResult.capabilities?.referencesProvider);
    initializedAtMs = Date.now();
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

  const uriForRelative = (relativePath: string): string =>
    pathToFileURL(resolve(projectRoot, relativePath)).href;

  const awaitWithAbort = <T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> => {
    if (!signal) return promise;
    if (signal.aborted) {
      return Promise.reject(signal.reason ?? new AppError('LSP_ABORTED', 'LSP 请求已取消。', 499));
    }
    return new Promise<T>((resolveWait, rejectWait) => {
      const onAbort = () => {
        rejectWait(signal.reason ?? new AppError('LSP_ABORTED', 'LSP 请求已取消。', 499));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      promise.then(
        (value) => {
          signal.removeEventListener('abort', onAbort);
          resolveWait(value);
        },
        (err: unknown) => {
          signal.removeEventListener('abort', onAbort);
          rejectWait(err);
        },
      );
    });
  };

  const pullDiagnostics = async (
    relativePath: string,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    signal?: AbortSignal,
  ): Promise<readonly LspDiagnostic[]> => {
    signal?.throwIfAborted();
    if (!supportsPullDiagnostics || disposed) {
      return diagnosticsByFile.get(relativePath) ?? [];
    }
    const requestVersion = openDocuments.get(relativePath)?.version ?? null;
    const existing = inflightPulls.get(relativePath);
    if (existing && existing.version === requestVersion) {
      return awaitWithAbort(existing.promise, signal);
    }

    const effectiveTimeout = Math.max(500, Math.min(timeoutMs, DEFAULT_REQUEST_TIMEOUT_MS));
    const entry = {
      version: requestVersion,
      promise: (async (): Promise<readonly LspDiagnostic[]> => {
        const report = await sendCancellableRequest(
          (token) =>
            connection.sendRequest(
              DocumentDiagnosticRequest.type,
              { textDocument: { uri: uriForRelative(relativePath) } },
              token,
            ),
          undefined,
          effectiveTimeout,
        );
        if (disposed) return [];
        const latestVersion = openDocuments.get(relativePath)?.version ?? null;
        const versionChanged = latestVersion !== requestVersion;
        if (report && report.kind === DocumentDiagnosticReportKind.Full) {
          const stored = storeDiagnostics(relativePath, report.items, true);
          if (versionChanged) {
            pendingPullFiles.add(relativePath);
          }
          return stored;
        }
        if (report && report.kind === DocumentDiagnosticReportKind.Unchanged) {
          if (!versionChanged) {
            pendingPullFiles.delete(relativePath);
            diagnosticsSettledFiles.add(relativePath);
          }
          return diagnosticsByFile.get(relativePath) ?? [];
        }
        return diagnosticsByFile.get(relativePath) ?? [];
      })(),
    };
    inflightPulls.set(relativePath, entry);
    void entry.promise.finally(() => {
      if (inflightPulls.get(relativePath) === entry) {
        inflightPulls.delete(relativePath);
      }
    });
    return awaitWithAbort(entry.promise, signal);
  };

  const schedulePullDiagnostics = (relativePath: string) => {
    if (disposed) return;
    if (!supportsPullDiagnostics) {
      pendingPushFiles.add(relativePath);
      return;
    }
    pendingPullFiles.add(relativePath);
    const existingTimer = debounceTimers.get(relativePath);
    if (existingTimer) clearTimeout(existingTimer);
    const timer = setTimeout(() => {
      debounceTimers.delete(relativePath);
      void pullDiagnostics(relativePath).catch(() => undefined);
    }, DIAGNOSTICS_DEBOUNCE_MS);
    timer.unref?.();
    debounceTimers.set(relativePath, timer);
  };

  const ensureFileOpened = async (relativePath: string): Promise<void> => {
    if (disposed) return;
    const inflight = openingDocuments.get(relativePath);
    if (inflight) return inflight;

    const task = (async () => {
      if (disposed) return;
      const absPath = resolve(projectRoot, relativePath);
      const info = await stat(absPath);
      const existing = openDocuments.get(relativePath);
      if (existing && (existing.dirty || Math.abs(existing.mtimeMs - info.mtimeMs) < 1)) {
        return;
      }
      const text = await readFile(absPath, 'utf8');
      if (disposed) return;
      const latest = openDocuments.get(relativePath);
      if (!latest) {
        openDocuments.set(relativePath, {
          version: 1,
          lastClientVersion: null,
          mtimeMs: info.mtimeMs,
          dirty: false,
          text,
        });
        if (supportsPullDiagnostics) pendingPullFiles.add(relativePath);
        else pendingPushFiles.add(relativePath);
        await connection.sendNotification(DidOpenTextDocumentNotification.type, {
          textDocument: {
            uri: uriForRelative(relativePath),
            languageId:
              spec.resolveLanguageId?.(relativePath) ??
              languageIdForPath(relativePath) ??
              spec.languageIds[0] ??
              'plaintext',
            version: 1,
            text,
          },
        });
        return;
      }
      if (!latest.dirty && Math.abs(latest.mtimeMs - info.mtimeMs) >= 1) {
        const nextVersion = latest.version + 1;
        latest.version = nextVersion;
        latest.mtimeMs = info.mtimeMs;
        latest.text = text;
        if (supportsPullDiagnostics) pendingPullFiles.add(relativePath);
        else pendingPushFiles.add(relativePath);
        await connection.sendNotification(DidChangeTextDocumentNotification.type, {
          textDocument: { uri: uriForRelative(relativePath), version: nextVersion },
          contentChanges: [{ text }],
        });
      }
    })();

    openingDocuments.set(relativePath, task);
    try {
      await task;
    } finally {
      if (openingDocuments.get(relativePath) === task) {
        openingDocuments.delete(relativePath);
      }
    }
  };

  const syncDocument = async (
    relativePath: string,
    content: string,
    version?: number,
  ): Promise<void> => {
    const existing = openDocuments.get(relativePath);
    const uri = uriForRelative(relativePath);
    if (!existing) {
      const nextVersion = version ?? 1;
      openDocuments.set(relativePath, {
        version: nextVersion,
        lastClientVersion: version ?? null,
        mtimeMs: Date.now(),
        dirty: true,
        text: content,
      });
      if (supportsPullDiagnostics) pendingPullFiles.add(relativePath);
      else pendingPushFiles.add(relativePath);
      await connection.sendNotification(DidOpenTextDocumentNotification.type, {
        textDocument: {
          uri,
          languageId:
            spec.resolveLanguageId?.(relativePath) ??
            languageIdForPath(relativePath) ??
            spec.languageIds[0] ??
            'plaintext',
          version: nextVersion,
          text: content,
        },
      });
      schedulePullDiagnostics(relativePath);
      return;
    }
    if (
      version !== undefined &&
      existing.lastClientVersion !== null &&
      version <= existing.lastClientVersion
    ) {
      return;
    }
    const nextVersion = Math.max(existing.version + 1, version ?? existing.version + 1);
    existing.version = nextVersion;
    if (version !== undefined) {
      existing.lastClientVersion = version;
    }
    existing.dirty = true;
    existing.text = content;
    if (supportsPullDiagnostics) pendingPullFiles.add(relativePath);
    else pendingPushFiles.add(relativePath);
    await connection.sendNotification(DidChangeTextDocumentNotification.type, {
      textDocument: { uri, version: nextVersion },
      contentChanges: [{ text: content }],
    });
    schedulePullDiagnostics(relativePath);
  };

  const waitForDiagnostics: LspBackendClient['waitForDiagnostics'] = async (
    relativePath,
    timeoutMs = 3_000,
    signal,
  ) => {
    signal?.throwIfAborted();
    await ensureFileOpened(relativePath);
    signal?.throwIfAborted();
    if (supportsPullDiagnostics) {
      return pullDiagnostics(relativePath, timeoutMs, signal);
    }
    if (
      diagnosticsSettledFiles.has(relativePath) &&
      !debounceTimers.has(relativePath) &&
      !pendingPushFiles.has(relativePath)
    ) {
      return diagnosticsByFile.get(relativePath) ?? [];
    }
    await new Promise<void>((resolveWait, rejectWait) => {
      const cleanup = () => {
        clearTimeout(timer);
        const waiters = diagnosticWaiters.get(relativePath);
        if (waiters) {
          waiters.delete(onWake);
          if (waiters.size === 0) diagnosticWaiters.delete(relativePath);
        }
        signal?.removeEventListener('abort', onAbort);
      };
      const onWake = () => {
        cleanup();
        resolveWait();
      };
      const onAbort = () => {
        cleanup();
        rejectWait(new AppError('LSP_ABORTED', 'LSP 诊断等待已取消', 499));
      };
      const timer = setTimeout(onWake, Math.max(50, Math.min(timeoutMs, 10_000)));
      timer.unref?.();
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      let set = diagnosticWaiters.get(relativePath);
      if (!set) {
        set = new Set();
        diagnosticWaiters.set(relativePath, set);
      }
      set.add(onWake);
    });
    return diagnosticsByFile.get(relativePath) ?? [];
  };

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

    syncDocument,

    async notifySaved(relativePath, content) {
      const uri = uriForRelative(relativePath);
      if (content !== undefined) {
        await syncDocument(relativePath, content);
      } else {
        await ensureFileOpened(relativePath);
      }
      const existing = openDocuments.get(relativePath);
      if (existing) {
        existing.dirty = false;
        try {
          const info = await stat(resolve(projectRoot, relativePath));
          existing.mtimeMs = info.mtimeMs;
        } catch {
          // Ignore stat race after save.
        }
      }
      await connection.sendNotification(DidSaveTextDocumentNotification.type, {
        textDocument: { uri },
        ...(content !== undefined ? { text: content } : {}),
      });
      schedulePullDiagnostics(relativePath);
    },

    async closeDocument(relativePath) {
      const existingTimer = debounceTimers.get(relativePath);
      if (existingTimer) {
        clearTimeout(existingTimer);
        debounceTimers.delete(relativePath);
      }
      pendingPushFiles.delete(relativePath);
      pendingPullFiles.delete(relativePath);
      diagnosticsSettledFiles.delete(relativePath);
      inflightPulls.delete(relativePath);
      const hadDiagnostics = diagnosticsByFile.delete(relativePath);
      if (hadDiagnostics) {
        emitFileDiagnostics(relativePath);
      } else {
        notifyWaiters(relativePath);
      }
      if (!openDocuments.has(relativePath)) return;
      openDocuments.delete(relativePath);
      if (!disposed) {
        await connection.sendNotification(DidCloseTextDocumentNotification.type, {
          textDocument: { uri: uriForRelative(relativePath) },
        });
      }
    },

    ensureFileOpened,

    waitForDiagnostics,

    getDiagnostics(relativePath) {
      if (relativePath) {
        return diagnosticsByFile.get(relativePath) ?? [];
      }
      const all: LspDiagnostic[] = [];
      for (const list of diagnosticsByFile.values()) {
        all.push(...list);
      }
      return all;
    },

    async getDefinition(relativePath, line, column, signal) {
      if (disposed) return [];
      if (!supportsDefinition && !serverHasStaticNavCapabilities) {
        await waitForDynamicCapability(
          () => supportsDefinition,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        );
        if (signal?.aborted) {
          throw signal.reason ?? new AppError('LSP_ABORTED', '请求已取消。', 499);
        }
      }
      if (disposed || !supportsDefinition) return [];
      await ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            DefinitionRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
            },
            token,
          ),
        signal,
      );
      return normalizeLocations(raw, projectRoot, 32, resolveExternalLocation);
    },

    async getTypeDefinition(relativePath, line, column, signal) {
      if (disposed) return [];
      if (!supportsTypeDefinition && !serverHasStaticNavCapabilities) {
        await waitForDynamicCapability(
          () => supportsTypeDefinition,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        );
        if (signal?.aborted) {
          throw signal.reason ?? new AppError('LSP_ABORTED', '请求已取消。', 499);
        }
      }
      if (disposed || !supportsTypeDefinition) return [];
      await ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            TypeDefinitionRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
            },
            token,
          ),
        signal,
      );
      return normalizeLocations(raw, projectRoot, 32, resolveExternalLocation);
    },

    async getImplementation(relativePath, line, column, signal) {
      if (disposed) return [];
      if (!supportsImplementation && !serverHasStaticNavCapabilities) {
        await waitForDynamicCapability(
          () => supportsImplementation,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        );
        if (signal?.aborted) {
          throw signal.reason ?? new AppError('LSP_ABORTED', '请求已取消。', 499);
        }
      }
      if (disposed || !supportsImplementation) return [];
      await ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            ImplementationRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
            },
            token,
          ),
        signal,
      );
      return normalizeLocations(raw, projectRoot, 32, resolveExternalLocation);
    },

    async getDocumentHighlights(relativePath, line, column, signal) {
      if (disposed) return [];
      if (!supportsDocumentHighlight && !serverHasStaticNavCapabilities) {
        await waitForDynamicCapability(
          () => supportsDocumentHighlight,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        );
        if (signal?.aborted) {
          throw signal.reason ?? new AppError('LSP_ABORTED', '请求已取消。', 499);
        }
      }
      if (disposed || !supportsDocumentHighlight) return [];
      await ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            DocumentHighlightRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
            },
            token,
          ),
        signal,
      );
      if (!Array.isArray(raw)) return [];
      const results: LspDocumentHighlight[] = [];
      for (const entry of raw as readonly ProtocolDocumentHighlight[]) {
        if (!entry || typeof entry !== 'object' || !entry.range) continue;
        const startLine = Math.max(1, (entry.range.start?.line ?? 0) + 1);
        const startCol = Math.max(1, (entry.range.start?.character ?? 0) + 1);
        const endLine = Math.max(startLine, (entry.range.end?.line ?? 0) + 1);
        const rawEndCol = Math.max(1, (entry.range.end?.character ?? 0) + 1);
        const endCol = endLine === startLine ? Math.max(startCol, rawEndCol) : rawEndCol;
        const kind: LspDocumentHighlightKind | undefined =
          entry.kind === 1 || entry.kind === 2 || entry.kind === 3 ? entry.kind : undefined;
        results.push({
          range: { line: startLine, column: startCol, endLine, endColumn: endCol },
          ...(kind !== undefined ? { kind } : {}),
        });
        if (results.length >= 200) break;
      }
      return results;
    },

    async getReferences(relativePath, line, column, includeDeclaration = true, signal) {
      if (disposed) return [];
      if (!supportsReferences && !serverHasStaticNavCapabilities) {
        await waitForDynamicCapability(
          () => supportsReferences,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        );
        if (signal?.aborted) {
          throw signal.reason ?? new AppError('LSP_ABORTED', '请求已取消。', 499);
        }
      }
      if (disposed || !supportsReferences) return [];
      await ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            ReferencesRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
              context: { includeDeclaration },
            },
            token,
          ),
        signal,
      );
      return normalizeLocations(raw, projectRoot, MAX_REFERENCES, resolveExternalLocation);
    },

    async getHover(relativePath, line, column, signal) {
      if (disposed) return null;
      if (!supportsHover && !serverHasStaticCapabilities) {
        await waitForDynamicCapability(() => supportsHover, DYNAMIC_CAPABILITY_WAIT_MS, signal);
      }
      if (disposed) return null;
      await ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            HoverRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
            },
            token,
          ),
        signal,
      );
      return normalizeHover(raw);
    },

    async getDocumentSymbols(relativePath, signal) {
      if (!supportsDocumentSymbols || disposed) return [];
      await ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            DocumentSymbolRequest.type,
            { textDocument: { uri: uriForRelative(relativePath) } },
            token,
          ),
        signal,
      );
      return normalizeDocumentSymbols(raw);
    },

    async getDocumentColors(relativePath, signal) {
      if (disposed) return [];
      if (
        !supportsDocumentColor &&
        !(await waitForDynamicCapability(
          () => supportsDocumentColor,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        ))
      ) {
        return [];
      }
      await ensureFileOpened(relativePath);
      if (disposed) return [];
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            DocumentColorRequest.type,
            { textDocument: { uri: uriForRelative(relativePath) } },
            token,
          ),
        signal,
      );
      if (!Array.isArray(raw) || raw.length === 0) return [];
      const colors: LspColorInformation[] = [];
      for (const item of raw) {
        if (!item?.range || !item?.color) continue;
        const startLine = Math.max(1, item.range.start.line + 1);
        const startColumn = Math.max(1, item.range.start.character + 1);
        const endLine = Math.max(startLine, item.range.end.line + 1);
        const rawEndColumn = Math.max(1, item.range.end.character + 1);
        colors.push({
          range: {
            line: startLine,
            column: startColumn,
            endLine,
            endColumn: endLine === startLine ? Math.max(startColumn, rawEndColumn) : rawEndColumn,
          },
          color: {
            red: Math.max(0, Math.min(1, item.color.red)),
            green: Math.max(0, Math.min(1, item.color.green)),
            blue: Math.max(0, Math.min(1, item.color.blue)),
            alpha: Math.max(0, Math.min(1, item.color.alpha)),
          },
        });
      }
      return colors;
    },

    async getCompletion(relativePath, line, column, reqOptions = {}) {
      if (disposed) return { isIncomplete: false, items: [] };
      if (
        !supportsCompletion &&
        !(await waitForDynamicCapability(
          () => supportsCompletion,
          reqOptions.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
          reqOptions.signal,
        ))
      ) {
        return { isIncomplete: false, items: [] };
      }
      await ensureFileOpened(relativePath);
      const context =
        reqOptions.triggerKind !== undefined || reqOptions.triggerCharacter !== undefined
          ? {
              triggerKind: reqOptions.triggerKind ?? 1,
              ...(reqOptions.triggerCharacter !== undefined
                ? { triggerCharacter: reqOptions.triggerCharacter }
                : {}),
            }
          : undefined;
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            CompletionRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
              ...(context ? { context } : {}),
            },
            token,
          ),
        reqOptions.signal,
        reqOptions.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      );
      const rawItems = Array.isArray(raw) ? raw : (raw?.items ?? []);
      const docText = openDocuments.get(relativePath)?.text ?? '';
      const filterPrefix =
        rawItems.length > 200
          ? extractCompletionPrefixFromText(docText, line, column, rawItems)
          : undefined;
      return normalizeCompletionList(raw, spec.serverId, filterPrefix);
    },

    async resolveCompletionItem(item, signal) {
      if (!supportsCompletionResolve || disposed) return item;
      const resolved = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            CompletionResolveRequest.type,
            toProtocolCompletionItem(item),
            token,
          ),
        signal,
        DEFAULT_REQUEST_TIMEOUT_MS,
      );
      return normalizeCompletionItem(resolved, item.serverId ?? spec.serverId);
    },

    async getSignatureHelp(relativePath, line, column, reqOptions = {}) {
      if (!supportsSignatureHelp || disposed) return null;
      await ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            SignatureHelpRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
              context: {
                triggerKind: reqOptions.triggerCharacter
                  ? SignatureHelpTriggerKind.TriggerCharacter
                  : SignatureHelpTriggerKind.Invoked,
                ...(reqOptions.triggerCharacter
                  ? { triggerCharacter: reqOptions.triggerCharacter }
                  : {}),
                isRetrigger: Boolean(reqOptions.isRetrigger),
              },
            },
            token,
          ),
        reqOptions.signal,
        reqOptions.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      );
      return normalizeSignatureHelp(raw);
    },

    async getCodeActions(relativePath, range, reqOptions = {}) {
      if (!supportsCodeAction || disposed) return [];
      await ensureFileOpened(relativePath);

      let cached: readonly LspDiagnostic[] = diagnosticsByFile.get(relativePath) ?? [];
      let matchingLspDiagnostics = filterDiagnosticsAtRange(cached, range);
      if (matchingLspDiagnostics.length === 0 && !disposed) {
        if (supportsPullDiagnostics) {
          if (!diagnosticsSettledFiles.has(relativePath) || pendingPullFiles.has(relativePath)) {
            cached = await pullDiagnostics(
              relativePath,
              DEFAULT_REQUEST_TIMEOUT_MS,
              reqOptions.signal,
            ).catch(() => cached);
            matchingLspDiagnostics = filterDiagnosticsAtRange(cached, range);
          }
        } else if (
          !diagnosticsSettledFiles.has(relativePath) ||
          pendingPushFiles.has(relativePath)
        ) {
          await waitForDiagnostics(relativePath, 3_000, reqOptions.signal).catch(() => undefined);
          cached = diagnosticsByFile.get(relativePath) ?? cached;
          matchingLspDiagnostics = filterDiagnosticsAtRange(cached, range);
        }
      }

      if (disposed || reqOptions.signal?.aborted) return [];
      const onlyQuickFix = isOnlyQuickFixKinds(reqOptions.only);
      if (onlyQuickFix && matchingLspDiagnostics.length === 0) {
        return [];
      }

      const matchingDiagnostics: ProtocolDiagnostic[] = matchingLspDiagnostics.map((diag) => ({
        range: {
          start: { line: Math.max(0, diag.line - 1), character: Math.max(0, diag.column - 1) },
          end: {
            line: Math.max(0, diag.endLine - 1),
            character: Math.max(0, diag.endColumn - 1),
          },
        },
        severity:
          diag.severity === 'error'
            ? 1
            : diag.severity === 'warning'
              ? 2
              : diag.severity === 'info'
                ? 3
                : 4,
        message: diag.message,
        ...(diag.code !== undefined ? { code: diag.code } : {}),
        ...(diag.source ? { source: diag.source } : {}),
      }));

      const lspRange = {
        start: {
          line: Math.max(0, range.line - 1),
          character: Math.max(0, range.column - 1),
        },
        end: {
          line: Math.max(0, range.endLine - 1),
          character: Math.max(0, range.endColumn - 1),
        },
      };

      const resolveLazyActions = async (rawList: unknown): Promise<unknown> => {
        if (!Array.isArray(rawList) || !supportsCodeActionResolve || disposed) return rawList;
        let unresolvedBudget = 8;
        const resolved = await Promise.all(
          rawList.map(async (item) => {
            if (!item || typeof item !== 'object') return item;
            const rec = item as Record<string, unknown>;
            if (rec['edit'] || rec['command']) return item;
            if (unresolvedBudget <= 0) return item;
            unresolvedBudget -= 1;
            try {
              return await sendCancellableRequest(
                (token) =>
                  connection.sendRequest(
                    CodeActionResolveRequest.type,
                    item as Parameters<typeof connection.sendRequest>[1],
                    token,
                  ),
                reqOptions.signal,
                3_000,
              );
            } catch {
              return item;
            }
          }),
        );
        return resolved;
      };

      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            CodeActionRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              range: lspRange,
              context: {
                diagnostics: matchingDiagnostics,
                ...(reqOptions.only && reqOptions.only.length > 0
                  ? { only: [...reqOptions.only] }
                  : {}),
              },
            },
            token,
          ),
        reqOptions.signal,
        DEFAULT_REQUEST_TIMEOUT_MS,
      );
      const resolvedRaw = await resolveLazyActions(raw);
      const actions = normalizeProtocolCodeActions(resolvedRaw, projectRoot, spec.serverId);

      const wantsQuickFix =
        !reqOptions.only ||
        reqOptions.only.length === 0 ||
        reqOptions.only.some((kind) => kind === 'quickfix' || kind.startsWith('quickfix.'));

      if (spec.serverId === 'typescript' && wantsQuickFix && matchingLspDiagnostics.length > 0) {
        const docText = openDocuments.get(relativePath)?.text ?? '';
        let serverSourceActions: ReturnType<typeof normalizeProtocolCodeActions> | undefined;
        if (docText && hasUnusedImportDiagnostic(docText, matchingLspDiagnostics)) {
          const rawSource = await sendCancellableRequest(
            (token) =>
              connection.sendRequest(
                CodeActionRequest.type,
                {
                  textDocument: { uri: uriForRelative(relativePath) },
                  range: lspRange,
                  context: {
                    diagnostics: matchingDiagnostics,
                    only: ['source.removeUnusedImports.ts', 'source.organizeImports.ts'],
                  },
                },
                token,
              ),
            reqOptions.signal,
            3_000,
          ).catch(() => null);
          if (rawSource) {
            const resolvedSource = await resolveLazyActions(rawSource);
            serverSourceActions = normalizeProtocolCodeActions(
              resolvedSource,
              projectRoot,
              spec.serverId,
            );
          }
        }
        const supplemental = buildSupplementalTsQuickFixes({
          serverId: spec.serverId,
          relativePath,
          documentText: docText,
          diagnostics: matchingLspDiagnostics,
          existingActions: actions,
          serverSourceActions,
        });
        if (supplemental.length > 0) {
          return [...actions, ...supplemental];
        }
      }

      return actions;
    },

    async executeCommand(command, args, signal) {
      if (disposed || !supportsExecuteCommand || signal?.aborted) return {};
      const run = async () => {
        if (disposed || signal?.aborted) return {};
        const collector: NonNullable<typeof activeCommandEditCollector> = { changes: [] };
        activeCommandEditCollector = collector;
        try {
          const result = await sendCancellableRequest(
            (token) =>
              connection.sendRequest(
                ExecuteCommandRequest.type,
                {
                  command,
                  ...(args && args.length > 0 ? { arguments: [...args] } : {}),
                },
                token,
              ),
            signal,
            DEFAULT_REQUEST_TIMEOUT_MS,
          );
          const mergedByPath = new Map<
            string,
            Array<{
              range: { line: number; column: number; endLine: number; endColumn: number };
              newText: string;
            }>
          >();
          const createPaths = new Set<string>();
          for (const ch of collector.changes) {
            if (ch.createIfMissing) createPaths.add(ch.path);
            const existing = mergedByPath.get(ch.path);
            if (existing) existing.push(...ch.edits);
            else mergedByPath.set(ch.path, [...ch.edits]);
          }
          const changes = [...mergedByPath.entries()].map(([path, edits]) => ({
            path,
            edits,
            ...(createPaths.has(path) ? { createIfMissing: true } : {}),
          }));
          return {
            ...(changes.length > 0 ? { edit: { changes } } : {}),
            ...(result !== undefined && result !== null ? { result } : {}),
          };
        } finally {
          if (activeCommandEditCollector === collector) {
            activeCommandEditCollector = null;
          }
        }
      };
      const next = commandExecutionQueue.then(run, run);
      commandExecutionQueue = next.catch(() => undefined);
      return next;
    },

    async prepareRename(relativePath, line, column, signal) {
      if (!supportsPrepareRename || disposed) return null;
      await ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            PrepareRenameRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
            },
            token,
          ),
        signal,
        DEFAULT_REQUEST_TIMEOUT_MS,
      );
      return normalizeProtocolPrepareRename(raw);
    },

    async renameSymbol(relativePath, line, column, newName, signal) {
      if (!supportsRename || disposed) return null;
      await ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            RenameRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
              newName,
            },
            token,
          ),
        signal,
        DEFAULT_REQUEST_TIMEOUT_MS,
      );
      return normalizeProtocolWorkspaceEdit(raw, projectRoot);
    },

    async updateConfiguration(settings) {
      if (disposed) return;
      currentSettings = settings;
      await connection.sendNotification(DidChangeConfigurationNotification.type, {
        settings,
      });
    },

    async formatDocument(relativePath, options, signal) {
      if (disposed || !supportsDocumentFormatting) return null;
      await ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            DocumentFormattingRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              options: {
                tabSize: options?.tabSize ?? 2,
                insertSpaces: options?.insertSpaces ?? true,
              },
            },
            token,
          ),
        signal,
      );
      if (!Array.isArray(raw)) return [];
      return raw.map((edit) => ({
        range: {
          line: edit.range.start.line + 1,
          column: edit.range.start.character + 1,
          endLine: edit.range.end.line + 1,
          endColumn: edit.range.end.character + 1,
        },
        newText: edit.newText,
      }));
    },

    getLogs() {
      return logBuffer.getEntries();
    },

    supportsCapability(capability) {
      if (capability === 'definition') return supportsDefinition;
      if (capability === 'references') return supportsReferences;
      if (capability === 'typeDefinition') return supportsTypeDefinition;
      if (capability === 'implementation') return supportsImplementation;
      if (capability === 'codeAction') return supportsCodeAction;
      return false;
    },

    hasDiagnosticsAtRange(relativePath, range) {
      const cached = diagnosticsByFile.get(relativePath);
      if (!cached || cached.length === 0) return false;
      return filterDiagnosticsAtRange(cached, range).length > 0;
    },

    getStatus() {
      const { errorCount, warningCount } = countTotals();
      return {
        serverId: spec.serverId,
        backend: spec.backend,
        languageIds: [...spec.languageIds],
        root: relative(projectRoot, spec.root).replace(/\\/gu, '/') || '.',
        state,
        errorCount,
        warningCount,
        ...(lastError ? { lastError } : {}),
        ...(completionTriggerChars.size > 0
          ? { completionTriggerCharacters: [...completionTriggerChars] }
          : {}),
      };
    },

    async dispose() {
      if (disposed) return;
      disposed = true;
      if (options.onProgress && activeProgressTokens.size > 0) {
        for (const [token, entry] of activeProgressTokens.entries()) {
          options.onProgress({
            projectId,
            serverId: spec.serverId,
            token,
            phase: 'end',
            kind: 'indexing',
            title: entry.title,
          });
        }
        activeProgressTokens.clear();
      }
      for (const timer of debounceTimers.values()) clearTimeout(timer);
      debounceTimers.clear();
      pendingPushFiles.clear();
      pendingPullFiles.clear();
      diagnosticsSettledFiles.clear();
      inflightPulls.clear();
      for (const relPath of [...diagnosticWaiters.keys()]) notifyWaiters(relPath);
      notifyCapabilityChange();
      capabilityWaiters.clear();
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
