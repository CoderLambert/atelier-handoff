/**
 * @file stdio LSP 客户端的导航查询、悬停、符号、颜色与补全请求处理器。
 * @implementation 封装 definition/typeDefinition/implementation/documentHighlight/references/hover/documentSymbol/documentColor/completion/resolveCompletionItem/signatureHelp 请求与动态能力等待、结果归一化。
 * @updated 2026-12-26T02:25:00-06:00
 */
import {
  CompletionRequest,
  CompletionResolveRequest,
  DefinitionRequest,
  DocumentColorRequest,
  DocumentHighlightRequest,
  DocumentSymbolRequest,
  HoverRequest,
  ImplementationRequest,
  ReferencesRequest,
  SignatureHelpRequest,
  SignatureHelpTriggerKind,
  TypeDefinitionRequest,
  type DocumentHighlight as ProtocolDocumentHighlight,
} from 'vscode-languageserver-protocol';
import { AppError } from '#shared/errors.js';
import type {
  LspColorInformation,
  LspDocumentHighlight,
  LspDocumentHighlightKind,
} from '#shared/lsp/index.js';
import {
  extractCompletionPrefixFromText,
  normalizeCompletionItem,
  normalizeCompletionList,
  normalizeSignatureHelp,
  toProtocolCompletionItem,
} from '../completion.js';
import { normalizeDocumentSymbols } from '../document-symbols.js';
import type { LspBackendClient } from '../types.js';
import type { LspCapabilitiesTracker } from './capabilities-and-notifications.js';
import type { LspDocumentsAndDiagnosticsController } from './documents-and-diagnostics.js';
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  DYNAMIC_CAPABILITY_WAIT_MS,
  MAX_REFERENCES,
  normalizeHover,
  normalizeLocations,
  sendCancellableRequest,
  type LspClientSharedContext,
} from './protocol-helpers.js';

export type LspNavigationAndCompletionHandlers = Pick<
  LspBackendClient,
  | 'getDefinition'
  | 'getTypeDefinition'
  | 'getImplementation'
  | 'getDocumentHighlights'
  | 'getReferences'
  | 'getHover'
  | 'getDocumentSymbols'
  | 'getDocumentColors'
  | 'getCompletion'
  | 'resolveCompletionItem'
  | 'getSignatureHelp'
>;

