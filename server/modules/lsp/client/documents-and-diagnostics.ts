/**
 * @file stdio LSP 客户端的文档同步与 Push/Pull 诊断缓存控制器。
 * @implementation 维护打开文档状态与版本递增、didOpen/didChange/didSave/didClose 同步、publishDiagnostics 150ms 防抖、Pull 模式 in-flight 去重、诊断已结算/脏态追踪及等待队列唤醒。
 * @updated 2026-12-26T02:25:00-06:00
 */
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  DidChangeTextDocumentNotification,
  DidCloseTextDocumentNotification,
  DidOpenTextDocumentNotification,
  DidSaveTextDocumentNotification,
  DocumentDiagnosticReportKind,
  DocumentDiagnosticRequest,
  PublishDiagnosticsNotification,
  type Diagnostic as ProtocolDiagnostic,
} from 'vscode-languageserver-protocol';
import { AppError } from '#shared/errors.js';
import type { LspDiagnostic, LspDiagnosticsEvent, LspRange } from '#shared/lsp/index.js';
import { languageIdForPath } from '../registry.js';
import type { LspBackendClient } from '../types.js';
import type { LspCapabilitiesTracker } from './capabilities-and-notifications.js';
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

export interface LspDocumentsAndDiagnosticsController {
  readonly openDocuments: ReadonlyMap<string, OpenDocumentState>;
  readonly diagnosticsByFile: ReadonlyMap<string, LspDiagnostic[]>;
  readonly diagnosticsSettledFiles: ReadonlySet<string>;
  readonly pendingPullFiles: ReadonlySet<string>;
  readonly pendingPushFiles: ReadonlySet<string>;
  ensureFileOpened: LspBackendClient['ensureFileOpened'];
  syncDocument: LspBackendClient['syncDocument'];
  notifySaved: LspBackendClient['notifySaved'];
  closeDocument: LspBackendClient['closeDocument'];
  pullDiagnostics(
    relativePath: string,
    timeoutMs?: number,
    signal?: AbortSignal,
  ): Promise<readonly LspDiagnostic[]>;
  waitForDiagnostics: LspBackendClient['waitForDiagnostics'];
  getDiagnostics: LspBackendClient['getDiagnostics'];
  hasDiagnosticsAtRange(relativePath: string, range: LspRange): boolean;
  countTotals(): { errorCount: number; warningCount: number };
  markAllPullPending(): void;
  wakeAllWaiters(): void;
  dispose(): void;
}

export function createDocumentsAndDiagnosticsController(options: {
  readonly ctx: LspClientSharedContext;
  readonly capabilities: LspCapabilitiesTracker;
  readonly onDiagnostics: (event: LspDiagnosticsEvent) => void;
}): LspDocumentsAndDiagnosticsController {
  const { ctx, capabilities, onDiagnostics } = options;
  const { connection, spec, projectId, projectRoot, isDisposed, uriForRelative } = ctx;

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
    if (isDisposed()) return;
    const relPath = toProjectRelativePath(params.uri, projectRoot);
    if (!relPath) return;
    storeDiagnostics(relPath, params.diagnostics, false);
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
        if (isDisposed()) return [];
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

  const ensureFileOpened = async (relativePath: string): Promise<void> => {
    if (isDisposed()) return;
    const inflight = openingDocuments.get(relativePath);
    if (inflight) return inflight;

    const task = (async () => {
      if (isDisposed()) return;
      const absPath = resolve(projectRoot, relativePath);
      const info = await stat(absPath);
      const existing = openDocuments.get(relativePath);
      if (existing && (existing.dirty || Math.abs(existing.mtimeMs - info.mtimeMs) < 1)) {
        return;
      }
      const text = await readFile(absPath, 'utf8');
      if (isDisposed()) return;
      const latest = openDocuments.get(relativePath);
      if (!latest) {
        openDocuments.set(relativePath, {
          version: 1,
          lastClientVersion: null,
          mtimeMs: info.mtimeMs,
          dirty: false,
          text,
        });
        if (capabilities.supportsPullDiagnostics) pendingPullFiles.add(relativePath);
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
        if (capabilities.supportsPullDiagnostics) pendingPullFiles.add(relativePath);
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
      if (capabilities.supportsPullDiagnostics) pendingPullFiles.add(relativePath);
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
    if (capabilities.supportsPullDiagnostics) pendingPullFiles.add(relativePath);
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
    openDocuments,
    diagnosticsByFile,
    diagnosticsSettledFiles,
    pendingPullFiles,
    pendingPushFiles,
    ensureFileOpened,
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
      if (!isDisposed()) {
        await connection.sendNotification(DidCloseTextDocumentNotification.type, {
          textDocument: { uri: uriForRelative(relativePath) },
        });
      }
    },

    pullDiagnostics,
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
      inflightPulls.clear();
      for (const relPath of [...diagnosticWaiters.keys()]) notifyWaiters(relPath);
    },
  };
}
