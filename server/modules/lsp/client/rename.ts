/**
 * @file stdio LSP 客户端的符号重命名（prepareRename / rename）请求处理器。
 * @implementation 封装 textDocument/prepareRename 与 textDocument/rename 请求，并将工作区编辑归一化为项目内安全路径。
 * @updated 2026-12-26T00:42:00-08:00
 */
import { PrepareRenameRequest, RenameRequest } from 'vscode-languageserver-protocol';
import type { LspBackendClient } from '../types.js';
import {
  normalizeProtocolPrepareRename,
  normalizeProtocolWorkspaceEdit,
} from '../workspace-edit.js';
import type { LspCapabilitiesTracker } from './capabilities.js';
import type { LspDocumentsController } from './documents.js';
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  sendCancellableRequest,
  type LspClientSharedContext,
} from './protocol-helpers.js';

export type LspRenameHandlers = Pick<LspBackendClient, 'prepareRename' | 'renameSymbol'>;

export function createRenameHandlers(options: {
  readonly ctx: LspClientSharedContext;
  readonly capabilities: LspCapabilitiesTracker;
  readonly documents: LspDocumentsController;
}): LspRenameHandlers {
  const { ctx, capabilities, documents } = options;
  const { connection, projectRoot, isDisposed, uriForRelative } = ctx;

  return {
    async prepareRename(relativePath, line, column, signal) {
      if (!capabilities.supportsPrepareRename || isDisposed()) return null;
      await documents.ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            PrepareRenameRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
            },
            token,
          ),
        signal,
        DEFAULT_REQUEST_TIMEOUT_MS,
      );
      return normalizeProtocolPrepareRename(raw);
    },

    async renameSymbol(relativePath, line, column, newName, signal) {
      if (!capabilities.supportsRename || isDisposed()) return null;
      await documents.ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            RenameRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              position: { line: Math.max(0, line - 1), character: Math.max(0, column - 1) },
              newName,
            },
            token,
          ),
        signal,
        DEFAULT_REQUEST_TIMEOUT_MS,
      );
      return normalizeProtocolWorkspaceEdit(raw, projectRoot);
    },
  };
}
