/**
 * @file stdio LSP 客户端的 Push/Pull 诊断缓存与等待控制器。
 * @implementation 管理推送防抖与拉取去重，按打开文档追踪诊断结算版本、待更新标记及当前结果身份。清理时释放等待者和版本记录。
 * @updated 2027-01-01T02:40:18+08:00
 */
import {
  DocumentDiagnosticReportKind,
  DocumentDiagnosticRequest,
  PublishDiagnosticsNotification,
  type Diagnostic as ProtocolDiagnostic,
} from 'vscode-languageserver-protocol';
import { waitForPushDiagnosticWake } from './diagnostics-waiters.js';
import type { LspDiagnostic, LspDiagnosticsEvent, LspRange } from '#shared/lsp/index.js';
import type { LspBackendClient } from '../types.js';
import type { LspCapabilitiesTracker } from './capabilities.js';
import {
  awaitWithAbort,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DIAGNOSTICS_DEBOUNCE_MS,
  filterDiagnosticsAtRange,
  MAX_DIAGNOSTICS_PER_CLIENT,
  MAX_DIAGNOSTICS_PER_FILE,
  normalizeDiagnostic,
  sendCancellableRequest,
  toProjectRelativePath,
  type LspClientSharedContext,
  type OpenDocumentState,
} from './protocol-helpers.js';

export interface LspDiagnosticsController {
  readonly diagnosticsByFile: ReadonlyMap<string, LspDiagnostic[]>;
  readonly diagnosticsSettledFiles: ReadonlySet<string>;
  readonly pendingPullFiles: ReadonlySet<string>;
  readonly pendingPushFiles: ReadonlySet<string>;
  markPending(relativePath: string): void;
  schedulePullDiagnostics(relativePath: string): void;
  clearFile(relativePath: string): void;
  pullDiagnostics(
    relativePath: string,
    timeoutMs?: number,
    signal?: AbortSignal,
  ): Promise<readonly LspDiagnostic[]>;
  waitForDiagnostics(
    relativePath: string,
    ensureFileOpened: (relativePath: string) => Promise<void>,
    timeoutMs?: number,
    signal?: AbortSignal,
  ): Promise<readonly LspDiagnostic[]>;
  diagnosticSnapshot: NonNullable<LspBackendClient['diagnosticSnapshot']>;
  getDiagnostics: LspBackendClient['getDiagnostics'];
  hasDiagnosticsAtRange(relativePath: string, range: LspRange): boolean;
  countTotals(): { errorCount: number; warningCount: number };
  markAllPullPending(): void;
  wakeAllWaiters(): void;
  dispose(): void;
}

