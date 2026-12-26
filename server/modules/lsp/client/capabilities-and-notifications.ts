/**
 * @file stdio LSP 客户端的动态/静态能力追踪与服务端回调通知注册模块。
 * @implementation 管理服务端 initialize 静态能力、动态 registerCapability/unregisterCapability 变更、配置查询、工作区文件监听桥接、$/progress 节流转发、日志消息收集与 workspace/applyEdit 捕获。
 * @updated 2026-12-26T02:25:00-06:00
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ApplyWorkspaceEditRequest,
  ConfigurationRequest,
  DiagnosticRefreshRequest,
  LogMessageNotification,
  RegistrationRequest,
  ShowMessageNotification,
  ShowMessageRequest,
  UnregistrationRequest,
  WorkDoneProgressCreateRequest,
  type ServerCapabilities,
} from 'vscode-languageserver-protocol';
import type { LspProgressEvent } from '#shared/lsp/index.js';
import type { LspFileWatcherBridge } from '../file-watcher.js';
import type { LspLogBuffer } from '../log-buffer.js';
import { normalizeProtocolWorkspaceEditStrict } from '../workspace-edit.js';
import {
  DYNAMIC_CAPABILITY_WAIT_MS,
  DYNAMIC_CAPABILITY_WARMUP_MS,
  type CommandEditCollector,
  type LspClientSharedContext,
} from './protocol-helpers.js';

export interface LspCapabilitiesTracker {
  supportsPullDiagnostics: boolean;
  supportsDocumentSymbols: boolean;
  supportsDocumentColor: boolean;
  supportsHover: boolean;
  supportsDefinition: boolean;
  supportsReferences: boolean;
  supportsTypeDefinition: boolean;
  supportsImplementation: boolean;
  supportsDocumentHighlight: boolean;
  supportsCompletion: boolean;
  supportsCompletionResolve: boolean;
  supportsSignatureHelp: boolean;
  supportsCodeAction: boolean;
  supportsDocumentFormatting: boolean;
  supportsCodeActionResolve: boolean;
  supportsExecuteCommand: boolean;
  supportsRename: boolean;
  supportsPrepareRename: boolean;
  serverHasStaticCapabilities: boolean;
  serverHasStaticNavCapabilities: boolean;
  readonly completionTriggerChars: ReadonlySet<string>;
  recordTriggerCharacters(raw: unknown): void;
  applyInitializeCapabilities(capabilities?: ServerCapabilities): void;
  notifyCapabilityChange(): void;
  waitForDynamicCapability(
    isReady: () => boolean,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<boolean>;
  supportsCapability(
    capability: 'definition' | 'references' | 'typeDefinition' | 'implementation' | 'codeAction',
  ): boolean;
  clearWaiters(): void;
}

export function createCapabilitiesTracker(isDisposed: () => boolean): LspCapabilitiesTracker {
  const completionTriggerChars = new Set<string>();
  const capabilityWaiters = new Set<() => void>();
  let initializedAtMs = 0;

  const tracker: LspCapabilitiesTracker = {
    supportsPullDiagnostics: false,
    supportsDocumentSymbols: false,
    supportsDocumentColor: false,
    supportsHover: false,
    supportsDefinition: false,
    supportsReferences: false,
    supportsTypeDefinition: false,
    supportsImplementation: false,
    supportsDocumentHighlight: false,
    supportsCompletion: false,
    supportsCompletionResolve: false,
    supportsSignatureHelp: false,
    supportsCodeAction: false,
    supportsDocumentFormatting: false,
    supportsCodeActionResolve: false,
    supportsExecuteCommand: false,
    supportsRename: false,
    supportsPrepareRename: false,
    serverHasStaticCapabilities: false,
    serverHasStaticNavCapabilities: false,
    completionTriggerChars,

    recordTriggerCharacters(raw: unknown) {
      if (!Array.isArray(raw)) return;
      for (const ch of raw) {
        if (typeof ch === 'string' && ch.length === 1) {
          completionTriggerChars.add(ch);
        }
      }
    },

    applyInitializeCapabilities(capabilities?: ServerCapabilities) {
      tracker.supportsPullDiagnostics = Boolean(capabilities?.diagnosticProvider);
      tracker.supportsDocumentSymbols = Boolean(capabilities?.documentSymbolProvider);
      tracker.supportsDocumentColor = Boolean(capabilities?.colorProvider);
      tracker.supportsHover = Boolean(capabilities?.hoverProvider);
      tracker.supportsDefinition = Boolean(capabilities?.definitionProvider);
      tracker.supportsReferences = Boolean(capabilities?.referencesProvider);
      tracker.supportsTypeDefinition = Boolean(capabilities?.typeDefinitionProvider);
      tracker.supportsImplementation = Boolean(capabilities?.implementationProvider);
      tracker.supportsDocumentHighlight = Boolean(capabilities?.documentHighlightProvider);
      const completionCap = capabilities?.completionProvider;
      tracker.supportsCompletion = Boolean(completionCap);
      tracker.supportsCompletionResolve = Boolean(
        typeof completionCap === 'object' &&
        completionCap !== null &&
        completionCap.resolveProvider,
      );
      if (typeof completionCap === 'object' && completionCap !== null) {
        tracker.recordTriggerCharacters(completionCap.triggerCharacters);
      }
      tracker.supportsSignatureHelp = Boolean(capabilities?.signatureHelpProvider);
      const codeActionCap = capabilities?.codeActionProvider;
      tracker.supportsCodeAction = Boolean(codeActionCap);
      tracker.supportsDocumentFormatting = Boolean(capabilities?.documentFormattingProvider);
      tracker.supportsCodeActionResolve = Boolean(
        typeof codeActionCap === 'object' &&
        codeActionCap !== null &&
        codeActionCap.resolveProvider,
      );
      tracker.supportsExecuteCommand = Boolean(capabilities?.executeCommandProvider);
      const renameCap = capabilities?.renameProvider;
      tracker.supportsRename = Boolean(renameCap);
      tracker.supportsPrepareRename = Boolean(
        typeof renameCap === 'object' && renameCap !== null && renameCap.prepareProvider,
      );
      // Servers like @tailwindcss/language-server omit completionProvider on initialize
      // (even if codeActionProvider is static) and dynamically register completion/hover/colorProvider after warmup.
      tracker.serverHasStaticCapabilities = tracker.supportsCompletion;
      tracker.serverHasStaticNavCapabilities =
        tracker.supportsCompletion ||
        Boolean(capabilities?.definitionProvider) ||
        Boolean(capabilities?.referencesProvider);
      initializedAtMs = Date.now();
    },

    notifyCapabilityChange() {
      for (const wake of [...capabilityWaiters]) wake();
    },

    async waitForDynamicCapability(
      isReady: () => boolean,
      timeoutMs: number,
      signal?: AbortSignal,
    ): Promise<boolean> {
      if (isReady()) return true;
      if (isDisposed() || signal?.aborted) return false;
      if (tracker.serverHasStaticCapabilities) return false;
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
          if (isReady() || isDisposed()) {
            cleanup();
            resolveWait(!isDisposed() && isReady());
          }
        };
        const onAbort = () => {
          cleanup();
          resolveWait(false);
        };
        const timer = setTimeout(() => {
          cleanup();
          resolveWait(!isDisposed() && isReady());
        }, waitMs);
        timer.unref?.();
        capabilityWaiters.add(onCapabilityChange);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    },

    supportsCapability(capability) {
      if (capability === 'definition') return tracker.supportsDefinition;
      if (capability === 'references') return tracker.supportsReferences;
      if (capability === 'typeDefinition') return tracker.supportsTypeDefinition;
      if (capability === 'implementation') return tracker.supportsImplementation;
      if (capability === 'codeAction') return tracker.supportsCodeAction;
      return false;
    },

    clearWaiters() {
      tracker.notifyCapabilityChange();
      capabilityWaiters.clear();
    },
  };

  return tracker;
}

export function wireConnectionHandlers(options: {
  readonly ctx: LspClientSharedContext;
  readonly capabilities: LspCapabilitiesTracker;
  readonly fileWatcherBridge: LspFileWatcherBridge;
  readonly logBuffer: LspLogBuffer;
  readonly getSettings: () =>
    Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined;
  readonly getActiveCommandEditCollector: () => CommandEditCollector | null;
  readonly onDiagnosticRefresh: () => void;
  readonly onProgress?: (event: LspProgressEvent) => void;
}): { endActiveProgress: () => void } {
  const {
    ctx,
    capabilities,
    fileWatcherBridge,
    logBuffer,
    getSettings,
    getActiveCommandEditCollector,
    onDiagnosticRefresh,
    onProgress,
  } = options;
  const { connection, spec, projectId, projectRoot, isDisposed } = ctx;

  const lookupConfigSection = (section?: string): unknown => {
    const settings = getSettings();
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
        capabilities.supportsCompletion = true;
        if (opts?.resolveProvider) capabilities.supportsCompletionResolve = true;
        capabilities.recordTriggerCharacters(opts?.triggerCharacters);
      } else if (method === 'textDocument/signatureHelp') {
        capabilities.supportsSignatureHelp = true;
      } else if (method === 'textDocument/codeAction') {
        capabilities.supportsCodeAction = true;
      } else if (method === 'textDocument/documentSymbol') {
        capabilities.supportsDocumentSymbols = true;
      } else if (method === 'textDocument/hover') {
        capabilities.supportsHover = true;
      } else if (method === 'textDocument/definition') {
        capabilities.supportsDefinition = true;
      } else if (method === 'textDocument/references') {
        capabilities.supportsReferences = true;
      } else if (method === 'textDocument/typeDefinition') {
        capabilities.supportsTypeDefinition = true;
      } else if (method === 'textDocument/implementation') {
        capabilities.supportsImplementation = true;
      } else if (method === 'textDocument/documentHighlight') {
        capabilities.supportsDocumentHighlight = true;
      } else if (method === 'textDocument/documentColor') {
        capabilities.supportsDocumentColor = true;
      } else if (method === 'textDocument/diagnostic') {
        capabilities.supportsPullDiagnostics = true;
      } else if (method === 'textDocument/rename') {
        capabilities.supportsRename = true;
        if (opts?.prepareProvider) capabilities.supportsPrepareRename = true;
      } else if (
        method === 'workspace/didChangeWatchedFiles' &&
        typeof reg.id === 'string' &&
        Array.isArray(opts?.watchers)
      ) {
        fileWatcherBridge.register(reg.id, opts.watchers);
      }
    }
    capabilities.notifyCapabilityChange();
  });

  connection.onRequest(UnregistrationRequest.type, (params) => {
    const unregistrations = Array.isArray(params?.unregisterations) ? params.unregisterations : [];
    for (const unreg of unregistrations) {
      const method = unreg?.method;
      if (method === 'workspace/didChangeWatchedFiles' && typeof unreg.id === 'string') {
        void fileWatcherBridge.unregister(unreg.id);
      } else if (method === 'textDocument/completion') {
        capabilities.supportsCompletion = false;
        capabilities.supportsCompletionResolve = false;
      } else if (method === 'textDocument/codeAction') {
        capabilities.supportsCodeAction = false;
        capabilities.supportsCodeActionResolve = false;
      } else if (method === 'textDocument/hover') {
        capabilities.supportsHover = false;
      } else if (method === 'textDocument/definition') {
        capabilities.supportsDefinition = false;
      } else if (method === 'textDocument/references') {
        capabilities.supportsReferences = false;
      } else if (method === 'textDocument/typeDefinition') {
        capabilities.supportsTypeDefinition = false;
      } else if (method === 'textDocument/implementation') {
        capabilities.supportsImplementation = false;
      } else if (method === 'textDocument/documentHighlight') {
        capabilities.supportsDocumentHighlight = false;
      } else if (method === 'textDocument/documentColor') {
        capabilities.supportsDocumentColor = false;
      }
    }
  });

  connection.onRequest(DiagnosticRefreshRequest.type, () => {
    if (isDisposed()) return undefined;
    onDiagnosticRefresh();
    return undefined;
  });

  connection.onRequest(WorkDoneProgressCreateRequest.type, () => undefined);

  const activeProgressTokens = new Map<
    string,
    { title: string; message?: string; percentage?: number; lastEmitAt: number }
  >();
  const PROGRESS_REPORT_THROTTLE_MS = 150;

  connection.onNotification('$/progress', (params: unknown) => {
    if (isDisposed() || !onProgress || typeof params !== 'object' || params === null) return;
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
      onProgress({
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
      onProgress({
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
      onProgress({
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
    const collector = getActiveCommandEditCollector();
    if (!collector || !params?.edit) {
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
    const existingPaths = new Set(collector.changes.map((c) => c.path));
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
      collector.changes.push({
        path: fileChange.path,
        edits: [...fileChange.edits],
        ...(fileChange.createIfMissing || isNewFileInsertion ? { createIfMissing: true } : {}),
      });
    }
    return { applied: true };
  });

  return {
    endActiveProgress() {
      if (onProgress && activeProgressTokens.size > 0) {
        for (const [token, entry] of activeProgressTokens.entries()) {
          onProgress({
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
    },
  };
}
