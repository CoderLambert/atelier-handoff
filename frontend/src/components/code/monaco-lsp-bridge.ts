/**
 * @file 桥接 Monaco 编辑器模型与 Atelier 后端统一 LSP 服务。
 * @implementation 将 LspDiagnostic 与 LspDocumentSymbol 转换为 Monaco 标记/大纲结构、以单例方式为 TS/JS/Python/Go/Rust 注册 Definition/Hover/DocumentSymbol Provider、按源模型拦截跨文件跳转并支持 250ms 防抖草稿同步与关闭释放。
 * @updated 2026-12-21T02:05:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import {
  isBackendLspSupported,
  MONACO_BACKEND_LSP_LANGUAGES,
  type LspDiagnostic,
  type LspDocumentSymbol,
  type LspLocation,
} from '@shared/lsp';
import {
  closeLspDocument,
  getLspDefinition,
  getLspDiagnostics,
  getLspDocumentSymbols,
  getLspHover,
  syncLspDocument,
} from '@/api/lsp';
import { subscribeLspDiagnostics } from '@/app/lsp/events-bus';

export const ATELIER_LSP_MARKER_OWNER = 'atelier-lsp';

export interface MonacoModelLspContext {
  readonly projectId: string;
  readonly filePath: string;
  readonly onOpenLocation?: (location: LspLocation) => void;
  /**
   * When false, the caller owns diagnostic fetching/SSE subscription and writes markers via props.
   * Defaults to true.
   */
  readonly manageDiagnostics?: boolean;
}

export interface MarkerSeverityLike {
  readonly MarkerSeverity: {
    readonly Hint: Monaco.MarkerSeverity;
    readonly Info: Monaco.MarkerSeverity;
    readonly Warning: Monaco.MarkerSeverity;
    readonly Error: Monaco.MarkerSeverity;
  };
}

const modelContexts = new WeakMap<Monaco.editor.ITextModel, MonacoModelLspContext>();
const openLocationHandlers = new Map<string, Set<(location: LspLocation) => void>>();
let providersRegistered = false;

export function isBackendLspFile(filePath?: string, language?: string): boolean {
  return isBackendLspSupported(filePath, language);
}

export function mapFilePathToMonacoLanguage(filePath?: string, explicitLanguage?: string): string {
  const lowerExplicit = (explicitLanguage ?? '').trim().toLowerCase();
  if (lowerExplicit && lowerExplicit !== 'text' && lowerExplicit !== 'plaintext') {
    if (lowerExplicit === 'ts' || lowerExplicit === 'tsx') return 'typescript';
    if (lowerExplicit === 'js' || lowerExplicit === 'jsx') return 'javascript';
    if (lowerExplicit === 'sh' || lowerExplicit === 'bash' || lowerExplicit === 'zsh') {
      return 'shell';
    }
    if (lowerExplicit === 'yml') return 'yaml';
    return lowerExplicit;
  }
  const lower = (filePath ?? '').toLowerCase();
  if (/\.(?:tsx?|mts|cts)$/u.test(lower)) return 'typescript';
  if (/\.(?:jsx?|mjs|cjs)$/u.test(lower)) return 'javascript';
  if (lower.endsWith('.json') || lower.endsWith('.jsonc')) return 'json';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.scss')) return 'scss';
  if (lower.endsWith('.less')) return 'less';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.md') || lower.endsWith('.mdx')) return 'markdown';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
  if (lower.endsWith('.py') || lower.endsWith('.pyi')) return 'python';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.sh') || lower.endsWith('.bash') || lower.endsWith('.zsh')) return 'shell';
  return 'plaintext';
}

