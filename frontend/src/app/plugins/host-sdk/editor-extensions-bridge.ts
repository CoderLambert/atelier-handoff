/**
 * @file 构造面向 Tier 2 受信宿主插件的 sdk.workbench.editorExtensions 桥接实现。
 * @implementation 统一执行插件 disposed 短路、默认项目上下文解析、ApiError 到 WorkbenchActionResult 映射与 SSE 变更订阅清理，并在变更成功后同步刷新前端扩展 Store。
 * @updated 2026-12-22T21:15:00-08:00
 */
import type {
  AtelierHostWorkbenchEditorExtensionsApi,
  WorkbenchActionFailureReason,
  WorkbenchActionResult,
} from '@shared/plugins';
import { ApiError } from '@/api/client';
import {
  deleteCustomLspServer,
  installEditorExtension,
  listCustomLspServers,
  listEditorExtensions,
  restartEditorExtension,
  setEditorExtensionEnabled,
  setEditorFileAssociation,
  testCustomLspServer,
  uninstallEditorExtension,
  updateEditorExtensionSettings,
  upsertCustomLspServer,
} from '@/api/editor-extensions';
import { getLspLogs } from '@/api/lsp';
import { subscribeEditorExtensionsUpdated } from '@/app/editor-extensions/events-bus';
import { openSnippetStudio } from '@/app/editor-extensions/snippet-studio-store';
import {
  publishEditorExtensionsSnapshot,
  refreshEditorExtensionsSnapshot,
} from '@/app/editor-extensions/store';

export interface WorkbenchEditorExtensionsBridgeDeps {
  readonly isDisposed: () => boolean;
  readonly getActiveProjectId: () => string | null;
  readonly signal: AbortSignal;
  readonly registerCleanup: (dispose: () => void) => () => void;
}

function mapApiErrorToFailure<TData = undefined>(error: unknown): WorkbenchActionResult<TData> {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return { ok: false, reason: 'aborted' };
  }
  if (error instanceof ApiError) {
    let reason: WorkbenchActionFailureReason = 'module-unavailable';
    if (error.status === 409) reason = 'conflict';
    else if (error.status === 403) reason = 'permission-denied';
    else if (error.status === 400 || error.status === 404) reason = 'invalid-target';
    else if (error.status === 499) reason = 'aborted';
    else if (error.status === 504) reason = 'timeout';
    return {
      ok: false,
      reason,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    };
  }
  return {
    ok: false,
    reason: 'module-unavailable',
    message: error instanceof Error ? error.message : String(error),
  };
}

