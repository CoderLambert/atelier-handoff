/**
 * @file 构造面向 Tier 2 受信宿主插件的 sdk.workbench.diagnostics 与受控文件保存桥接实现。
 * @implementation 统一执行插件 disposed 短路、默认项目上下文回退与切项目失活保护、ApiError 到 WorkbenchActionResult 的规范映射，并在插件卸载或主动退订时即时释放诊断订阅句柄。
 * @updated 2027-01-01T16:56:40+08:00
 */
import type {
  AtelierHostWorkbenchDiagnosticsApi,
  ReadWorkspaceFileRequest,
  SaveWorkspaceFileRequest,
  WorkbenchActionFailureReason,
  WorkbenchActionResult,
} from '@shared/plugins';
import type { ReadProjectFileResponse, SaveProjectFileResponse } from '@shared/lsp';
import { ApiError } from '@/api/client';
import {
  clearOxlintWorkspace,
  closeLspDocument,
  getLspDefinition,
  getLspDiagnostics,
  getLspDocumentSymbols,
  getLspHover,
  getLspReferences,
  getLspStatus,
  prefetchProjectFileContent,
  readProjectFileContent,
  saveProjectFileContent,
  scanOxlintWorkspace,
  syncLspDocument,
} from '@/api/lsp';
import { subscribeLspDiagnostics, subscribeLspProgress } from '@/app/lsp/events-bus';

export interface WorkbenchDiagnosticsBridgeDeps {
  readonly isDisposed: () => boolean;
  readonly getActiveProjectId: () => string | null;
  readonly signal: AbortSignal;
  readonly registerCleanup: (dispose: () => void) => () => void;
  readonly client?: {
    readonly getStatus?: typeof getLspStatus;
    readonly getDiagnostics?: typeof getLspDiagnostics;
    readonly scanOxlintWorkspace?: typeof scanOxlintWorkspace;
    readonly clearOxlintWorkspace?: typeof clearOxlintWorkspace;
    readonly getDefinition?: typeof getLspDefinition;
    readonly getReferences?: typeof getLspReferences;
    readonly getHover?: typeof getLspHover;
    readonly getDocumentSymbols?: typeof getLspDocumentSymbols;
    readonly syncDocument?: typeof syncLspDocument;
    readonly closeDocument?: typeof closeLspDocument;
    readonly readFile?: typeof readProjectFileContent;
    readonly saveFile?: typeof saveProjectFileContent;
    readonly subscribe?: typeof subscribeLspDiagnostics;
    readonly subscribeProgress?: typeof subscribeLspProgress;
  };
}