export function mapLspDiagnosticsToMarkers(
  monaco: MarkerSeverityLike,
  diagnostics: readonly LspDiagnostic[],
): Monaco.editor.IMarkerData[] {
  return diagnostics.map((item) => {
    let severity = monaco.MarkerSeverity.Info;
    if (item.severity === 'error') severity = monaco.MarkerSeverity.Error;
    else if (item.severity === 'warning') severity = monaco.MarkerSeverity.Warning;
    else if (item.severity === 'hint') severity = monaco.MarkerSeverity.Hint;

    const startLineNumber = Math.max(1, item.line);
    const startColumn = Math.max(1, item.column);
    const endLineNumber = Math.max(startLineNumber, item.endLine);
    const endColumn =
      endLineNumber === startLineNumber
        ? Math.max(startColumn + 1, item.endColumn)
        : Math.max(1, item.endColumn);

    return {
      severity,
      startLineNumber,
      startColumn,
      endLineNumber,
      endColumn,
      message: item.message,
      ...(item.source ? { source: item.source } : {}),
      ...(item.code !== undefined ? { code: String(item.code) } : {}),
    };
  });
}

export type MonacoMarkerInput = Pick<
  Monaco.editor.IMarker,
  | 'owner'
  | 'severity'
  | 'message'
  | 'source'
  | 'code'
  | 'startLineNumber'
  | 'startColumn'
  | 'endLineNumber'
  | 'endColumn'
>;

export function mapMonacoMarkersToLspDiagnostics(
  monaco: MarkerSeverityLike,
  filePath: string,
  markers: readonly MonacoMarkerInput[],
): LspDiagnostic[] {
  const results: LspDiagnostic[] = [];
  for (const marker of markers) {
    if (marker.owner === ATELIER_LSP_MARKER_OWNER) continue;
    let severity: LspDiagnostic['severity'] = 'info';
    if (marker.severity === monaco.MarkerSeverity.Error) severity = 'error';
    else if (marker.severity === monaco.MarkerSeverity.Warning) severity = 'warning';
    else if (marker.severity === monaco.MarkerSeverity.Hint) severity = 'hint';

    const rawCode =
      typeof marker.code === 'string'
        ? marker.code
        : marker.code && typeof marker.code === 'object' && 'value' in marker.code
          ? String(marker.code.value)
          : undefined;
    const source = marker.source || marker.owner || undefined;

    results.push({
      path: filePath,
      line: Math.max(1, marker.startLineNumber),
      column: Math.max(1, marker.startColumn),
      endLine: Math.max(marker.startLineNumber, marker.endLineNumber),
      endColumn: Math.max(1, marker.endColumn),
      severity,
      message: marker.message,
      ...(source ? { source } : {}),
      ...(rawCode !== undefined ? { code: rawCode } : {}),
    });
  }
  return results;
}

/**
 * Converts flattened depth-annotated backend LSP document symbols (1-based SymbolKind)
 * into Monaco's hierarchical DocumentSymbol tree (0-based SymbolKind) for Go to Symbol.
 */
export function mapLspDocumentSymbolsToMonaco(
  symbols: readonly LspDocumentSymbol[],
): Monaco.languages.DocumentSymbol[] {
  const roots: Monaco.languages.DocumentSymbol[] = [];
  const stack: Array<{ depth: number; node: Monaco.languages.DocumentSymbol }> = [];

  for (const sym of symbols) {
    const startLineNumber = Math.max(1, sym.line);
    const startColumn = Math.max(1, sym.column);
    const endLineNumber = Math.max(startLineNumber, sym.endLine);
    const endColumn =
      endLineNumber === startLineNumber
        ? Math.max(startColumn, sym.endColumn)
        : Math.max(1, sym.endColumn);
    const range: Monaco.IRange = {
      startLineNumber,
      startColumn,
      endLineNumber,
      endColumn,
    };
    const selectionRange: Monaco.IRange = {
      startLineNumber,
      startColumn,
      endLineNumber: startLineNumber,
      endColumn: endLineNumber === startLineNumber ? endColumn : startColumn,
    };
    const node: Monaco.languages.DocumentSymbol = {
      name: sym.name,
      detail: sym.detail ?? '',
      kind: Math.max(0, Math.min(25, sym.kind - 1)) as Monaco.languages.SymbolKind,
      tags: [],
      range,
      selectionRange,
      children: [],
    };
    const depth = Math.max(0, sym.depth);
    while (stack.length > 0 && (stack[stack.length - 1]?.depth ?? 0) >= depth) {
      stack.pop();
    }
    const parent = stack[stack.length - 1]?.node;
    if (parent?.children) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    stack.push({ depth, node });
  }

  return roots;
}

