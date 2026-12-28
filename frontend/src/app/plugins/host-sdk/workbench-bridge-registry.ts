/**
 * @file 工作台宿主能力桥接单例注册表。
 * @implementation 维护宿主注册的 WorkbenchPluginBridgeProvider，在入口统一调用 workbench-sanitizers 消毒参数并转发到当前工作台宿主。
 * @updated 2026-12-26T06:55:00-08:00
 */
import type { WorkbenchPanelId } from '@shared/actions';
import type {
  BuiltinPluginId,
  InsertToComposerRequest,
  OpenBrowserUrlRequest,
  OpenFilePreviewRequest,
  OpenGitDiffRequest,
  OpenGitPanelRequest,
  RunInWorkbenchTerminalRequest,
  RunInWorkbenchTerminalResult,
  WorkbenchActionResult,
  WorkbenchModuleStatus,
} from '@shared/plugins';
import {
  sanitizeOptionalPositiveInt,
  sanitizeWorkbenchBrowserUrl,
  sanitizeWorkbenchFilePath,
  sanitizeWorkbenchGitRef,
  sanitizeWorkbenchTerminalCommand,
  VALID_GIT_TABS,
} from './workbench-sanitizers';

export interface WorkbenchPluginBridgeProvider {
  readonly getActiveSessionId: () => string | null;
  readonly getActiveProjectId: () => string | null;
  readonly getModuleStatus: (moduleId: BuiltinPluginId) => WorkbenchModuleStatus;
  readonly openPanel: (panelId: WorkbenchPanelId) => Promise<WorkbenchActionResult>;
  readonly insertToComposer: (request: InsertToComposerRequest) => Promise<WorkbenchActionResult>;
  readonly runInTerminal: (
    pluginId: string,
    request: RunInWorkbenchTerminalRequest,
    signal?: AbortSignal,
  ) => Promise<WorkbenchActionResult<RunInWorkbenchTerminalResult>>;
  readonly openFilePreview?: (request: OpenFilePreviewRequest) => Promise<WorkbenchActionResult>;
  readonly openGitPanel?: (request: OpenGitPanelRequest) => Promise<WorkbenchActionResult>;
  readonly openGitDiff?: (request: OpenGitDiffRequest) => Promise<WorkbenchActionResult>;
  readonly openBrowserUrl?: (request: OpenBrowserUrlRequest) => Promise<WorkbenchActionResult>;
}

class WorkbenchPluginBridgeRegistry {
  private provider: WorkbenchPluginBridgeProvider | null = null;

  register(provider: WorkbenchPluginBridgeProvider): () => void {
    this.provider = provider;
    return () => {
      if (this.provider === provider) this.provider = null;
    };
  }

  getActiveContext(): { readonly projectId: string | null; readonly sessionId: string | null } {
    return {
      projectId: this.provider?.getActiveProjectId() ?? null,
      sessionId: this.provider?.getActiveSessionId() ?? null,
    };
  }

  getModuleStatus(moduleId: BuiltinPluginId): WorkbenchModuleStatus {
    return (
      this.provider?.getModuleStatus(moduleId) ?? {
        enabled: false,
        availability: 'unavailable',
      }
    );
  }

  async openPanel(panelId: WorkbenchPanelId): Promise<WorkbenchActionResult> {
    if (!this.provider) {
      return { ok: false, reason: 'module-unavailable', message: 'Workbench host is not ready.' };
    }
    return this.provider.openPanel(panelId);
  }

  async insertToComposer(request: InsertToComposerRequest): Promise<WorkbenchActionResult> {
    const rawText = typeof request.text === 'string' ? request.text : '';
    let sanitizedQuote: InsertToComposerRequest['quote'];
    if (request.quote !== undefined) {
      const cleanPath = sanitizeWorkbenchFilePath(request.quote.path);
      if (!cleanPath) {
        return {
          ok: false,
          reason: 'invalid-target',
          message: 'Quoted file path must be a safe workspace-relative path.',
        };
      }
      const { startLine, endLine } = request.quote;
      if (
        !Number.isInteger(startLine) ||
        startLine < 1 ||
        !Number.isInteger(endLine) ||
        endLine < startLine
      ) {
        return {
          ok: false,
          reason: 'invalid-target',
          message: 'Quoted line range must be positive integers with endLine >= startLine.',
        };
      }
      const normalizedText =
        typeof request.quote.text === 'string'
          ? request.quote.text.replace(/\r\n?/gu, '\n').trimEnd()
          : '';
      if (!normalizedText.trim()) {
        return {
          ok: false,
          reason: 'invalid-target',
          message: 'Quoted code snippet must not be empty.',
        };
      }
      const version =
        request.quote.version === 'index' || request.quote.version === 'head'
          ? request.quote.version
          : 'worktree';
      sanitizedQuote = { path: cleanPath, startLine, endLine, text: normalizedText, version };
    }
    let sanitizedContextPaths: string[] | undefined;
    if (request.contextPaths !== undefined) {
      if (!Array.isArray(request.contextPaths)) {
        return {
          ok: false,
          reason: 'invalid-target',
          message: 'Context paths must be an array of safe workspace-relative paths.',
        };
      }
      const cleaned: string[] = [];
      for (const rawPath of request.contextPaths) {
        const cleanPath = typeof rawPath === 'string' ? sanitizeWorkbenchFilePath(rawPath) : null;
        if (!cleanPath) {
          return {
            ok: false,
            reason: 'invalid-target',
            message: 'Context path must be a safe workspace-relative path.',
          };
        }
        if (!cleaned.includes(cleanPath)) cleaned.push(cleanPath);
      }
      if (cleaned.length > 0) sanitizedContextPaths = cleaned;
    }
    if (!rawText.trim() && !sanitizedQuote && !sanitizedContextPaths?.length) {
      return {
        ok: false,
        reason: 'invalid-target',
        message: 'Composer text, quote, or context path is empty.',
      };
    }
    if (!this.provider) {
      return { ok: false, reason: 'module-unavailable', message: 'Workbench host is not ready.' };
    }
    return this.provider.insertToComposer({
      ...(rawText.trim() ? { text: rawText } : {}),
      ...(sanitizedQuote ? { quote: sanitizedQuote } : {}),
      ...(sanitizedContextPaths ? { contextPaths: sanitizedContextPaths } : {}),
      mode: request.mode,
      focus: request.focus,
      ...(request.submit ? { submit: true } : {}),
    });
  }