function mapApiErrorToFailure<TData = undefined>(error: unknown): WorkbenchActionResult<TData> {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return { ok: false, reason: 'aborted' };
  }
  if (error instanceof ApiError) {
    let reason: WorkbenchActionFailureReason = 'module-unavailable';
    if (error.status === 409 && error.code === 'FILE_CONFLICT') reason = 'conflict';
    else if (error.status === 409) reason = 'busy';
    else if (error.status === 403) reason = 'permission-denied';
    else if (error.status === 400 || error.status === 404) reason = 'invalid-target';
    else if (error.status === 413) reason = 'limit-reached';
    else if (error.status === 499) reason = 'aborted';
    else if (error.status === 504) reason = 'timeout';
    else if (error.status === 503) reason = 'module-unavailable';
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

export function createWorkbenchDiagnosticsBridge(deps: WorkbenchDiagnosticsBridgeDeps): {
  readonly diagnostics: Readonly<AtelierHostWorkbenchDiagnosticsApi>;
  readonly readFileContent: (
    request: ReadWorkspaceFileRequest,
  ) => Promise<WorkbenchActionResult<ReadProjectFileResponse>>;
  readonly prefetchFileContent: (request: ReadWorkspaceFileRequest) => void;
  readonly saveFileContent: (
    request: SaveWorkspaceFileRequest,
  ) => Promise<WorkbenchActionResult<SaveProjectFileResponse>>;
} {
  const apiClient = {
    getStatus: deps.client?.getStatus ?? getLspStatus,
    getDiagnostics: deps.client?.getDiagnostics ?? getLspDiagnostics,
    scanOxlintWorkspace: deps.client?.scanOxlintWorkspace ?? scanOxlintWorkspace,
    clearOxlintWorkspace: deps.client?.clearOxlintWorkspace ?? clearOxlintWorkspace,
    getDefinition: deps.client?.getDefinition ?? getLspDefinition,
    getReferences: deps.client?.getReferences ?? getLspReferences,
    getHover: deps.client?.getHover ?? getLspHover,
    getDocumentSymbols: deps.client?.getDocumentSymbols ?? getLspDocumentSymbols,
    syncDocument: deps.client?.syncDocument ?? syncLspDocument,
    closeDocument: deps.client?.closeDocument ?? closeLspDocument,
    readFile: deps.client?.readFile ?? readProjectFileContent,
    saveFile: deps.client?.saveFile ?? saveProjectFileContent,
    subscribe: deps.client?.subscribe ?? subscribeLspDiagnostics,
    subscribeProgress: deps.client?.subscribeProgress ?? subscribeLspProgress,
  };

  const resolveProjectId = (explicitProjectId?: string | null): string | null =>
    explicitProjectId === undefined ? deps.getActiveProjectId() : explicitProjectId;

  async function runGuarded<TData>(
    explicitProjectId: string | null | undefined,
    task: (projectId: string) => Promise<TData>,
    options?: { readonly verifyActiveProjectOnResolve?: boolean },
  ): Promise<WorkbenchActionResult<TData>> {
    if (deps.isDisposed() || deps.signal.aborted) {
      return { ok: false, reason: 'aborted' };
    }
    const projectId = resolveProjectId(explicitProjectId);
    if (!projectId) {
      return { ok: false, reason: 'no-active-project', message: '当前没有激活的项目工作区。' };
    }
    const verifyActiveProject = options?.verifyActiveProjectOnResolve ?? true;
    try {
      const data = await task(projectId);
      if (deps.isDisposed() || deps.signal.aborted) {
        return { ok: false, reason: 'aborted' };
      }
      if (!explicitProjectId && verifyActiveProject && deps.getActiveProjectId() !== projectId) {
        return { ok: false, reason: 'aborted' };
      }
      return { ok: true, data };
    } catch (error) {
      if (deps.isDisposed() || deps.signal.aborted) {
        return { ok: false, reason: 'aborted' };
      }
      return mapApiErrorToFailure<TData>(error);
    }
  }

  const diagnostics = Object.freeze<AtelierHostWorkbenchDiagnosticsApi>({
    getStatus: (options) =>
      runGuarded(options?.projectId, (projectId) => apiClient.getStatus(projectId, deps.signal)),

    scanOxlintWorkspace: (options) =>
      runGuarded(options?.projectId, (projectId) =>
        apiClient.scanOxlintWorkspace(projectId, deps.signal),
      ),

    clearOxlintWorkspace: (options) =>
      runGuarded(options?.projectId, (projectId) =>
        apiClient.clearOxlintWorkspace(projectId, deps.signal),
      ),

    list: (options) =>
      runGuarded(options?.projectId, (projectId) =>
        apiClient.getDiagnostics(
          projectId,
          {
            ...(options?.path ? { path: options.path } : {}),
            ...(options?.severity ? { severity: options.severity } : {}),
            ...(options?.limit !== undefined ? { limit: options.limit } : {}),
            ...(options?.waitMs !== undefined ? { waitMs: options.waitMs } : {}),
          },
          deps.signal,
        ),
      ),

    getDefinition: (request) =>
      runGuarded(request.projectId, (projectId) =>
        apiClient.getDefinition(
          projectId,
          { path: request.path, line: request.line, column: request.column },
          deps.signal,
        ),
      ),

    getReferences: (request) =>
      runGuarded(request.projectId, (projectId) =>
        apiClient.getReferences(
          projectId,
          {
            path: request.path,
            line: request.line,
            column: request.column,
            ...(request.includeDeclaration !== undefined
              ? { includeDeclaration: request.includeDeclaration }
              : {}),
          },
          deps.signal,
        ),
      ),

    getHover: (request) =>
      runGuarded(request.projectId, (projectId) =>
        apiClient.getHover(
          projectId,
          { path: request.path, line: request.line, column: request.column },
          deps.signal,
        ),
      ),

    getDocumentSymbols: (request) =>
      runGuarded(request.projectId, (projectId) =>
        apiClient.getDocumentSymbols(projectId, { path: request.path }, deps.signal),
      ),

    syncDocument: (request) =>
      runGuarded(
        request.projectId,
        async (projectId) => {
          await apiClient.syncDocument(
            projectId,
            {
              path: request.path,
              content: request.content,
              ...(request.version !== undefined ? { version: request.version } : {}),
            },
            deps.signal,
          );
          return undefined;
        },
        { verifyActiveProjectOnResolve: false },
      ),

    closeDocument: (request) =>
      runGuarded(
        request.projectId,
        async (projectId) => {
          await apiClient.closeDocument(projectId, { path: request.path }, deps.signal);
          return undefined;
        },
        { verifyActiveProjectOnResolve: false },
      ),

    onDidChange: (listener, options) => {
      if (deps.isDisposed()) return () => undefined;
      const hasExplicitProjectId = options !== undefined && 'projectId' in options;
      const filterProjectId = options?.projectId ?? null;
      let active = true;
      const unsubscribe = apiClient.subscribe((event) => {
        if (!active || deps.isDisposed()) return;
        const targetProject = hasExplicitProjectId ? filterProjectId : deps.getActiveProjectId();
        if (!targetProject || event.projectId !== targetProject) return;
        listener(event);
      });
      const removeCleanup = deps.registerCleanup(() => {
        if (!active) return;
        active = false;
        unsubscribe();
      });
      return () => {
        if (!active) return;
        active = false;
        removeCleanup();
        unsubscribe();
      };
    },

    onProgress: (listener, options) => {
      if (deps.isDisposed()) return () => undefined;
      const hasExplicitProjectId = options !== undefined && 'projectId' in options;
      const filterProjectId = options?.projectId ?? null;
      let active = true;
      const unsubscribe = apiClient.subscribeProgress((event) => {
        if (!active || deps.isDisposed()) return;
        const targetProject = hasExplicitProjectId ? filterProjectId : deps.getActiveProjectId();
        if (!targetProject || event.projectId !== targetProject) return;
        listener(event);
      });
      const removeCleanup = deps.registerCleanup(() => {
        if (!active) return;
        active = false;
        unsubscribe();
      });
      return () => {
        if (!active) return;
        active = false;
        removeCleanup();
        unsubscribe();
      };
    },
  });

  const prefetchFileContent = (request: ReadWorkspaceFileRequest): void => {
    if (deps.isDisposed() || deps.signal.aborted) return;
    const projectId = resolveProjectId(request.projectId);
    if (!projectId || !request.path) return;
    void prefetchProjectFileContent(projectId, { path: request.path });
  };

  const readFileContent = (
    request: ReadWorkspaceFileRequest,
  ): Promise<WorkbenchActionResult<ReadProjectFileResponse>> =>
    runGuarded(
      request.projectId,
      (projectId) => apiClient.readFile(projectId, { path: request.path }, deps.signal),
      { verifyActiveProjectOnResolve: false },
    );

  const saveFileContent = (
    request: SaveWorkspaceFileRequest,
  ): Promise<WorkbenchActionResult<SaveProjectFileResponse>> => {
    const { path, content, expectedMtimeMs, expectedVersion } = request;
    if (request.encoding && (expectedMtimeMs === undefined || !expectedVersion)) {
      return Promise.resolve({
        ok: false,
        reason: 'invalid-target',
        message: 'Missing binary document version.',
      });
    }
    const input =
      request.encoding && expectedMtimeMs !== undefined && expectedVersion
        ? { path, content, encoding: request.encoding, expectedMtimeMs, expectedVersion }
        : { path, content, expectedMtimeMs };
    return runGuarded(
      request.projectId,
      (projectId) => apiClient.saveFile(projectId, input, deps.signal),
      { verifyActiveProjectOnResolve: false },
    );
  };

  return { diagnostics, readFileContent, prefetchFileContent, saveFileContent };
}