function buildLocationUri(monaco: typeof Monaco, projectId: string, filePath: string): Monaco.Uri {
  const normalized = filePath.replace(/^\/+/u, '');
  return monaco.Uri.from({
    scheme: 'atelier',
    authority: encodeURIComponent(projectId),
    path: `/${normalized}`,
  });
}

function toMonacoLocations(
  monaco: typeof Monaco,
  projectId: string,
  locations: readonly LspLocation[],
): Monaco.languages.Location[] {
  return locations.map((loc) => ({
    uri: buildLocationUri(monaco, projectId, loc.path),
    range: {
      startLineNumber: Math.max(1, loc.line),
      startColumn: Math.max(1, loc.column),
      endLineNumber: Math.max(loc.line, loc.endLine),
      endColumn: Math.max(loc.column, loc.endColumn),
    },
  }));
}

export function ensureMonacoLspProviders(monaco: typeof Monaco): void {
  if (providersRegistered) return;
  providersRegistered = true;

  for (const lang of MONACO_BACKEND_LSP_LANGUAGES) {
    monaco.languages.registerDefinitionProvider(lang, {
      async provideDefinition(model, position, token) {
        const ctx = modelContexts.get(model);
        if (!ctx) return null;
        const ac = new AbortController();
        const cancelSub = token.onCancellationRequested(() => ac.abort());
        try {
          const locations = await getLspDefinition(
            ctx.projectId,
            { path: ctx.filePath, line: position.lineNumber, column: position.column },
            ac.signal,
          );
          if (token.isCancellationRequested || locations.length === 0) return null;
          return toMonacoLocations(monaco, ctx.projectId, locations);
        } catch {
          return null;
        } finally {
          cancelSub.dispose();
        }
      },
    });

    monaco.languages.registerDocumentSymbolProvider(lang, {
      async provideDocumentSymbols(model, token) {
        const ctx = modelContexts.get(model);
        if (!ctx) return [];
        const ac = new AbortController();
        const cancelSub = token.onCancellationRequested(() => ac.abort());
        try {
          const symbols = await getLspDocumentSymbols(
            ctx.projectId,
            { path: ctx.filePath },
            ac.signal,
          );
          if (token.isCancellationRequested || symbols.length === 0) return [];
          return mapLspDocumentSymbolsToMonaco(symbols);
        } catch {
          return [];
        } finally {
          cancelSub.dispose();
        }
      },
    });

    monaco.languages.registerHoverProvider(lang, {
      async provideHover(model, position, token) {
        const ctx = modelContexts.get(model);
        if (!ctx) return null;
        const ac = new AbortController();
        const cancelSub = token.onCancellationRequested(() => ac.abort());
        try {
          const hover = await getLspHover(
            ctx.projectId,
            { path: ctx.filePath, line: position.lineNumber, column: position.column },
            ac.signal,
          );
          if (token.isCancellationRequested || !hover || !hover.contents.trim()) return null;
          return {
            contents: [{ value: hover.contents }],
            ...(hover.range
              ? {
                  range: {
                    startLineNumber: Math.max(1, hover.range.line),
                    startColumn: Math.max(1, hover.range.column),
                    endLineNumber: Math.max(hover.range.line, hover.range.endLine),
                    endColumn: Math.max(1, hover.range.endColumn),
                  },
                }
              : {}),
          };
        } catch {
          return null;
        } finally {
          cancelSub.dispose();
        }
      },
    });
  }

  monaco.editor.registerEditorOpener({
    openCodeEditor(source, resource, selectionOrPosition) {
      if (resource.scheme !== 'atelier') return false;
      const projectId = decodeURIComponent(resource.authority);
      const filePath = resource.path.replace(/^\/+/u, '');
      if (!filePath) return false;

      // Prefer the initiating editor's own handler so split editors never clobber each other.
      const sourceModel = source?.getModel();
      const sourceHandler = sourceModel
        ? modelContexts.get(sourceModel)?.onOpenLocation
        : undefined;
      const fallbackHandlers = openLocationHandlers.get(projectId);
      const fallbackHandler = fallbackHandlers
        ? [...fallbackHandlers][fallbackHandlers.size - 1]
        : undefined;
      const handler = sourceHandler ?? fallbackHandler;
      if (!handler) return false;

      const line =
        selectionOrPosition && 'startLineNumber' in selectionOrPosition
          ? selectionOrPosition.startLineNumber
          : (selectionOrPosition?.lineNumber ?? 1);
      const column =
        selectionOrPosition && 'startColumn' in selectionOrPosition
          ? selectionOrPosition.startColumn
          : (selectionOrPosition?.column ?? 1);
      handler({
        path: filePath,
        line,
        column,
        endLine: line,
        endColumn: column,
      });
      return true;
    },
  });
}

