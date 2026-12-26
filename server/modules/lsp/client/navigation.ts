/**
 * @file stdio LSP 客户端的代码导航、悬停、符号与颜色查询处理器。
 * @implementation 封装 definition/typeDefinition/implementation/documentHighlight/references/hover/documentSymbol/documentColor 请求与结果归一化。
 * @updated 2026-12-26T00:42:00-08:00
 */
import {
  DefinitionRequest,
  DocumentColorRequest,
  DocumentHighlightRequest,
  DocumentSymbolRequest,
  HoverRequest,
  ImplementationRequest,
  ReferencesRequest,
  TypeDefinitionRequest,
  type DocumentHighlight as ProtocolDocumentHighlight,
} from 'vscode-languageserver-protocol';
import { AppError } from '#shared/errors.js';
import type {
  LspColorInformation,
  LspDocumentHighlight,
  LspDocumentHighlightKind,
} from '#shared/lsp/index.js';
import { normalizeDocumentSymbols } from '../document-symbols.js';
import type { LspBackendClient } from '../types.js';
import type { LspCapabilitiesTracker } from './capabilities.js';
import type { LspDocumentsController } from './documents.js';
import {
  DYNAMIC_CAPABILITY_WAIT_MS,
  MAX_REFERENCES,
  normalizeHover,
  normalizeLocations,
  sendCancellableRequest,
  type LspClientSharedContext,
} from './protocol-helpers.js';

export type LspNavigationHandlers = Pick<
  LspBackendClient,
  | 'getDefinition'
  | 'getTypeDefinition'
  | 'getImplementation'
  | 'getDocumentHighlights'
  | 'getReferences'
  | 'getHover'
  | 'getDocumentSymbols'
  | 'getDocumentColors'
>;

export function createNavigationHandlers(options: {
  readonly ctx: LspClientSharedContext;
  readonly capabilities: LspCapabilitiesTracker;
  readonly documents: LspDocumentsController;
}): LspNavigationHandlers {
  const { ctx, capabilities, documents } = options;
  const { connection, projectRoot, isDisposed, uriForRelative, resolveExternalLocation } = ctx;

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
  };
}