export function createDiagnosticsController(options: {
  readonly ctx: LspClientSharedContext;
  readonly capabilities: LspCapabilitiesTracker;
  readonly openDocuments: ReadonlyMap<string, OpenDocumentState>;
  readonly onDiagnostics: (event: LspDiagnosticsEvent) => void;
}): LspDiagnosticsController {
  const { ctx, capabilities, openDocuments, onDiagnostics } = options;
  const { connection, spec, projectId, projectRoot, isDisposed, uriForRelative } = ctx;

  const pendingPushFiles = new Set<string>();
  const pendingPullFiles = new Set<string>();
  const diagnosticsSettledFiles = new Set<string>();
  const diagnosticVersions = new Map<string, number | null>();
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
    if (isDisposed()) return;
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
    version: number | null,
  ): readonly LspDiagnostic[] => {
    pendingPushFiles.delete(relPath);
    pendingPullFiles.delete(relPath);
    diagnosticsSettledFiles.add(relPath);
    if (openDocuments.has(relPath)) diagnosticVersions.set(relPath, version);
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
    if (isDisposed()) return;
    const relPath = toProjectRelativePath(params.uri, projectRoot);
    if (!relPath) return;
    storeDiagnostics(relPath, params.diagnostics, false, params.version ?? null);
  });

  const pullDiagnostics = async (
    relativePath: string,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    signal?: AbortSignal,
  ): Promise<readonly LspDiagnostic[]> => {
    signal?.throwIfAborted();
    if (!capabilities.supportsPullDiagnostics || isDisposed()) {
      return diagnosticsByFile.get(relativePath) ?? [];
    }
    const requestDocument = openDocuments.get(relativePath);
    const requestVersion = requestDocument?.version ?? null;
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
        if (isDisposed()) return [];
        const latest = openDocuments.get(relativePath);
        const versionChanged =
          latest !== requestDocument || (latest?.version ?? null) !== requestVersion;
        if (report && report.kind === DocumentDiagnosticReportKind.Full) {
          const stored = storeDiagnostics(relativePath, report.items, true, requestVersion);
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
    const clearInflight = () => {
      if (inflightPulls.get(relativePath) === entry) {
        inflightPulls.delete(relativePath);
      }
    };
    void entry.promise.then(clearInflight, clearInflight);
    return awaitWithAbort(entry.promise, signal);
  };

  const schedulePullDiagnostics = (relativePath: string) => {
    if (isDisposed()) return;
    if (!capabilities.supportsPullDiagnostics) {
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

  return {
    diagnosticsByFile,
    diagnosticsSettledFiles,
    pendingPullFiles,
    pendingPushFiles,

    markPending(relativePath) {
      if (capabilities.supportsPullDiagnostics) pendingPullFiles.add(relativePath);
      else pendingPushFiles.add(relativePath);
    },

    schedulePullDiagnostics,

    clearFile(relativePath) {
      const existingTimer = debounceTimers.get(relativePath);
      if (existingTimer) {
        clearTimeout(existingTimer);
        debounceTimers.delete(relativePath);
      }
      pendingPushFiles.delete(relativePath);
      pendingPullFiles.delete(relativePath);
      diagnosticsSettledFiles.delete(relativePath);
      diagnosticVersions.delete(relativePath);
      inflightPulls.delete(relativePath);
      const hadDiagnostics = diagnosticsByFile.delete(relativePath);
      if (hadDiagnostics) {
        emitFileDiagnostics(relativePath);
      } else {
        notifyWaiters(relativePath);
      }
    },

    pullDiagnostics,

    async waitForDiagnostics(relativePath, ensureFileOpened, timeoutMs = 3_000, signal) {
      signal?.throwIfAborted();
      await ensureFileOpened(relativePath);
      signal?.throwIfAborted();
      if (capabilities.supportsPullDiagnostics) {
        return pullDiagnostics(relativePath, timeoutMs, signal);
      }
      if (
        diagnosticsSettledFiles.has(relativePath) &&
        !debounceTimers.has(relativePath) &&
        !pendingPushFiles.has(relativePath)
      ) {
        return diagnosticsByFile.get(relativePath) ?? [];
      }
      await waitForPushDiagnosticWake(diagnosticWaiters, relativePath, timeoutMs, signal);
      return diagnosticsByFile.get(relativePath) ?? [];
    },

    diagnosticSnapshot(relativePath, items) {
      const document = openDocuments.get(relativePath);
      if (!document || isDisposed()) return undefined;
      const diagnosticVersion = diagnosticVersions.get(relativePath) ?? null;
      const latest = diagnosticsByFile.get(relativePath);
      return {
        ...document,
        diagnosticVersion,
        pendingPush: pendingPushFiles.has(relativePath),
        current:
          diagnosticsSettledFiles.has(relativePath) &&
          !pendingPullFiles.has(relativePath) &&
          diagnosticVersion === document.version &&
          (latest ? items === latest : !items.length),
      };
    },

    getDiagnostics(relativePath) {
      if (relativePath) return diagnosticsByFile.get(relativePath) ?? [];
      return [...diagnosticsByFile.values()].flat();
    },

    hasDiagnosticsAtRange(relativePath, range) {
      const cached = diagnosticsByFile.get(relativePath);
      if (!cached || cached.length === 0) return false;
      return filterDiagnosticsAtRange(cached, range).length > 0;
    },

    countTotals,

    markAllPullPending() {
      if (capabilities.supportsPullDiagnostics) {
        for (const relPath of openDocuments.keys()) {
          pendingPullFiles.add(relPath);
        }
      }
    },

    wakeAllWaiters() {
      for (const relPath of [...diagnosticWaiters.keys()]) {
        notifyWaiters(relPath);
      }
    },

    dispose() {
      for (const timer of debounceTimers.values()) clearTimeout(timer);
      debounceTimers.clear();
      pendingPushFiles.clear();
      pendingPullFiles.clear();
      diagnosticsSettledFiles.clear();
      diagnosticVersions.clear();
      inflightPulls.clear();
      for (const relPath of [...diagnosticWaiters.keys()]) notifyWaiters(relPath);
    },
  };
}