export interface AttachedModelLspHandle {
  scheduleSync(content: string): void;
  cancelSync(): void;
  applyDiagnostics(diagnostics: readonly LspDiagnostic[]): void;
  dispose(): void;
}

export function attachModelToBackendLsp(
  monaco: typeof Monaco,
  model: Monaco.editor.ITextModel,
  ctx: MonacoModelLspContext,
): AttachedModelLspHandle {
  ensureMonacoLspProviders(monaco);
  modelContexts.set(model, ctx);
  if (ctx.onOpenLocation) {
    let handlers = openLocationHandlers.get(ctx.projectId);
    if (!handlers) {
      handlers = new Set();
      openLocationHandlers.set(ctx.projectId, handlers);
    }
    handlers.add(ctx.onOpenLocation);
  }

  let disposed = false;
  let dirtySynced = false;
  let version = 1;
  let syncTimer: ReturnType<typeof setTimeout> | null = null;
  const ac = new AbortController();

  const applyDiagnostics = (diagnostics: readonly LspDiagnostic[]) => {
    if (disposed || model.isDisposed()) return;
    monaco.editor.setModelMarkers(
      model,
      ATELIER_LSP_MARKER_OWNER,
      mapLspDiagnosticsToMarkers(monaco, diagnostics),
    );
  };

  let unsubscribeSse = () => {};
  if (ctx.manageDiagnostics !== false) {
    void getLspDiagnostics(ctx.projectId, { path: ctx.filePath, waitMs: 3_000 }, ac.signal)
      .then((res) => applyDiagnostics(res.diagnostics))
      .catch(() => undefined);

    unsubscribeSse = subscribeLspDiagnostics((event) => {
      if (event.path === ctx.filePath) {
        applyDiagnostics(event.diagnostics);
      }
    }, ctx.projectId);
  }

  const cancelSync = () => {
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
  };

  const scheduleSync = (content: string) => {
    if (disposed) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      if (disposed) return;
      version += 1;
      dirtySynced = true;
      void syncLspDocument(
        ctx.projectId,
        { path: ctx.filePath, content, version },
        ac.signal,
      ).catch(() => undefined);
    }, 250);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    ac.abort();
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
    unsubscribeSse();
    modelContexts.delete(model);
    if (ctx.onOpenLocation) {
      const handlers = openLocationHandlers.get(ctx.projectId);
      if (handlers) {
        handlers.delete(ctx.onOpenLocation);
        if (handlers.size === 0) {
          openLocationHandlers.delete(ctx.projectId);
        }
      }
    }
    if (!model.isDisposed()) {
      monaco.editor.setModelMarkers(model, ATELIER_LSP_MARKER_OWNER, []);
    }
    if (dirtySynced) {
      void closeLspDocument(ctx.projectId, { path: ctx.filePath }).catch(() => undefined);
    }
  };

  return { scheduleSync, cancelSync, applyDiagnostics, dispose };
}
