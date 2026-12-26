/**
 * @file stdio LSP 客户端的文档格式化请求处理器。
 * @implementation 封装 textDocument/formatting 请求，并将 LSP 0-based TextEdit 列表归一化为 1-based 编辑区间。
 * @updated 2026-12-26T00:42:00-08:00
 */
import { DocumentFormattingRequest } from 'vscode-languageserver-protocol';
import type { LspBackendClient } from '../types.js';
import type { LspCapabilitiesTracker } from './capabilities.js';
import type { LspDocumentsController } from './documents.js';
import { sendCancellableRequest, type LspClientSharedContext } from './protocol-helpers.js';

export type LspFormattingHandlers = Pick<LspBackendClient, 'formatDocument'>;

export function createFormattingHandlers(options: {
  readonly ctx: LspClientSharedContext;
  readonly capabilities: LspCapabilitiesTracker;
  readonly documents: LspDocumentsController;
}): LspFormattingHandlers {
  const { ctx, capabilities, documents } = options;
  const { connection, isDisposed, uriForRelative } = ctx;

  return {
    async formatDocument(relativePath, formatOptions, signal) {
      if (isDisposed() || !capabilities.supportsDocumentFormatting) return null;
      await documents.ensureFileOpened(relativePath);
      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            DocumentFormattingRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              options: {
                tabSize: formatOptions?.tabSize ?? 2,
                insertSpaces: formatOptions?.insertSpaces ?? true,
              },
            },
            token,
          ),
        signal,
      );
      if (!Array.isArray(raw)) return [];
      return raw.map((edit) => ({
        range: {
          line: edit.range.start.line + 1,
          column: edit.range.start.character + 1,
          endLine: edit.range.end.line + 1,
          endColumn: edit.range.end.character + 1,
        },
        newText: edit.newText,
      }));
    },
  };
}