export function createNavigationAndCompletionHandlers(options: {
  readonly ctx: LspClientSharedContext;
  readonly capabilities: LspCapabilitiesTracker;
  readonly documents: LspDocumentsAndDiagnosticsController;
}): LspNavigationAndCompletionHandlers {
  const { ctx, capabilities, documents } = options;
  const { connection, spec, projectRoot, isDisposed, uriForRelative, resolveExternalLocation } =
    ctx;

  return {
    async getDefinition(relativePath, line, column, signal) {
      if (isDisposed()) return [];
      if (!capabilities.supportsDefinition && !capabilities.serverHasStaticNavCapabilities) {
        await capabilities.waitForDynamicCapability(
          () => capabilities.supportsDefinition,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        );
        if (signal?.aborted) {
          throw signal.reason ?? new AppError('LSP_ABORTED', '请求已取消。', 499);
        }
      }
      if (isDisposed() || !capabilities.supportsDefinition) return [];
      await documents.ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            DefinitionRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
            },
            token,
          ),
        signal,
      );
      return normalizeLocations(raw, projectRoot, 32, resolveExternalLocation);
    },

    async getTypeDefinition(relativePath, line, column, signal) {
      if (isDisposed()) return [];
      if (!capabilities.supportsTypeDefinition && !capabilities.serverHasStaticNavCapabilities) {
        await capabilities.waitForDynamicCapability(
          () => capabilities.supportsTypeDefinition,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        );
        if (signal?.aborted) {
          throw signal.reason ?? new AppError('LSP_ABORTED', '请求已取消。', 499);
        }
      }
      if (isDisposed() || !capabilities.supportsTypeDefinition) return [];
      await documents.ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            TypeDefinitionRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
            },
            token,
          ),
        signal,
      );
      return normalizeLocations(raw, projectRoot, 32, resolveExternalLocation);
    },

    async getImplementation(relativePath, line, column, signal) {
      if (isDisposed()) return [];
      if (!capabilities.supportsImplementation && !capabilities.serverHasStaticNavCapabilities) {
        await capabilities.waitForDynamicCapability(
          () => capabilities.supportsImplementation,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        );
        if (signal?.aborted) {
          throw signal.reason ?? new AppError('LSP_ABORTED', '请求已取消。', 499);
        }
      }
      if (isDisposed() || !capabilities.supportsImplementation) return [];
      await documents.ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            ImplementationRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
            },
            token,
          ),
        signal,
      );
      return normalizeLocations(raw, projectRoot, 32, resolveExternalLocation);
    },

    async getDocumentHighlights(relativePath, line, column, signal) {
      if (isDisposed()) return [];
      if (!capabilities.supportsDocumentHighlight && !capabilities.serverHasStaticNavCapabilities) {
        await capabilities.waitForDynamicCapability(
          () => capabilities.supportsDocumentHighlight,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        );
        if (signal?.aborted) {
          throw signal.reason ?? new AppError('LSP_ABORTED', '请求已取消。', 499);
        }
      }
      if (isDisposed() || !capabilities.supportsDocumentHighlight) return [];
      await documents.ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            DocumentHighlightRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
            },
            token,
          ),
        signal,
      );
      if (!Array.isArray(raw)) return [];
      const results: LspDocumentHighlight[] = [];
      for (const entry of raw as readonly ProtocolDocumentHighlight[]) {
        if (!entry || typeof entry !== 'object' || !entry.range) continue;
        const startLine = Math.max(1, (entry.range.start?.line ?? 0) + 1);
        const startCol = Math.max(1, (entry.range.start?.character ?? 0) + 1);
        const endLine = Math.max(startLine, (entry.range.end?.line ?? 0) + 1);
        const rawEndCol = Math.max(1, (entry.range.end?.character ?? 0) + 1);
        const endCol = endLine === startLine ? Math.max(startCol, rawEndCol) : rawEndCol;
        const kind: LspDocumentHighlightKind | undefined =
          entry.kind === 1 || entry.kind === 2 || entry.kind === 3 ? entry.kind : undefined;
        results.push({
          range: { line: startLine, column: startCol, endLine, endColumn: endCol },
          ...(kind !== undefined ? { kind } : {}),
        });
        if (results.length >= 200) break;
      }
      return results;
    },

    async getReferences(relativePath, line, column, includeDeclaration = true, signal) {
      if (isDisposed()) return [];
      if (!capabilities.supportsReferences && !capabilities.serverHasStaticNavCapabilities) {
        await capabilities.waitForDynamicCapability(
          () => capabilities.supportsReferences,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        );
        if (signal?.aborted) {
          throw signal.reason ?? new AppError('LSP_ABORTED', '请求已取消。', 499);
        }
      }
      if (isDisposed() || !capabilities.supportsReferences) return [];
      await documents.ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            ReferencesRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
              context: { includeDeclaration },
            },
            token,
          ),
        signal,
      );
      return normalizeLocations(raw, projectRoot, MAX_REFERENCES, resolveExternalLocation);
    },

    async getHover(relativePath, line, column, signal) {
      if (isDisposed()) return null;
      if (!capabilities.supportsHover && !capabilities.serverHasStaticCapabilities) {
        await capabilities.waitForDynamicCapability(
          () => capabilities.supportsHover,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        );
      }
      if (isDisposed()) return null;
      await documents.ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            HoverRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
            },
            token,
          ),
        signal,
      );
      return normalizeHover(raw);
    },

    async getDocumentSymbols(relativePath, signal) {
      if (!capabilities.supportsDocumentSymbols || isDisposed()) return [];
      await documents.ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            DocumentSymbolRequest.type,
            { textDocument: { uri: uriForRelative(relativePath) } },
            token,
          ),
        signal,
      );
      return normalizeDocumentSymbols(raw);
    },

    async getDocumentColors(relativePath, signal) {
      if (isDisposed()) return [];
      if (
        !capabilities.supportsDocumentColor &&
        !(await capabilities.waitForDynamicCapability(
          () => capabilities.supportsDocumentColor,
          DYNAMIC_CAPABILITY_WAIT_MS,
          signal,
        ))
      ) {
        return [];
      }
      await documents.ensureFileOpened(relativePath);
      if (isDisposed()) return [];
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            DocumentColorRequest.type,
            { textDocument: { uri: uriForRelative(relativePath) } },
            token,
          ),
        signal,
      );
      if (!Array.isArray(raw) || raw.length === 0) return [];
      const colors: LspColorInformation[] = [];
      for (const item of raw) {
        if (!item?.range || !item?.color) continue;
        const startLine = Math.max(1, item.range.start.line + 1);
        const startColumn = Math.max(1, item.range.start.character + 1);
        const endLine = Math.max(startLine, item.range.end.line + 1);
        const rawEndColumn = Math.max(1, item.range.end.character + 1);
        colors.push({
          range: {
            line: startLine,
            column: startColumn,
            endLine,
            endColumn: endLine === startLine ? Math.max(startColumn, rawEndColumn) : rawEndColumn,
          },
          color: {
            red: Math.max(0, Math.min(1, item.color.red)),
            green: Math.max(0, Math.min(1, item.color.green)),
            blue: Math.max(0, Math.min(1, item.color.blue)),
            alpha: Math.max(0, Math.min(1, item.color.alpha)),
          },
        });
      }
      return colors;
    },

    async getCompletion(relativePath, line, column, reqOptions = {}) {
      if (isDisposed()) return { isIncomplete: false, items: [] };
      if (
        !capabilities.supportsCompletion &&
        !(await capabilities.waitForDynamicCapability(
          () => capabilities.supportsCompletion,
          reqOptions.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
          reqOptions.signal,
        ))
      ) {
        return { isIncomplete: false, items: [] };
      }
      await documents.ensureFileOpened(relativePath);
      const context =
        reqOptions.triggerKind !== undefined || reqOptions.triggerCharacter !== undefined
          ? {
              triggerKind: reqOptions.triggerKind ?? 1,
              ...(reqOptions.triggerCharacter !== undefined
                ? { triggerCharacter: reqOptions.triggerCharacter }
                : {}),
            }
          : undefined;
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            CompletionRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
              ...(context ? { context } : {}),
            },
            token,
          ),
        reqOptions.signal,
        reqOptions.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      );
      const rawItems = Array.isArray(raw) ? raw : (raw?.items ?? []);
      const docText = documents.openDocuments.get(relativePath)?.text ?? '';
      const filterPrefix =
        rawItems.length > 200
          ? extractCompletionPrefixFromText(docText, line, column, rawItems)
          : undefined;
      return normalizeCompletionList(raw, spec.serverId, filterPrefix);
    },

    async resolveCompletionItem(item, signal) {
      if (!capabilities.supportsCompletionResolve || isDisposed()) return item;
      const resolved = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            CompletionResolveRequest.type,
            toProtocolCompletionItem(item),
            token,
          ),
        signal,
        DEFAULT_REQUEST_TIMEOUT_MS,
      );
      return normalizeCompletionItem(resolved, item.serverId ?? spec.serverId);
    },

    async getSignatureHelp(relativePath, line, column, reqOptions = {}) {
      if (!capabilities.supportsSignatureHelp || isDisposed()) return null;
      await documents.ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            SignatureHelpRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
              context: {
                triggerKind: reqOptions.triggerCharacter
                  ? SignatureHelpTriggerKind.TriggerCharacter
                  : SignatureHelpTriggerKind.Invoked,
                ...(reqOptions.triggerCharacter
                  ? { triggerCharacter: reqOptions.triggerCharacter }
                  : {}),
                isRetrigger: Boolean(reqOptions.isRetrigger),
              },
            },
            token,
          ),
        reqOptions.signal,
        reqOptions.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      );
      return normalizeSignatureHelp(raw);
    },
  };
}
