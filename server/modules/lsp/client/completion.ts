/**
 * @file stdio LSP 客户端的补全、补全项解析与函数签名帮助请求处理器。
 * @implementation 封装 textDocument/completion（含动态能力等待与大结果前缀过滤）、completionItem/resolve 与 textDocument/signatureHelp。
 * @updated 2026-12-26T00:42:00-08:00
 */
import {
  CompletionRequest,
  CompletionResolveRequest,
  SignatureHelpRequest,
  SignatureHelpTriggerKind,
} from 'vscode-languageserver-protocol';
import {
  extractCompletionPrefixFromText,
  normalizeCompletionItem,
  normalizeCompletionList,
  normalizeSignatureHelp,
  toProtocolCompletionItem,
} from '../completion.js';
import type { LspBackendClient } from '../types.js';
import type { LspCapabilitiesTracker } from './capabilities.js';
import type { LspDocumentsController } from './documents.js';
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  sendCancellableRequest,
  type LspClientSharedContext,
} from './protocol-helpers.js';

export type LspCompletionHandlers = Pick<
  LspBackendClient,
  'getCompletion' | 'resolveCompletionItem' | 'getSignatureHelp'
>;

export function createCompletionHandlers(options: {
  readonly ctx: LspClientSharedContext;
  readonly capabilities: LspCapabilitiesTracker;
  readonly documents: LspDocumentsController;
}): LspCompletionHandlers {
  const { ctx, capabilities, documents } = options;
  const { connection, spec, isDisposed, uriForRelative } = ctx;

  return {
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
