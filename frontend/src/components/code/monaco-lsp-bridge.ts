/**
 * @file 桥接 Monaco 编辑器模型与 Atelier 后端统一 LSP 服务。
 * @implementation 转换诊断、大纲与文档高亮结构（含单行 endColumn 夹紧），注册 Definition/Reference/TypeDefinition/Implementation/DocumentHighlight/Hover/DocumentSymbol/Completion/SignatureHelp/CodeAction Provider，对非后端 LSP 告警或空告警的 onlyQuickFix 本地短路，为跨文件 Peek 预加载只读预览模型，并在光标高亮路径避免强制 flushSyncNow。
 * @updated 2026-12-23T20:12:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import { hostToastStore } from '@components/ui/toast-store';
import { buildAtelierModelUri, isExternalVirtualPath, parseAtelierModelUri } from './monaco-uri';
import {
  getLanguageTriggerCharacters,
  isBackendLspSupported,
  LSP_LANGUAGE_TO_MONACO,
  MONACO_BACKEND_LSP_LANGUAGES,
  MONACO_FORMATTABLE_LANGUAGES,
  resolveMonacoLanguageId,
  type LspCompletionItem,
  type LspCompletionTriggerKind,
  type LspDiagnostic,
  type LspDocumentHighlight,
  type LspDocumentSymbol,
  type LspLocation,
  type LspStatusSummary,
  type DynamicLspLanguageRule,
  type LspWorkspaceEdit,
  type LspWorkspaceFileEdit,
  type ResolveMonacoLanguageOptions,
} from '@shared/lsp';
import {
  applyLspWorkspaceEdit,
  executeLspCommand,
  closeLspDocument,
  formatLspDocument,
  getLspCodeActions,
  getLspCompletion,
  getLspDefinition,
  getLspDiagnostics,
  getLspDocumentHighlights,
  getLspDocumentSymbols,
  getLspHover,
  getLspImplementation,
  getLspReferences,
  getLspTypeDefinition,
  getLspSignatureHelp,
  getLspStatus,
  prepareLspRename,
  renameLspSymbol,
  resolveLspCompletionItem,
  syncLspDocument,
} from '@/api/lsp';
import { subscribeLspDiagnostics } from '@/app/lsp/events-bus';
import {
  mapLspCompletionItemToMonaco,
  mapLspSignatureHelpToMonaco,
  mapLspTextEditsToMonaco,
} from './monaco-lsp-completion-mappers';

export const ATELIER_LSP_MARKER_OWNER = 'atelier-lsp';

function isAtelierLspMarkerOwner(owner?: string): boolean {
  if (!owner) return false;
  return owner === ATELIER_LSP_MARKER_OWNER || owner.startsWith(`${ATELIER_LSP_MARKER_OWNER}:`);
}

function readMarkerOwner(marker: Monaco.editor.IMarkerData): string | undefined {
  if ('owner' in marker && typeof marker.owner === 'string') {
    return marker.owner;
  }
  return undefined;
}

function isRangeOverlappingMarker(
  range: Pick<Monaco.IRange, 'startLineNumber' | 'startColumn' | 'endLineNumber' | 'endColumn'>,
  marker: Pick<
    Monaco.editor.IMarkerData,
    'startLineNumber' | 'startColumn' | 'endLineNumber' | 'endColumn'
  >,
): boolean {
  return !(
    marker.endLineNumber < range.startLineNumber ||
    marker.startLineNumber > range.endLineNumber ||
    (marker.endLineNumber === range.startLineNumber && marker.endColumn < range.startColumn) ||
    (marker.startLineNumber === range.endLineNumber && marker.startColumn > range.endColumn)
  );
}

interface RegisteredCompletionProviderEntry {
  readonly disposable: Monaco.IDisposable;
  readonly triggersKey: string;
}

const completionProvidersByMonaco = new WeakMap<
  typeof Monaco,
  Map<string, RegisteredCompletionProviderEntry>
>();

const delegatedCompletionServerIds = new Map<string, number>();

export function registerDelegatedCompletionServer(serverId: string): Monaco.IDisposable {
  delegatedCompletionServerIds.set(serverId, (delegatedCompletionServerIds.get(serverId) ?? 0) + 1);
  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      const next = (delegatedCompletionServerIds.get(serverId) ?? 0) - 1;
      if (next <= 0) {
        delegatedCompletionServerIds.delete(serverId);
      } else {
        delegatedCompletionServerIds.set(serverId, next);
      }
    },
  };
}

export function isCompletionServerDelegated(serverId: string): boolean {
  return (delegatedCompletionServerIds.get(serverId) ?? 0) > 0;
}

export function getDefaultCompletionTriggerCharacters(lang: string): readonly string[] {
  return getLanguageTriggerCharacters(lang);
}

function registerLanguageCompletionProvider(
  monaco: typeof Monaco,
  lang: string,
  triggerCharacters: readonly string[],
): void {
  let langMap = completionProvidersByMonaco.get(monaco);
  if (!langMap) {
    langMap = new Map();
    completionProvidersByMonaco.set(monaco, langMap);
  }
  const deduped = [...new Set(triggerCharacters.filter((ch) => ch.length === 1))];
  const triggersKey = [...deduped].sort().join('');
  const existing = langMap.get(lang);
  if (existing && existing.triggersKey === triggersKey) return;
  existing?.disposable.dispose();

  const disposable = monaco.languages.registerCompletionItemProvider(lang, {
    triggerCharacters: deduped,
    async provideCompletionItems(model, position, context, token) {
      const ctx = modelContexts.get(model);
      if (!ctx) return null;
      const ac = new AbortController();
      const cancelSub = token.onCancellationRequested(() => ac.abort());
      try {
        await ctx.flushSyncNow();
        if (token.isCancellationRequested) return null;
        const excludedServers =
          delegatedCompletionServerIds.size > 0 ? [...delegatedCompletionServerIds.keys()] : [];
        const result = await getLspCompletion(
          ctx.projectId,
          {
            path: ctx.filePath,
            line: position.lineNumber,
            column: position.column,
            triggerKind: mapMonacoTriggerKind(context.triggerKind),
            ...(context.triggerCharacter ? { triggerCharacter: context.triggerCharacter } : {}),
            ...(excludedServers.length > 0 ? { excludeServerIds: excludedServers } : {}),
          },
          ac.signal,
        );
        const visibleItems =
          delegatedCompletionServerIds.size > 0
            ? result.items.filter(
                (raw) => !raw.serverId || !delegatedCompletionServerIds.has(raw.serverId),
              )
            : result.items;
        if (token.isCancellationRequested || visibleItems.length === 0) return null;
        const word = model.getWordUntilPosition(position);
        const defaultRange: Monaco.IRange = {
          startLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endLineNumber: position.lineNumber,
          endColumn: word.endColumn,
        };
        const suggestions = visibleItems.map((raw) => {
          const mapped = mapLspCompletionItemToMonaco(monaco, raw, defaultRange);
          completionRawItems.set(mapped, {
            projectId: ctx.projectId,
            filePath: ctx.filePath,
            raw,
          });
          return mapped;
        });
        return { incomplete: result.isIncomplete, suggestions };
      } catch {
        return null;
      } finally {
        cancelSub.dispose();
      }
    },
    async resolveCompletionItem(item, token) {
      const meta = completionRawItems.get(item);
      if (!meta) return item;
      const ac = new AbortController();
      const cancelSub = token.onCancellationRequested(() => ac.abort());
      try {
        const resolved = await resolveLspCompletionItem(
          meta.projectId,
          { path: meta.filePath, item: meta.raw },
          ac.signal,
        );
        if (token.isCancellationRequested) return item;
        const additionalTextEdits = mapLspTextEditsToMonaco(resolved.additionalTextEdits);
        return {
          ...item,
          ...(resolved.detail ? { detail: resolved.detail } : {}),
          ...(resolved.documentation ? { documentation: { value: resolved.documentation } } : {}),
          ...(additionalTextEdits ? { additionalTextEdits } : {}),
        };
      } catch {
        return item;
      } finally {
        cancelSub.dispose();
      }
    },
  });
  langMap.set(lang, { disposable, triggersKey });
}

export function syncLspCompletionTriggerCharacters(
  monaco: typeof Monaco,
  status: LspStatusSummary,
): void {
  const byLang = new Map<string, Set<string>>();
  for (const lang of MONACO_BACKEND_LSP_LANGUAGES) {
    byLang.set(lang, new Set(getDefaultCompletionTriggerCharacters(lang)));
  }
  for (const server of status.servers) {
    const serverTriggers = server.completionTriggerCharacters;
    if (!serverTriggers || serverTriggers.length === 0) continue;
    for (const lspLang of server.languageIds) {
      const monacoLang = LSP_LANGUAGE_TO_MONACO[lspLang] ?? lspLang;
      if (!monacoLang) continue;
      const merged =
        byLang.get(monacoLang) ?? new Set(getDefaultCompletionTriggerCharacters(monacoLang));
      byLang.set(monacoLang, merged);
      for (const ch of serverTriggers) {
        if (ch.length === 1) merged.add(ch);
      }
    }
  }
  for (const [lang, triggers] of byLang.entries()) {
    registerLanguageCompletionProvider(monaco, lang, [...triggers]);
  }
}

export interface OpenLocationMeta {
  readonly origin?: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
  };
  readonly fromPeek?: boolean;
}

export interface MonacoModelLspContext {
  readonly projectId: string;
  readonly filePath: string;
  readonly editor?: Monaco.editor.IStandaloneCodeEditor;
  readonly onOpenLocation?: (location: LspLocation, meta?: OpenLocationMeta) => void;
  readonly manageDiagnostics?: boolean;
}

interface InternalModelLspContext extends MonacoModelLspContext {
  readonly flushSyncNow: () => Promise<void>;
  readonly getCodeActions?: typeof getLspCodeActions;
}

interface HostEditorLspBinding {
  readonly projectId: string;
  readonly filePath: string;
  readonly editor?: Monaco.editor.IStandaloneCodeEditor;
  readonly onOpenLocation: (location: LspLocation, meta?: OpenLocationMeta) => void;
}

export interface MarkerSeverityLike {
  readonly MarkerSeverity: {
    readonly Hint: Monaco.MarkerSeverity;
    readonly Info: Monaco.MarkerSeverity;
    readonly Warning: Monaco.MarkerSeverity;
    readonly Error: Monaco.MarkerSeverity;
  };
}

interface SharedModelLspEntry {
  readonly projectId: string;
  readonly filePath: string;
  refCount: number;
  disposed: boolean;
  readonly scheduleSync: (content: string) => void;
  readonly flushSyncNow: () => Promise<void>;
  readonly cancelSync: () => void;
  readonly applyDiagnostics: (diagnostics: readonly LspDiagnostic[]) => void;
  readonly teardown: () => void;
}

const modelContexts = new WeakMap<Monaco.editor.ITextModel, InternalModelLspContext>();
const sharedModelLspEntries = new WeakMap<Monaco.editor.ITextModel, SharedModelLspEntry>();
const completionRawItems = new WeakMap<
  Monaco.languages.CompletionItem,
  { readonly projectId: string; readonly filePath: string; readonly raw: LspCompletionItem }
>();
const hostBindingsByProject = new Map<string, Set<HostEditorLspBinding>>();
const hostBindingByEditor = new WeakMap<Monaco.editor.ICodeEditor, HostEditorLspBinding>();
const baseServicesRegistered = new WeakSet<typeof Monaco>();
const registeredLspProviderLanguages = new WeakMap<typeof Monaco, Set<string>>();
const registeredFormattingProviderLanguages = new WeakMap<typeof Monaco, Set<string>>();

export function getModelLspContext(
  model: Monaco.editor.ITextModel,
): MonacoModelLspContext | undefined {
  const direct = modelContexts.get(model);
  if (direct) return direct;
  const parsed = resolveModelProjectAndPath(model);
  return parsed ? { projectId: parsed.projectId, filePath: parsed.filePath } : undefined;
}

export function isBackendLspFile(
  filePath?: string,
  language?: string,
  dynamicRules?: readonly DynamicLspLanguageRule[],
): boolean {
  return isBackendLspSupported(filePath, language, dynamicRules);
}

export function mapFilePathToMonacoLanguage(
  filePath?: string,
  explicitLanguage?: string,
  options?: ResolveMonacoLanguageOptions,
): string {
  return resolveMonacoLanguageId(filePath, explicitLanguage, options);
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
    if (isAtelierLspMarkerOwner(marker.owner)) {
      continue;
    }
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
    const range: Monaco.IRange = { startLineNumber, startColumn, endLineNumber, endColumn };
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

function toMonacoLocations(
  monaco: typeof Monaco,
  projectId: string,
  locations: readonly LspLocation[],
): Monaco.languages.Location[] {
  return locations.map((loc) => ({
    uri: buildAtelierModelUri(monaco, projectId, loc.path),
    range: {
      startLineNumber: Math.max(1, loc.line),
      startColumn: Math.max(1, loc.column),
      endLineNumber: Math.max(loc.line, loc.endLine),
      endColumn: Math.max(loc.column, loc.endColumn),
    },
  }));
}

function mapMonacoTriggerKind(triggerKind: number): LspCompletionTriggerKind {
  if (triggerKind === 1) return 2; // TriggerCharacter
  if (triggerKind === 2) return 3; // TriggerForIncompleteCompletions
  return 1; // Invoked
}

export { MONACO_FORMATTABLE_LANGUAGES };

function resolveModelProjectAndPath(model: Monaco.editor.ITextModel): {
  readonly projectId: string;
  readonly filePath: string;
  readonly flushSyncNow?: () => Promise<void>;
} | null {
  const ctx = modelContexts.get(model);
  if (ctx) {
    if (isExternalVirtualPath(ctx.filePath)) return null;
    return { projectId: ctx.projectId, filePath: ctx.filePath, flushSyncNow: ctx.flushSyncNow };
  }
  const parsed = parseAtelierModelUri(model.uri);
  if (!parsed) return null;
  return { projectId: parsed.projectId, filePath: parsed.relPath };
}

export function partitionWorkspaceEditByOpenModels(
  monaco: Pick<typeof Monaco, 'Uri' | 'editor'>,
  projectId: string,
  edit: LspWorkspaceEdit,
): {
  readonly openEdits: Monaco.languages.IWorkspaceTextEdit[];
  readonly closedChanges: LspWorkspaceFileEdit[];
} {
  const openModels = typeof monaco.editor.getModels === 'function' ? monaco.editor.getModels() : [];
  const openUriSet = new Set(openModels.map((m) => m.uri.toString()));
  const openEdits: Monaco.languages.IWorkspaceTextEdit[] = [];
  const closedChanges: LspWorkspaceFileEdit[] = [];

  for (const fileEdit of edit.changes) {
    const uri = buildAtelierModelUri(monaco, projectId, fileEdit.path);
    if (openUriSet.has(uri.toString())) {
      for (const te of fileEdit.edits) {
        openEdits.push({
          resource: uri,
          versionId: undefined,
          textEdit: {
            range: {
              startLineNumber: te.range.line,
              startColumn: te.range.column,
              endLineNumber: te.range.endLine,
              endColumn: te.range.endColumn,
            },
            text: te.newText,
          },
        });
      }
    } else {
      closedChanges.push(fileEdit);
    }
  }

  return { openEdits, closedChanges };
}

export function ensureMonacoFormattingProviderForLanguage(
  monaco: typeof Monaco,
  lang: string,
): void {
  const normalized = lang.trim().toLowerCase();
  if (!normalized) return;
  if (typeof monaco.languages.registerDocumentFormattingEditProvider !== 'function') return;
  let langSet = registeredFormattingProviderLanguages.get(monaco);
  if (!langSet) {
    langSet = new Set();
    registeredFormattingProviderLanguages.set(monaco, langSet);
  }
  if (langSet.has(normalized)) return;
  langSet.add(normalized);

  monaco.languages.registerDocumentFormattingEditProvider(normalized, {
    async provideDocumentFormattingEdits(model, options, token) {
      const target = resolveModelProjectAndPath(model);
      if (!target) return [];
      const versionBefore = model.getVersionId();
      const ac = new AbortController();
      const cancelSub = token.onCancellationRequested(() => ac.abort());
      const timeoutId = setTimeout(() => ac.abort(), 6500);
      try {
        if (target.flushSyncNow) {
          void Promise.resolve(target.flushSyncNow()).catch(() => undefined);
        }
        if (token.isCancellationRequested || model.isDisposed()) return [];
        const result = await formatLspDocument(
          target.projectId,
          {
            path: target.filePath,
            content: model.getValue(),
            tabSize: options.tabSize,
            insertSpaces: options.insertSpaces,
          },
          ac.signal,
        );
        if (result.error) {
          console.warn('[atelier-format]', result.formatterId ?? 'formatter', result.error);
          hostToastStore.show({
            message: `${result.formatterId ?? 'Formatter'}: ${result.error}`,
            tone: 'warning',
          });
        }
        if (
          token.isCancellationRequested ||
          model.isDisposed() ||
          model.getVersionId() !== versionBefore ||
          !result.edits.length
        ) {
          return [];
        }
        return mapLspTextEditsToMonaco(result.edits);
      } catch (error) {
        console.warn('[atelier-format] request failed', error);
        return [];
      } finally {
        clearTimeout(timeoutId);
        cancelSub.dispose();
      }
    },
  });
}

export function mapLspDocumentHighlightsToMonaco(
  monaco: Pick<typeof Monaco, 'languages'>,
  highlights: readonly LspDocumentHighlight[],
): Monaco.languages.DocumentHighlight[] {
  const kindEnum = monaco.languages.DocumentHighlightKind;
  return highlights.map((item) => {
    const startLineNumber = Math.max(1, item.range.line);
    const startColumn = Math.max(1, item.range.column);
    const endLineNumber = Math.max(startLineNumber, item.range.endLine);
    const endColumn =
      endLineNumber === startLineNumber
        ? Math.max(startColumn, item.range.endColumn)
        : Math.max(1, item.range.endColumn);
    const kind =
      item.kind === 2
        ? (kindEnum?.Read ?? 1)
        : item.kind === 3
          ? (kindEnum?.Write ?? 2)
          : (kindEnum?.Text ?? 0);
    return {
      range: {
        startLineNumber,
        startColumn,
        endLineNumber,
        endColumn,
      },
      kind,
    };
  });
}

export function ensureMonacoLspProvidersForLanguage(monaco: typeof Monaco, rawLang: string): void {
  const lang = rawLang.trim().toLowerCase();
  if (!lang || lang === 'plaintext') return;
  let langSet = registeredLspProviderLanguages.get(monaco);
  if (!langSet) {
    langSet = new Set();
    registeredLspProviderLanguages.set(monaco, langSet);
  }
  if (langSet.has(lang)) return;
  langSet.add(lang);

  {
    const provideLocations = async (
      model: Monaco.editor.ITextModel,
      token: Monaco.CancellationToken,
      fetcher: (
        ctx: InternalModelLspContext,
        signal: AbortSignal,
      ) => Promise<readonly LspLocation[]>,
    ): Promise<Monaco.languages.Location[] | null> => {
      const ctx = modelContexts.get(model);
      if (!ctx) return null;
      const ac = new AbortController();
      const cancelSub = token.onCancellationRequested(() => ac.abort());
      try {
        await ctx.flushSyncNow();
        if (token.isCancellationRequested) return null;
        const locations = await fetcher(ctx, ac.signal);
        if (token.isCancellationRequested || locations.length === 0) return null;
        return toMonacoLocations(monaco, ctx.projectId, locations);
      } catch {
        return null;
      } finally {
        cancelSub.dispose();
      }
    };

    monaco.languages.registerDefinitionProvider(lang, {
      provideDefinition(model, position, token) {
        return provideLocations(model, token, (ctx, signal) =>
          getLspDefinition(
            ctx.projectId,
            { path: ctx.filePath, line: position.lineNumber, column: position.column },
            signal,
          ),
        );
      },
    });

    if (typeof monaco.languages.registerReferenceProvider === 'function') {
      monaco.languages.registerReferenceProvider(lang, {
        provideReferences(model, position, context, token) {
          return provideLocations(model, token, (ctx, signal) =>
            getLspReferences(
              ctx.projectId,
              {
                path: ctx.filePath,
                line: position.lineNumber,
                column: position.column,
                includeDeclaration: context.includeDeclaration,
              },
              signal,
            ),
          );
        },
      });
    }

    if (typeof monaco.languages.registerTypeDefinitionProvider === 'function') {
      monaco.languages.registerTypeDefinitionProvider(lang, {
        provideTypeDefinition(model, position, token) {
          return provideLocations(model, token, (ctx, signal) =>
            getLspTypeDefinition(
              ctx.projectId,
              { path: ctx.filePath, line: position.lineNumber, column: position.column },
              signal,
            ),
          );
        },
      });
    }

    if (typeof monaco.languages.registerImplementationProvider === 'function') {
      monaco.languages.registerImplementationProvider(lang, {
        provideImplementation(model, position, token) {
          return provideLocations(model, token, (ctx, signal) =>
            getLspImplementation(
              ctx.projectId,
              { path: ctx.filePath, line: position.lineNumber, column: position.column },
              signal,
            ),
          );
        },
      });
    }

    if (typeof monaco.languages.registerDocumentHighlightProvider === 'function') {
      monaco.languages.registerDocumentHighlightProvider(lang, {
        async provideDocumentHighlights(model, position, token) {
          const ctx = modelContexts.get(model);
          if (!ctx || token.isCancellationRequested) return null;
          const ac = new AbortController();
          const cancelSub = token.onCancellationRequested(() => ac.abort());
          try {
            const highlights = await getLspDocumentHighlights(
              ctx.projectId,
              { path: ctx.filePath, line: position.lineNumber, column: position.column },
              ac.signal,
            );
            if (token.isCancellationRequested || highlights.length === 0) return null;
            return mapLspDocumentHighlightsToMonaco(monaco, highlights);
          } catch {
            return null;
          } finally {
            cancelSub.dispose();
          }
        },
      });
    }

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

    registerLanguageCompletionProvider(monaco, lang, getDefaultCompletionTriggerCharacters(lang));

    monaco.languages.registerSignatureHelpProvider(lang, {
      signatureHelpTriggerCharacters: ['(', ','],
      signatureHelpRetriggerCharacters: [',', ')'],
      async provideSignatureHelp(model, position, token, context) {
        const ctx = modelContexts.get(model);
        if (!ctx) return null;
        const ac = new AbortController();
        const cancelSub = token.onCancellationRequested(() => ac.abort());
        try {
          await ctx.flushSyncNow();
          if (token.isCancellationRequested) return null;
          const sig = await getLspSignatureHelp(
            ctx.projectId,
            {
              path: ctx.filePath,
              line: position.lineNumber,
              column: position.column,
              ...(context.triggerCharacter ? { triggerCharacter: context.triggerCharacter } : {}),
              isRetrigger: context.isRetrigger,
            },
            ac.signal,
          );
          if (token.isCancellationRequested || !sig || sig.signatures.length === 0) return null;
          return {
            value: mapLspSignatureHelpToMonaco(sig),
            dispose: () => {},
          };
        } catch {
          return null;
        } finally {
          cancelSub.dispose();
        }
      },
    });
  }

  if (typeof monaco.languages.registerCodeActionProvider === 'function') {
    {
      monaco.languages.registerCodeActionProvider(lang, {
        async provideCodeActions(model, range, context, token) {
          const ctx = modelContexts.get(model);
          if (!ctx) return { actions: [], dispose: () => {} };
          const onlyQuickFix =
            context.only === 'quickfix' || Boolean(context.only?.startsWith('quickfix.'));
          if (onlyQuickFix) {
            const markers = Array.isArray(context.markers) ? context.markers : [];
            if (markers.length === 0) {
              return { actions: [], dispose: () => {} };
            }
            const owners = markers.map((marker) => readMarkerOwner(marker));
            if (owners.some((owner) => owner !== undefined)) {
              if (!owners.some((owner) => isAtelierLspMarkerOwner(owner))) {
                return { actions: [], dispose: () => {} };
              }
            } else if (typeof monaco.editor.getModelMarkers === 'function') {
              const lspMarkers = monaco.editor
                .getModelMarkers({ resource: model.uri })
                .filter(
                  (marker) =>
                    isAtelierLspMarkerOwner(marker.owner) &&
                    isRangeOverlappingMarker(range, marker),
                );
              if (lspMarkers.length === 0) {
                return { actions: [], dispose: () => {} };
              }
            }
          }
          const ac = new AbortController();
          const cancelSub = token.onCancellationRequested(() => ac.abort());
          try {
            await ctx.flushSyncNow();
            if (token.isCancellationRequested || model.isDisposed()) {
              return { actions: [], dispose: () => {} };
            }
            const fetchCodeActions = ctx.getCodeActions ?? getLspCodeActions;
            const rawActions = await fetchCodeActions(
              ctx.projectId,
              {
                path: ctx.filePath,
                range: {
                  line: range.startLineNumber,
                  column: range.startColumn,
                  endLine: range.endLineNumber,
                  endColumn: range.endColumn,
                },
                ...(context.only ? { only: [context.only] } : {}),
              },
              ac.signal,
            );
            if (token.isCancellationRequested) return { actions: [], dispose: () => {} };
            const mapped: Monaco.languages.CodeAction[] = [];
            for (const act of rawActions) {
              if (act.edit) {
                const { openEdits, closedChanges } = partitionWorkspaceEditByOpenModels(
                  monaco,
                  ctx.projectId,
                  act.edit,
                );
                if (openEdits.length === 0 && closedChanges.length === 0) continue;
                mapped.push({
                  title: act.title,
                  ...(act.kind ? { kind: act.kind } : {}),
                  ...(act.isPreferred !== undefined ? { isPreferred: act.isPreferred } : {}),
                  ...(openEdits.length > 0 ? { edit: { edits: openEdits } } : {}),
                  ...(closedChanges.length > 0
                    ? {
                        command: {
                          id: 'atelier.lsp.applyClosedWorkspaceEdit',
                          title: act.title,
                          arguments: [
                            ctx.projectId,
                            closedChanges,
                            act.command
                              ? {
                                  projectId: ctx.projectId,
                                  filePath: ctx.filePath,
                                  serverId: act.serverId,
                                  command: act.command.command,
                                  arguments: act.command.arguments,
                                }
                              : undefined,
                          ],
                        },
                      }
                    : act.command
                      ? {
                          command: {
                            id: 'atelier.lsp.executeCodeActionCommand',
                            title: act.command.title || act.title,
                            arguments: [
                              {
                                projectId: ctx.projectId,
                                filePath: ctx.filePath,
                                serverId: act.serverId,
                                command: act.command.command,
                                arguments: act.command.arguments,
                              },
                            ],
                          },
                        }
                      : {}),
                });
              } else if (act.command) {
                mapped.push({
                  title: act.title,
                  ...(act.kind ? { kind: act.kind } : {}),
                  ...(act.isPreferred !== undefined ? { isPreferred: act.isPreferred } : {}),
                  command: {
                    id: 'atelier.lsp.executeCodeActionCommand',
                    title: act.command.title || act.title,
                    arguments: [
                      {
                        projectId: ctx.projectId,
                        filePath: ctx.filePath,
                        serverId: act.serverId,
                        command: act.command.command,
                        arguments: act.command.arguments,
                      },
                    ],
                  },
                });
              }
            }
            return { actions: mapped, dispose: () => {} };
          } catch {
            return { actions: [], dispose: () => {} };
          } finally {
            cancelSub.dispose();
          }
        },
      });
    }
  }

  if (typeof monaco.languages.registerRenameProvider === 'function') {
    {
      monaco.languages.registerRenameProvider(lang, {
        async resolveRenameLocation(model, position, token) {
          const ctx = modelContexts.get(model);
          if (!ctx)
            return {
              range: new monaco.Range(1, 1, 1, 1),
              text: '',
              rejectReason: 'LSP not attached',
            };
          const ac = new AbortController();
          const cancelSub = token.onCancellationRequested(() => ac.abort());
          try {
            await ctx.flushSyncNow();
            if (token.isCancellationRequested || model.isDisposed()) return null;
            const prepared = await prepareLspRename(
              ctx.projectId,
              { path: ctx.filePath, line: position.lineNumber, column: position.column },
              ac.signal,
            );
            if (!prepared) return null;
            const targetRange = {
              startLineNumber: prepared.range.line,
              startColumn: prepared.range.column,
              endLineNumber: prepared.range.endLine,
              endColumn: prepared.range.endColumn,
            };
            const text =
              prepared.placeholder ??
              (typeof model.getValueInRange === 'function'
                ? model.getValueInRange(targetRange)
                : '');
            return { range: targetRange, text };
          } catch {
            return null;
          } finally {
            cancelSub.dispose();
          }
        },
        async provideRenameEdits(model, position, newName, token) {
          const ctx = modelContexts.get(model);
          if (!ctx) return { edits: [] };
          const ac = new AbortController();
          const cancelSub = token.onCancellationRequested(() => ac.abort());
          try {
            await ctx.flushSyncNow();
            if (token.isCancellationRequested || model.isDisposed()) return { edits: [] };
            const edit = await renameLspSymbol(
              ctx.projectId,
              {
                path: ctx.filePath,
                line: position.lineNumber,
                column: position.column,
                newName,
              },
              ac.signal,
            );
            if (!edit || token.isCancellationRequested) return { edits: [] };
            const { openEdits, closedChanges } = partitionWorkspaceEditByOpenModels(
              monaco,
              ctx.projectId,
              edit,
            );
            if (closedChanges.length > 0) {
              if (token.isCancellationRequested) return { edits: [] };
              await applyLspWorkspaceEdit(ctx.projectId, { changes: closedChanges }, ac.signal);
            }
            return { edits: openEdits };
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Rename failed';
            return { edits: [], rejectReason: message };
          } finally {
            cancelSub.dispose();
          }
        },
      });
    }
  }

  ensureMonacoFormattingProviderForLanguage(monaco, lang);
}

export function ensureMonacoLspProviders(monaco: typeof Monaco): void {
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
  monaco: typeof Monaco,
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