  async runInTerminal(
    pluginId: string,
    request: RunInWorkbenchTerminalRequest,
    signal?: AbortSignal,
  ): Promise<WorkbenchActionResult<RunInWorkbenchTerminalResult>> {
    const command = sanitizeWorkbenchTerminalCommand(request.command);
    if (!command) {
      return {
        ok: false,
        reason: 'invalid-target',
        message: 'Command must be a non-empty single-line string without control characters.',
      };
    }
    if (!this.provider) {
      return { ok: false, reason: 'module-unavailable', message: 'Workbench host is not ready.' };
    }
    return this.provider.runInTerminal(pluginId, { ...request, command }, signal);
  }

  async openFilePreview(request: OpenFilePreviewRequest): Promise<WorkbenchActionResult> {
    const path = sanitizeWorkbenchFilePath(request.path);
    if (!path) {
      return {
        ok: false,
        reason: 'invalid-target',
        message: 'File path must be a safe workspace-relative path.',
      };
    }
    const lineCheck = sanitizeOptionalPositiveInt(request.line);
    const columnCheck = sanitizeOptionalPositiveInt(request.column);
    if (!lineCheck.ok || !columnCheck.ok) {
      return {
        ok: false,
        reason: 'invalid-target',
        message: 'File preview line and column must be positive integers.',
      };
    }
    if (!this.provider?.openFilePreview) {
      return { ok: false, reason: 'module-unavailable', message: 'Workbench host is not ready.' };
    }
    return this.provider.openFilePreview({
      path,
      ...(lineCheck.value !== undefined ? { line: lineCheck.value } : {}),
      ...(columnCheck.value !== undefined ? { column: columnCheck.value } : {}),
    });
  }

  async openGitPanel(request: OpenGitPanelRequest = {}): Promise<WorkbenchActionResult> {
    if (request.tab !== undefined && !VALID_GIT_TABS.has(request.tab)) {
      return {
        ok: false,
        reason: 'invalid-target',
        message: 'Git panel tab must be one of "files", "history", or "worktrees".',
      };
    }
    if (!this.provider?.openGitPanel) {
      return { ok: false, reason: 'module-unavailable', message: 'Workbench host is not ready.' };
    }
    return this.provider.openGitPanel(request.tab ? { tab: request.tab } : {});
  }

  async openGitDiff(request: OpenGitDiffRequest = {}): Promise<WorkbenchActionResult> {
    let path: string | undefined;
    if (request.path !== undefined) {
      const sanitizedPath = sanitizeWorkbenchFilePath(request.path);
      if (!sanitizedPath) {
        return {
          ok: false,
          reason: 'invalid-target',
          message: 'Git diff path must be a safe workspace-relative path.',
        };
      }
      path = sanitizedPath;
    }
    let ref: string | undefined;
    if (request.ref !== undefined) {
      const sanitizedRef = sanitizeWorkbenchGitRef(request.ref);
      if (!sanitizedRef) {
        return {
          ok: false,
          reason: 'invalid-target',
          message: 'Git ref must be a full 40-character SHA-1 or 64-character SHA-256 commit OID.',
        };
      }
      ref = sanitizedRef;
    }
    if (!this.provider?.openGitDiff) {
      return { ok: false, reason: 'module-unavailable', message: 'Workbench host is not ready.' };
    }
    return this.provider.openGitDiff({
      ...(path !== undefined ? { path } : {}),
      ...(ref !== undefined ? { ref } : {}),
    });
  }

  async openBrowserUrl(request: OpenBrowserUrlRequest): Promise<WorkbenchActionResult> {
    const url = sanitizeWorkbenchBrowserUrl(request.url);
    if (!url) {
      return {
        ok: false,
        reason: 'invalid-target',
        message: 'Browser URL must use the http:// or https:// protocol.',
      };
    }
    if (
      request.target !== undefined &&
      request.target !== 'internal' &&
      request.target !== 'external'
    ) {
      return {
        ok: false,
        reason: 'invalid-target',
        message: 'Browser target must be "internal" or "external".',
      };
    }
    if (!this.provider?.openBrowserUrl) {
      return { ok: false, reason: 'module-unavailable', message: 'Workbench host is not ready.' };
    }
    return this.provider.openBrowserUrl({
      url,
      ...(request.target ? { target: request.target } : {}),
    });
  }
}

export const workbenchPluginBridge = new WorkbenchPluginBridgeRegistry();
