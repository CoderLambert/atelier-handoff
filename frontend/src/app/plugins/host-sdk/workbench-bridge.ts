/**
 * @file 维护工作台宿主能力桥接单例注册表与安全消毒函数，供 Tier 2 插件 sdk.workbench 零循环依赖调用。
 * @implementation 仅依赖 shared/plugins 与 shared/actions 纯类型，不静态引用 drafts/store/features；在桥接入口强制执行终端命令、相对路径、Git ref 与 HTTP(S) URL 安全消毒，守住单向依赖与安全边界。
 * @updated 2026-12-25T15:40:00+08:00
 */
import type { GitPanelTab, WorkbenchPanelId } from '@shared/actions';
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

const MAX_TERMINAL_COMMAND_LENGTH = 4096;
const MAX_FILE_PATH_LENGTH = 500;
const MAX_BROWSER_URL_LENGTH = 2048;
const MAX_LINE_OR_COLUMN = 1_000_000;
const VALID_GIT_TABS: ReadonlySet<GitPanelTab> = new Set(['files', 'history', 'worktrees']);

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

export function sanitizeWorkbenchTerminalCommand(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_TERMINAL_COMMAND_LENGTH) return null;
  // Disallow raw NUL or multi-line control injection.
  if (/[\0\r\n]/.test(trimmed)) return null;
  return trimmed;
}

export function sanitizeWorkbenchFilePath(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_FILE_PATH_LENGTH) return null;
  // Reject NUL, CR/LF, and ASCII control characters.
  if (/[\x00-\x1f\x7f]/u.test(trimmed)) return null;
  // Reject absolute paths (POSIX/UNC/Windows drive) and scheme-like prefixes.
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[a-zA-Z]:/u.test(trimmed)) {
    return null;
  }
  const rawSegments = trimmed.split(/[\\/]+/u);
  const normalized: string[] = [];
  for (const segment of rawSegments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') return null;
    if (/%2e|%2f|%5c/iu.test(segment)) return null;
    if (segment.replace(/[. ]+$/u, '').toLowerCase() === '.git') return null;
    normalized.push(segment);
  }
  if (normalized.length === 0) return null;
  return normalized.join('/');
}

function sanitizeOptionalPositiveInt(value: unknown): { ok: true; value?: number } | { ok: false } {
  if (value === undefined) return { ok: true };
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_LINE_OR_COLUMN
  ) {
    return { ok: false };
  }
  return { ok: true, value };
}

export function sanitizeWorkbenchGitRef(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  // Backend /git/commits/:oid/file-content enforces gitOid (full 40-char SHA-1 or 64-char SHA-256 hex).
  if (!/^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/u.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

export function sanitizeWorkbenchBrowserUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_BROWSER_URL_LENGTH) return null;
  if (/[\x00-\x1f\x7f]/u.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

class WorkbenchPluginBridgeRegistry {
  private provider: WorkbenchPluginBridgeProvider | null = null;

  register(provider: WorkbenchPluginBridgeProvider): () => void {
    this.provider = provider;
    return () => {
      if (this.provider === provider) {
        this.provider = null;
      }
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
      const startLine = request.quote.startLine;
      const endLine = request.quote.endLine;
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
      sanitizedQuote = {
        path: cleanPath,
        startLine,
        endLine,
        text: normalizedText,
        version,
      };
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
    });
  }

  async runInTerminal(
    pluginId: string,
    request: RunInWorkbenchTerminalRequest,
    signal?: AbortSignal,
  ): Promise<WorkbenchActionResult<RunInWorkbenchTerminalResult>> {
    if (!this.provider) {
      return { ok: false, reason: 'module-unavailable', message: 'Workbench host is not ready.' };
    }
    return this.provider.runInTerminal(pluginId, request, signal);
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
