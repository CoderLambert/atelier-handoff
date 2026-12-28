/**
 * @file 注册 Monaco LSP 跳转、引用、大纲、高亮、重命名与文档格式化 Provider。
 * @implementation 统一转换 LSP 位置/符号/高亮结构（含单行 endColumn 夹紧），并按语言注册 Definition、Reference、TypeDefinition、Implementation、DocumentHighlight、DocumentSymbol、Rename 与 Formatting。
 * @updated 2026-12-26T03:22:00-06:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import { hostToastStore } from '@components/ui/toast-store';
import { buildAtelierModelUri } from '../monaco-uri';
import type { LspDocumentHighlight, LspDocumentSymbol, LspLocation } from '@shared/lsp';
import {
  applyLspWorkspaceEdit,
  formatLspDocument,
  getLspDefinition,
  getLspDocumentHighlights,
  getLspDocumentSymbols,
  getLspImplementation,
  getLspReferences,
  getLspTypeDefinition,
  prepareLspRename,
  renameLspSymbol,
} from '@/api/lsp';
import { mapLspTextEditsToMonaco } from '../monaco-lsp-completion-mappers';
import {
  modelContexts,
  partitionWorkspaceEditByOpenModels,
  registeredFormattingProviderLanguages,
  resolveModelProjectAndPath,
  type InternalModelLspContext,
} from './state';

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
  monaco: PrunedMonaco,
  projectId: string,
  locations: readonly LspLocation[],
): Monaco.languages.Location[] {
  return locations.map((loc) => {
    const startLineNumber = Math.max(1, loc.line);
    const startColumn = Math.max(1, loc.column);
    const endLineNumber = Math.max(startLineNumber, loc.endLine);
    const endColumn =
      endLineNumber === startLineNumber
        ? Math.max(startColumn, loc.endColumn)
        : Math.max(1, loc.endColumn);
    return {
      uri: buildAtelierModelUri(monaco, projectId, loc.path),
      range: {
        startLineNumber,
        startColumn,
        endLineNumber,
        endColumn,
      },
    };
  });
}

export function ensureMonacoFormattingProviderForLanguage(
  monaco: PrunedMonaco,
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

export function registerNavigationAndRenameProviders(monaco: PrunedMonaco, lang: string): void {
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
}
