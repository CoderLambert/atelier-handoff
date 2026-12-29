/**
 * @file 管理 Monaco 编辑器模型与后端 LSP 服务的生命周期绑定及跨文件跳转服务。
 * @implementation 负责按语言注册全套 LSP Provider、注册全局编辑器打开器与 CodeAction 命令执行器，以及模型附着时的同步、诊断订阅与引用计数清理。
 * @updated 2026-12-29T04:53:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import {
  MONACO_BACKEND_LSP_LANGUAGES,
  MONACO_FORMATTABLE_LANGUAGES,
  type LspDiagnostic,
} from '@shared/lsp';
import {
  closeLspDocument,
  getLspCodeActions,
  getLspDiagnostics,
  getLspStatus,
  syncLspDocument,
} from '@/api/lsp';
import { subscribeLspDiagnostics } from '@/app/lsp/events-bus';
import { ignoreAbortError } from '@shared/utils/async';
import {
  ATELIER_LSP_MARKER_OWNER,
  baseServicesRegistered,
  hostBindingByEditor,
  hostBindingsByProject,
  modelContexts,
  registeredLspProviderLanguages,
  sharedModelLspEntries,
  type HostEditorLspBinding,
  type MonacoModelLspContext,
  type SharedModelLspEntry,
} from './state';
import {
  registerCompletionAndHoverProviders,
  syncLspCompletionTriggerCharacters,
} from './completion-hover';
import { mapLspDiagnosticsToMarkers, registerCodeActionProvider } from './diagnostics';
import { registerMonacoLspCommands } from './commands';
import { registerMonacoLspEditorOpener } from './editor-opener';
import {
  ensureMonacoFormattingProviderForLanguage,
  registerNavigationAndRenameProviders,
} from './navigation';

export function ensureMonacoLspProvidersForLanguage(monaco: PrunedMonaco, rawLang: string): void {
  const lang = rawLang.trim().toLowerCase();
  if (!lang || lang === 'plaintext') return;
  let langSet = registeredLspProviderLanguages.get(monaco);
  if (!langSet) {
    langSet = new Set();
    registeredLspProviderLanguages.set(monaco, langSet);
  }
  if (langSet.has(lang)) return;
  langSet.add(lang);

  registerNavigationAndRenameProviders(monaco, lang);
  registerCompletionAndHoverProviders(monaco, lang);
  registerCodeActionProvider(monaco, lang);
  ensureMonacoFormattingProviderForLanguage(monaco, lang);
}

export function ensureMonacoLspProviders(monaco: PrunedMonaco): void {
  if (baseServicesRegistered.has(monaco)) return;
  baseServicesRegistered.add(monaco);

  for (const lang of MONACO_BACKEND_LSP_LANGUAGES) {
    ensureMonacoLspProvidersForLanguage(monaco, lang);
  }
  for (const lang of MONACO_FORMATTABLE_LANGUAGES) {
    ensureMonacoFormattingProviderForLanguage(monaco, lang);
  }

  registerMonacoLspCommands(monaco);
  registerMonacoLspEditorOpener(monaco);
}

export interface AttachedModelLspHandle {
  scheduleSync(content: string): void;
  flushSyncNow(): Promise<void>;
  cancelSync(): void;
  applyDiagnostics(diagnostics: readonly LspDiagnostic[]): void;
  dispose(): void;
}

export interface AttachModelLspDeps {
  readonly syncDocument?: typeof syncLspDocument;
  readonly closeDocument?: typeof closeLspDocument;
  readonly getDiagnostics?: typeof getLspDiagnostics;
  readonly subscribeDiagnostics?: typeof subscribeLspDiagnostics;
  readonly getStatus?: typeof getLspStatus;
  readonly getCodeActions?: typeof getLspCodeActions;
}

export function attachModelToBackendLsp(
  monaco: PrunedMonaco,
  model: Monaco.editor.ITextModel,
  ctx: MonacoModelLspContext,
  deps: AttachModelLspDeps = {},
): AttachedModelLspHandle {
  ensureMonacoLspProviders(monaco);
  const modelLang = typeof model.getLanguageId === 'function' ? model.getLanguageId() : '';
  if (modelLang && modelLang !== 'plaintext') {
    ensureMonacoLspProvidersForLanguage(monaco, modelLang);
  }

  let hostBinding: HostEditorLspBinding | null = null;
  if (ctx.onOpenLocation) {
    hostBinding = {
      projectId: ctx.projectId,
      filePath: ctx.filePath,
      editor: ctx.editor,
      onOpenLocation: ctx.onOpenLocation,
    };
    let bindings = hostBindingsByProject.get(ctx.projectId);
    if (!bindings) {
      bindings = new Set();
      hostBindingsByProject.set(ctx.projectId, bindings);
    }
    bindings.add(hostBinding);
    if (ctx.editor) {
      hostBindingByEditor.set(ctx.editor, hostBinding);
    }
  }

  const detachHostBinding = () => {
    if (!hostBinding) return;
    const bindings = hostBindingsByProject.get(ctx.projectId);
    if (bindings) {
      bindings.delete(hostBinding);
      if (bindings.size === 0) {
        hostBindingsByProject.delete(ctx.projectId);
      }
    }
    if (ctx.editor && hostBindingByEditor.get(ctx.editor) === hostBinding) {
      hostBindingByEditor.delete(ctx.editor);
    }
    hostBinding = null;
  };

  let entry = sharedModelLspEntries.get(model);
  if (
    entry &&
    !entry.disposed &&
    entry.projectId === ctx.projectId &&
    entry.filePath === ctx.filePath
  ) {
    entry.refCount += 1;
  } else {
    if (entry && !entry.disposed) {
      entry.teardown();
    }

    const syncDoc = deps.syncDocument ?? syncLspDocument;
    const closeDoc = deps.closeDocument ?? closeLspDocument;
    const fetchDiagnostics = deps.getDiagnostics ?? getLspDiagnostics;
    const subDiagnostics = deps.subscribeDiagnostics ?? subscribeLspDiagnostics;
    const fetchStatus = deps.getStatus ?? getLspStatus;

    const readAltVersionId = (): number | null =>
      typeof model.getAlternativeVersionId === 'function' ? model.getAlternativeVersionId() : null;

    let entryDisposed = false;
    let dirtySynced = false;
    let version = 1;
    let lastSyncedAltVersionId = readAltVersionId();
    let lastSyncedContent = model.getValue();
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    let inflightSync: Promise<void> | null = null;
    const ac = new AbortController();

    const performSync = (content: string, altVersionId = readAltVersionId()): Promise<void> => {
      if (entryDisposed) return Promise.resolve();
      if (content === lastSyncedContent) {
        if (altVersionId !== null) lastSyncedAltVersionId = altVersionId;
        return inflightSync ?? Promise.resolve();
      }
      const previousSyncedContent = lastSyncedContent;
      const previousAltVersionId = lastSyncedAltVersionId;
      version += 1;
      lastSyncedContent = content;
      if (altVersionId !== null) lastSyncedAltVersionId = altVersionId;
      dirtySynced = true;
      const task = syncDoc(ctx.projectId, { path: ctx.filePath, content, version }, ac.signal)
        .catch((error: unknown) => {
          ignoreAbortError('[monaco-lsp] syncDoc', error, {
            disposed: entryDisposed,
            signal: ac.signal,
          });
          if (inflightSync === task && lastSyncedContent === content) {
            lastSyncedContent = previousSyncedContent;
            lastSyncedAltVersionId = previousAltVersionId;
          }
        })
        .finally(() => {
          if (inflightSync === task) {
            inflightSync = null;
          }
        });
      inflightSync = task;
      return task;
    };

    const cancelSync = () => {
      if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = null;
      }
    };

    const flushSyncNow = (): Promise<void> => {
      if (entryDisposed || model.isDisposed()) return Promise.resolve();
      cancelSync();
      const currentAltVersionId = readAltVersionId();
      if (currentAltVersionId !== null && currentAltVersionId === lastSyncedAltVersionId) {
        return inflightSync ?? Promise.resolve();
      }
      const currentContent = model.getValue();
      return performSync(currentContent, currentAltVersionId);
    };

    const scheduleSync = (content: string) => {
      if (entryDisposed) return;
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        syncTimer = null;
        if (entryDisposed) return;
        void performSync(content);
      }, 250);
    };

    modelContexts.set(model, {
      projectId: ctx.projectId,
      filePath: ctx.filePath,
      manageDiagnostics: ctx.manageDiagnostics,
      flushSyncNow,
      ...(deps.getCodeActions ? { getCodeActions: deps.getCodeActions } : {}),
    });

    const applyDiagnostics = (diagnostics: readonly LspDiagnostic[]) => {
      if (entryDisposed || model.isDisposed()) return;
      monaco.editor.setModelMarkers(
        model,
        ATELIER_LSP_MARKER_OWNER,
        mapLspDiagnosticsToMarkers(monaco, diagnostics),
      );
    };

    const warnNonAbortError = (action: string, error: unknown) => {
      ignoreAbortError(`[monaco-lsp] ${action}`, error, {
        disposed: entryDisposed,
        signal: ac.signal,
      });
    };

    const refreshTriggerCharacters = () => {
      void fetchStatus(ctx.projectId, ac.signal)
        .then((status) => {
          if (!entryDisposed) syncLspCompletionTriggerCharacters(monaco, status);
        })
        .catch((error: unknown) => warnNonAbortError('fetchStatus', error));
    };
    refreshTriggerCharacters();

    let unsubscribeSse = () => {};
    if (ctx.manageDiagnostics !== false) {
      void fetchDiagnostics(ctx.projectId, { path: ctx.filePath, waitMs: 3_000 }, ac.signal)
        .then((res) => {
          applyDiagnostics(res.diagnostics);
          // Re-sync after initial diagnostics settle so lazy-started servers (e.g. Tailwind) propagate triggers.
          refreshTriggerCharacters();
        })
        .catch((error: unknown) => warnNonAbortError('fetchDiagnostics', error));

      unsubscribeSse = subDiagnostics((event) => {
        if (event.path === ctx.filePath) {
          applyDiagnostics(event.diagnostics);
        }
      }, ctx.projectId);
    } else {
      // Even when host controls diagnostic markers, still warm up matching backend LSPs & didOpen on file open.
      void fetchDiagnostics(
        ctx.projectId,
        { path: ctx.filePath, limit: 1, waitMs: 3_000 },
        ac.signal,
      )
        .then(() => {
          refreshTriggerCharacters();
        })
        .catch((error: unknown) => warnNonAbortError('warmupDiagnostics', error));
    }

    const createdEntry: SharedModelLspEntry = {
      projectId: ctx.projectId,
      filePath: ctx.filePath,
      refCount: 1,
      disposed: false,
      scheduleSync,
      flushSyncNow,
      cancelSync,
      applyDiagnostics,
      teardown: () => {
        if (entryDisposed) return;
        entryDisposed = true;
        createdEntry.disposed = true;
        ac.abort();
        cancelSync();
        unsubscribeSse();
        if (sharedModelLspEntries.get(model) === createdEntry) {
          sharedModelLspEntries.delete(model);
        }
        modelContexts.delete(model);
        if (!model.isDisposed()) {
          monaco.editor.setModelMarkers(model, ATELIER_LSP_MARKER_OWNER, []);
        }
        if (dirtySynced) {
          void closeDoc(ctx.projectId, { path: ctx.filePath }).catch((error: unknown) => {
            ignoreAbortError('[monaco-lsp] closeDoc', error);
          });
        }
      },
    };
    sharedModelLspEntries.set(model, createdEntry);
    entry = createdEntry;
  }

  const boundEntry = entry;
  let handleDisposed = false;

  return {
    scheduleSync: (content: string) => {
      if (handleDisposed) return;
      boundEntry.scheduleSync(content);
    },
    flushSyncNow: () => {
      if (handleDisposed) return Promise.resolve();
      return boundEntry.flushSyncNow();
    },
    cancelSync: () => {
      if (handleDisposed) return;
      boundEntry.cancelSync();
    },
    applyDiagnostics: (diagnostics: readonly LspDiagnostic[]) => {
      if (handleDisposed) return;
      boundEntry.applyDiagnostics(diagnostics);
    },
    dispose: () => {
      if (handleDisposed) return;
      handleDisposed = true;
      detachHostBinding();
      boundEntry.refCount -= 1;
      if (boundEntry.refCount <= 0) {
        boundEntry.teardown();
      }
    },
  };
}