export function createWorkbenchEditorExtensionsBridge(
  deps: WorkbenchEditorExtensionsBridgeDeps,
): Readonly<AtelierHostWorkbenchEditorExtensionsApi> {
  const resolveProjectId = (explicitProjectId?: string | null): string | null =>
    explicitProjectId === undefined ? deps.getActiveProjectId() : explicitProjectId;

  const refreshTargetAndActiveProject = (projectId: string | null): void => {
    void refreshEditorExtensionsSnapshot(projectId);
    const activeProjectId = deps.getActiveProjectId();
    if (projectId === null && activeProjectId) {
      void refreshEditorExtensionsSnapshot(activeProjectId);
    }
  };

  async function runGuarded<TData>(
    task: () => Promise<TData>,
  ): Promise<WorkbenchActionResult<TData>> {
    if (deps.isDisposed() || deps.signal.aborted) {
      return { ok: false, reason: 'aborted' };
    }
    try {
      const data = await task();
      if (deps.isDisposed() || deps.signal.aborted) {
        return { ok: false, reason: 'aborted' };
      }
      return { ok: true, data };
    } catch (error) {
      return mapApiErrorToFailure<TData>(error);
    }
  }

  const bridge: AtelierHostWorkbenchEditorExtensionsApi = {
    list(options) {
      const projectId = resolveProjectId(options?.projectId);
      return runGuarded(async () => {
        const snapshot = await listEditorExtensions(projectId, deps.signal);
        publishEditorExtensionsSnapshot(projectId, snapshot);
        const activeProjectId = deps.getActiveProjectId();
        if (projectId === null && activeProjectId) {
          void refreshEditorExtensionsSnapshot(activeProjectId);
        }
        return snapshot;
      });
    },

    setEnabled(request) {
      const projectId = resolveProjectId(request.projectId);
      return runGuarded(async () => {
        const updated = await setEditorExtensionEnabled(
          {
            extensionId: request.extensionId,
            enabled: request.enabled,
            scope: request.scope,
            projectId,
          },
          deps.signal,
        );
        refreshTargetAndActiveProject(projectId);
        return updated;
      });
    },

    updateSettings(request) {
      const projectId = resolveProjectId(request.projectId);
      return runGuarded(async () => {
        const updated = await updateEditorExtensionSettings(
          {
            extensionId: request.extensionId,
            patch: { ...request.patch },
            scope: request.scope,
            projectId,
          },
          deps.signal,
        );
        refreshTargetAndActiveProject(projectId);
        return updated;
      });
    },

    install(request) {
      const projectId = resolveProjectId(request.projectId);
      return runGuarded(async () => {
        const updated = await installEditorExtension(
          { extensionId: request.extensionId, projectId },
          deps.signal,
        );
        refreshTargetAndActiveProject(projectId);
        return updated;
      });
    },

    uninstall(request) {
      const projectId = resolveProjectId(request.projectId);
      return runGuarded(async () => {
        const updated = await uninstallEditorExtension(
          { extensionId: request.extensionId, projectId },
          deps.signal,
        );
        refreshTargetAndActiveProject(projectId);
        return updated;
      });
    },

    restart(request) {
      const projectId = resolveProjectId(request.projectId);
      return runGuarded(async () => {
        const updated = await restartEditorExtension(
          { extensionId: request.extensionId, projectId },
          deps.signal,
        );
        refreshTargetAndActiveProject(projectId);
        return updated;
      });
    },

    listCustomLsps() {
      return runGuarded(() => listCustomLspServers(deps.signal));
    },

    upsertCustomLsp(server) {
      return runGuarded(async () => {
        const saved = await upsertCustomLspServer(server, deps.signal);
        refreshTargetAndActiveProject(null);
        return saved;
      });
    },

    deleteCustomLsp(request) {
      return runGuarded(async () => {
        const removed = await deleteCustomLspServer(request.id, deps.signal);
        refreshTargetAndActiveProject(null);
        return removed;
      });
    },

    testCustomLsp(request) {
      const projectId = resolveProjectId(request.projectId);
      return runGuarded(() =>
        testCustomLspServer({ server: request.server, projectId }, deps.signal),
      );
    },

    getLspLogs(request) {
      const projectId = resolveProjectId(request.projectId);
      return runGuarded(async () => {
        if (!projectId) return [];
        return getLspLogs(projectId, request.serverId, deps.signal);
      });
    },

    setFileAssociation(request) {
      const projectId = resolveProjectId(request.projectId);
      return runGuarded(async () => {
        const updated = await setEditorFileAssociation(
          {
            pattern: request.pattern,
            languageId: request.languageId,
            scope: request.scope,
            projectId,
          },
          deps.signal,
        );
        refreshTargetAndActiveProject(projectId);
        return updated;
      });
    },

    openSnippetStudio(options) {
      if (deps.isDisposed() || deps.signal.aborted) return;
      openSnippetStudio({
        projectId: resolveProjectId(undefined),
        ...(options?.packId ? { initialPackId: options.packId } : {}),
        ...(options?.language ? { initialLanguage: options.language } : {}),
      });
    },

    onDidChange(listener, options) {
      if (deps.isDisposed()) return () => {};
      const filterProjectId = options?.projectId;
      const unsubscribe = subscribeEditorExtensionsUpdated((event) => {
        if (deps.isDisposed()) return;
        listener(event);
      }, filterProjectId);
      let active = true;
      const cleanup = () => {
        if (!active) return;
        active = false;
        unsubscribe();
      };
      const unregister = deps.registerCleanup(cleanup);
      return () => {
        unregister();
        cleanup();
      };
    },
  };

  return Object.freeze(bridge);
}
