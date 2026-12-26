/**
 * @file stdio LSP 客户端的协议常量、请求取消原语、能力声明构造与结果归一化辅助模块。
 * @implementation 封装 LSP 诊断/位置/悬停结果的 1-based 归一化、基于 CancellationTokenSource 与 AbortSignal 的超时/取消包装以及客户端 initialize capabilities 声明。
 * @updated 2026-12-26T02:25:00-06:00
 */
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CancellationTokenSource, type MessageConnection } from 'vscode-jsonrpc/node';
import type {
  ClientCapabilities,
  Diagnostic as ProtocolDiagnostic,
  Hover as ProtocolHover,
  Location as ProtocolLocation,
  LocationLink as ProtocolLocationLink,
  MarkedString,
  MarkupContent,
} from 'vscode-languageserver-protocol';
import { AppError } from '#shared/errors.js';
import type {
  LspDiagnostic,
  LspHoverResult,
  LspLocation,
  LspRange,
  LspSeverity,
} from '#shared/lsp/index.js';
import { isPathInside, pathsEqual } from '#server/infra/platform/path.js';
import type { LspExternalLocationResolution, LspServerSpawnSpec } from '../types.js';

export const MAX_DIAGNOSTICS_PER_FILE = 200;
export const MAX_DIAGNOSTICS_PER_CLIENT = 2000;
export const MAX_REFERENCES = 100;
export const DIAGNOSTICS_DEBOUNCE_MS = 150;
export const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
export const DEFAULT_INITIALIZE_TIMEOUT_MS = 15_000;
export const SHUTDOWN_TIMEOUT_MS = 2_000;
export const DYNAMIC_CAPABILITY_WARMUP_MS = 8_000;
export const DYNAMIC_CAPABILITY_WAIT_MS = 4_000;

export interface OpenDocumentState {
  version: number;
  lastClientVersion: number | null;
  mtimeMs: number;
  dirty: boolean;
  text: string;
}

export interface CommandEditCollector {
  changes: Array<{
    path: string;
    edits: Array<{
      range: { line: number; column: number; endLine: number; endColumn: number };
      newText: string;
    }>;
    createIfMissing?: boolean;
  }>;
}

export interface LspClientSharedContext {
  readonly spec: LspServerSpawnSpec;
  readonly projectId: string;
  readonly projectRoot: string;
  readonly connection: MessageConnection;
  readonly isDisposed: () => boolean;
  readonly uriForRelative: (relativePath: string) => string;
  readonly resolveExternalLocation?: (uri: string) => Promise<LspExternalLocationResolution | null>;
}

export function mapSeverity(severity?: number): LspSeverity {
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

export function filterDiagnosticsAtRange(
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

export function isOnlyQuickFixKinds(only?: readonly string[]): boolean {
  return (
    only !== undefined &&
    only.length > 0 &&
    only.every((kind) => kind === 'quickfix' || kind.startsWith('quickfix.'))
  );
}

export function toProjectRelativePath(uri: string, projectRoot: string): string | null {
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

export function normalizeDiagnostic(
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

export async function normalizeLocations(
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

export function normalizeHover(raw: ProtocolHover | null | undefined): LspHoverResult | null {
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

export function sendCancellableRequest<TResult>(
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

export function awaitWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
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
}

export function buildClientCapabilities(): ClientCapabilities {
  return {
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
  };
}
