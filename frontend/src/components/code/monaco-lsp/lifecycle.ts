/**
 * @file 管理 Monaco 编辑器模型与后端 LSP 服务的生命周期绑定及跨文件跳转服务。
 * @implementation 负责按语言注册全套 LSP Provider、注册全局编辑器打开器与 CodeAction 命令执行器，以及模型附着时的同步、诊断订阅与引用计数清理。
 * @updated 2026-12-26T03:22:00-06:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import { buildAtelierModelUri } from '../monaco-uri';
import {
  MONACO_BACKEND_LSP_LANGUAGES,
  MONACO_FORMATTABLE_LANGUAGES,
  type LspDiagnostic,
  type LspWorkspaceFileEdit,
} from '@shared/lsp';
import {
  applyLspWorkspaceEdit,
  closeLspDocument,
  executeLspCommand,
  getLspCodeActions,
  getLspDiagnostics,
  getLspStatus,
  syncLspDocument,
} from '@/api/lsp';
import { subscribeLspDiagnostics } from '@/app/lsp/events-bus';
import { workbenchPluginBridge } from '@/app/plugins';
import { uiI18n } from '@/i18n';
import { hostToastStore } from '@components/ui/toast-store';
import { buildDiagnosticAiFixPrompt } from './ai-fix-prompt';
import {
  ATELIER_LSP_MARKER_OWNER,
  baseServicesRegistered,
  hostBindingByEditor,
  hostBindingsByProject,
  modelContexts,
  registeredLspProviderLanguages,
  sharedModelLspEntries,
  type HostEditorLspBinding,
  resolveModelProjectAndPath,
  type MonacoModelLspContext,
  type SharedModelLspEntry,
} from './state';
import {
  registerCompletionAndHoverProviders,
  syncLspCompletionTriggerCharacters,
} from './completion-hover';
import {
  collectOverlappingMarkerDiagnostics,
  mapLspDiagnosticsToMarkers,
  registerCodeActionProvider,
  SEND_DIAGNOSTIC_TO_AI_COMMAND_ID,
  type SendDiagnosticToAiPayload,
} from './diagnostics';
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

  const runCodeActionCommandPayload = async (payload: unknown): Promise<void> => {
    if (!payload || typeof payload !== 'object') return;
    const req = payload as {
      readonly projectId?: string;
      readonly filePath?: string;
      readonly serverId?: string;
      readonly command?: string;
      readonly arguments?: unknown[];
    };
    if (!req.projectId || !req.filePath || !req.command) return;
    const res = await executeLspCommand(req.projectId, {
      path: req.filePath,
      ...(req.serverId ? { serverId: req.serverId } : {}),
      command: req.command,
      ...(Array.isArray(req.arguments) ? { arguments: req.arguments } : {}),
    });
    if (!res.edit || res.edit.changes.length === 0) return;

    const openModels =
      typeof monaco.editor.getModels === 'function' ? monaco.editor.getModels() : [];
    const modelByUri = new Map(openModels.map((m) => [m.uri.toString(), m]));
    const openChanges: Array<{ model: Monaco.editor.ITextModel; fileEdit: LspWorkspaceFileEdit }> =
      [];
    const closedChanges: LspWorkspaceFileEdit[] = [];

    for (const fileEdit of res.edit.changes) {
      const uriStr = buildAtelierModelUri(monaco, req.projectId, fileEdit.path).toString();
      const targetModel = modelByUri.get(uriStr);
      if (targetModel && !targetModel.isDisposed()) {
        openChanges.push({ model: targetModel, fileEdit });
      } else {
        closedChanges.push(fileEdit);
      }
    }

    if (closedChanges.length > 0) {
      await applyLspWorkspaceEdit(req.projectId, { changes: closedChanges });
    }
    for (const { model: targetModel, fileEdit } of openChanges) {
      if (targetModel.isDisposed()) continue;
      targetModel.pushStackElement();
      targetModel.pushEditOperations(
        [],
        fileEdit.edits.map((te) => ({
          range: {
            startLineNumber: te.range.line,
            startColumn: te.range.column,
            endLineNumber: te.range.endLine,
            endColumn: te.range.endColumn,
          },
          text: te.newText,
        })),
        () => null,
      );
      targetModel.pushStackElement();
    }
  };

  if (typeof monaco.editor.registerCommand === 'function') {
    monaco.editor.registerCommand(
      'atelier.lsp.applyClosedWorkspaceEdit',
      async (
        _accessor,
        projectIdArg: unknown,
        closedChangesArg: unknown,
        followUpCommandArg?: unknown,
      ) => {
        if (typeof projectIdArg !== 'string' || !Array.isArray(closedChangesArg)) return;
        try {
          await applyLspWorkspaceEdit(projectIdArg, {
            changes: closedChangesArg as LspWorkspaceFileEdit[],
          });
          if (followUpCommandArg) {
            await runCodeActionCommandPayload(followUpCommandArg);
          }
        } catch (error) {
          console.warn('[LSP] Failed to apply closed workspace edit:', error);
        }
      },
    );

    monaco.editor.registerCommand(
      SEND_DIAGNOSTIC_TO_AI_COMMAND_ID,
      async (_accessor, payloadArg: unknown) => {
        if (!payloadArg || typeof payloadArg !== 'object') return;
        const payload = payloadArg as Partial<SendDiagnosticToAiPayload>;
        if (!payload.filePath) return;
        const openModels =
          typeof monaco.editor.getModels === 'function' ? monaco.editor.getModels() : [];
        const targetModel = payload.modelUri
          ? openModels.find((m) => !m.isDisposed() && m.uri.toString() === payload.modelUri)
          : undefined;
        let diagnostics =
          Array.isArray(payload.diagnostics) && payload.diagnostics.length > 0
            ? payload.diagnostics
            : [];
        if (
          diagnostics.length === 0 &&
          targetModel &&
          !targetModel.isDisposed() &&
          typeof payload.line === 'number' &&
          typeof payload.column === 'number'
        ) {
          diagnostics = collectOverlappingMarkerDiagnostics(
            monaco,
            targetModel,
            {
              startLineNumber: payload.line,
              startColumn: payload.column,
              endLineNumber: payload.line,
              endColumn: payload.column,
            },
            payload.filePath,
          );
        }
        if (diagnostics.length === 0) return;
        const fileContentByPath = new Map<string, string>();
        if (targetModel && !targetModel.isDisposed()) {
          fileContentByPath.set(payload.filePath, targetModel.getValue());
        }
        const isZh = uiI18n.resolvedLanguage?.toLowerCase().startsWith('zh') ?? false;
        const prompt = buildDiagnosticAiFixPrompt({
          diagnostics,
          fileContentByPath,
          locale: isZh ? 'zh' : 'en',
        });
        if (!prompt.trim()) return;
        const result = await workbenchPluginBridge.insertToComposer({
          text: prompt,
          contextPaths: [payload.filePath],
          mode: 'replace',
          focus: true,
          submit: true,
        });
        if (!result.ok) {
          hostToastStore.show({
            message:
              result.message ||
              (isZh ? '发送给 AI 失败，请确认已打开会话。' : 'Failed to send diagnostic to AI.'),
            tone: 'warning',
          });
        }
      },
    );

    monaco.editor.registerCommand(
      'atelier.lsp.executeCodeActionCommand',
      async (_accessor, payload: unknown) => {
        try {
          await runCodeActionCommandPayload(payload);
        } catch (error) {
          console.warn('[LSP] Failed to execute code action command:', error);
        }
      },
    );
  }

  const closePeekWidgetIfOpen = (editor: Monaco.editor.ICodeEditor | undefined): void => {
    if (!editor) return;
    try {
      const contrib: unknown =
        typeof editor.getContribution === 'function'
          ? editor.getContribution('editor.contrib.referencesController')
          : null;
      if (contrib && typeof contrib === 'object') {
        const closeWidget = Reflect.get(contrib, 'closeWidget');
        if (typeof closeWidget === 'function') {
          Reflect.apply(closeWidget, contrib, []);
        }
      }
      if (typeof editor.trigger === 'function') {
        editor.trigger('atelier.lsp', 'closeReferenceSearch', null);
      }
    } catch {
      // Ignore if Peek widget is not mounted on this editor instance.
    }
  };

  const isCodeEditorInstance = (value: unknown): value is Monaco.editor.ICodeEditor =>
    Boolean(
      value && typeof value === 'object' && typeof Reflect.get(value, 'getModel') === 'function',
    );

  const resolveParentEditor = (
    source: Monaco.editor.ICodeEditor | null | undefined,
  ): Monaco.editor.ICodeEditor | undefined => {
    if (!source || typeof source !== 'object') return undefined;
    const getParentEditor = Reflect.get(source, 'getParentEditor');
    if (typeof getParentEditor === 'function') {
      const parent: unknown = Reflect.apply(getParentEditor, source, []);
      if (isCodeEditorInstance(parent)) return parent;
    }
    const parentProp: unknown = Reflect.get(source, '_parentEditor');
    if (isCodeEditorInstance(parentProp)) return parentProp;
    return undefined;
  };

  monaco.editor.registerEditorOpener({
    openCodeEditor(source, resource, selectionOrPosition) {
      if (resource.scheme !== 'atelier') return false;
      const projectId = decodeURIComponent(resource.authority);
      const filePath = resource.path.replace(/^\/+/u, '');
      if (!filePath) return false;

      const sourceModel = source?.getModel();
      const directModelCtx = sourceModel ? modelContexts.get(sourceModel) : undefined;
      const directEditorBinding = source ? hostBindingByEditor.get(source) : undefined;
      const parentEditor = resolveParentEditor(source);
      const parentEditorBinding = parentEditor ? hostBindingByEditor.get(parentEditor) : undefined;
      const parentModel = parentEditor?.getModel();
      const parentModelCtx = parentModel ? modelContexts.get(parentModel) : undefined;

      const projectBindings = hostBindingsByProject.get(projectId);
      const fallbackBinding = projectBindings
        ? [...projectBindings][projectBindings.size - 1]
        : undefined;

      const resolvedBinding = directEditorBinding ?? parentEditorBinding ?? fallbackBinding;
      const handler =
        directEditorBinding?.onOpenLocation ??
        parentEditorBinding?.onOpenLocation ??
        directModelCtx?.onOpenLocation ??
        parentModelCtx?.onOpenLocation ??
        fallbackBinding?.onOpenLocation;
      if (!handler) return false;

      const hostEditor =
        directEditorBinding?.editor ??
        parentEditorBinding?.editor ??
        parentEditor ??
        directModelCtx?.editor ??
        parentModelCtx?.editor ??
        fallbackBinding?.editor;
      const isFromPeek = Boolean(
        parentEditor ||
        (source && hostEditor && source !== hostEditor) ||
        (sourceModel && !directModelCtx && resolvedBinding),
      );

      const originEditor = isFromPeek ? hostEditor : (source ?? hostEditor);
      const originModel = originEditor?.getModel();
      const originModelCtx = originModel ? modelContexts.get(originModel) : undefined;
      const originPath =
        originModelCtx?.filePath ??
        resolvedBinding?.filePath ??
        (originModel ? resolveModelProjectAndPath(originModel)?.filePath : undefined);
      const originPos = originEditor?.getPosition?.();
      const origin =
        originPath && originPos
          ? {
              path: originPath,
              line: Math.max(1, originPos.lineNumber),
              column: Math.max(1, originPos.column),
            }
          : undefined;

      const line = Math.max(
        1,
        selectionOrPosition && 'startLineNumber' in selectionOrPosition
          ? selectionOrPosition.startLineNumber
          : (selectionOrPosition?.lineNumber ?? 1),
      );
      const column = Math.max(
        1,
        selectionOrPosition && 'startColumn' in selectionOrPosition
          ? selectionOrPosition.startColumn
          : (selectionOrPosition?.column ?? 1),
      );
      const endLine = Math.max(
        line,
        selectionOrPosition && 'endLineNumber' in selectionOrPosition
          ? selectionOrPosition.endLineNumber
          : line,
      );
      const endColumn =
        selectionOrPosition && 'endColumn' in selectionOrPosition
          ? endLine === line
            ? Math.max(column, selectionOrPosition.endColumn)
            : Math.max(1, selectionOrPosition.endColumn)
          : column;

      if (isFromPeek) {
        closePeekWidgetIfOpen(hostEditor);
      }

      handler(
        { path: filePath, line, column, endLine, endColumn },
        { ...(origin ? { origin } : {}), fromPeek: isFromPeek },
      );
      return true;
    },
  });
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
        .catch(() => {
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

    const refreshTriggerCharacters = () => {
      void fetchStatus(ctx.projectId, ac.signal)
        .then((status) => {
          if (!entryDisposed) syncLspCompletionTriggerCharacters(monaco, status);
        })
        .catch(() => undefined);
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
        .catch(() => undefined);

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
        .catch(() => undefined);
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
          void closeDoc(ctx.projectId, { path: ctx.filePath }).catch(() => undefined);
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
