/**
 * @file stdio LSP 客户端的代码动作、命令执行、重命名与格式化请求处理器。
 * @implementation 封装 codeAction（含 onlyQuickFix 零诊断短路、懒加载 resolve、TS 补充快速修复）、串行化 workspace/executeCommand（配合 applyEdit 收集器）、prepareRename/renameSymbol 与 documentFormatting。
 * @updated 2026-12-26T02:25:00-06:00
 */
import {
  CodeActionRequest,
  CodeActionResolveRequest,
  DocumentFormattingRequest,
  ExecuteCommandRequest,
  PrepareRenameRequest,
  RenameRequest,
  type Diagnostic as ProtocolDiagnostic,
} from 'vscode-languageserver-protocol';
import type { LspDiagnostic } from '#shared/lsp/index.js';
import { buildSupplementalTsQuickFixes, hasUnusedImportDiagnostic } from '../ts-quickfixes.js';
import type { LspBackendClient } from '../types.js';
import {
  normalizeProtocolCodeActions,
  normalizeProtocolPrepareRename,
  normalizeProtocolWorkspaceEdit,
} from '../workspace-edit.js';
import type { LspCapabilitiesTracker } from './capabilities-and-notifications.js';
import type { LspDocumentsAndDiagnosticsController } from './documents-and-diagnostics.js';
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  filterDiagnosticsAtRange,
  isOnlyQuickFixKinds,
  sendCancellableRequest,
  type CommandEditCollector,
  type LspClientSharedContext,
} from './protocol-helpers.js';

export type LspActionsAndFormattingHandlers = Pick<
  LspBackendClient,
  'getCodeActions' | 'executeCommand' | 'prepareRename' | 'renameSymbol' | 'formatDocument'
>;

export function createActionsAndFormattingHandlers(options: {
  readonly ctx: LspClientSharedContext;
  readonly capabilities: LspCapabilitiesTracker;
  readonly documents: LspDocumentsAndDiagnosticsController;
  readonly setActiveCommandEditCollector: (collector: CommandEditCollector | null) => void;
  readonly getActiveCommandEditCollector: () => CommandEditCollector | null;
}): LspActionsAndFormattingHandlers {
  const {
    ctx,
    capabilities,
    documents,
    setActiveCommandEditCollector,
    getActiveCommandEditCollector,
  } = options;
  const { connection, spec, projectRoot, isDisposed, uriForRelative } = ctx;
  let commandExecutionQueue: Promise<unknown> = Promise.resolve();

  return {
    async getCodeActions(relativePath, range, reqOptions = {}) {
      if (!capabilities.supportsCodeAction || isDisposed()) return [];
      await documents.ensureFileOpened(relativePath);

      let cached: readonly LspDiagnostic[] = documents.diagnosticsByFile.get(relativePath) ?? [];
      let matchingLspDiagnostics = filterDiagnosticsAtRange(cached, range);
      if (matchingLspDiagnostics.length === 0 && !isDisposed()) {
        if (capabilities.supportsPullDiagnostics) {
          if (
            !documents.diagnosticsSettledFiles.has(relativePath) ||
            documents.pendingPullFiles.has(relativePath)
          ) {
            cached = await documents
              .pullDiagnostics(relativePath, DEFAULT_REQUEST_TIMEOUT_MS, reqOptions.signal)
              .catch(() => cached);
            matchingLspDiagnostics = filterDiagnosticsAtRange(cached, range);
          }
        } else if (
          !documents.diagnosticsSettledFiles.has(relativePath) ||
          documents.pendingPushFiles.has(relativePath)
        ) {
          await documents
            .waitForDiagnostics(relativePath, 3_000, reqOptions.signal)
            .catch(() => undefined);
          cached = documents.diagnosticsByFile.get(relativePath) ?? cached;
          matchingLspDiagnostics = filterDiagnosticsAtRange(cached, range);
        }
      }

      if (isDisposed() || reqOptions.signal?.aborted) return [];
      const onlyQuickFix = isOnlyQuickFixKinds(reqOptions.only);
      if (onlyQuickFix && matchingLspDiagnostics.length === 0) {
        return [];
      }

      const matchingDiagnostics: ProtocolDiagnostic[] = matchingLspDiagnostics.map((diag) => ({
        range: {
          start: { line: Math.max(0, diag.line - 1), character: Math.max(0, diag.column - 1) },
          end: {
            line: Math.max(0, diag.endLine - 1),
            character: Math.max(0, diag.endColumn - 1),
          },
        },
        severity:
          diag.severity === 'error'
            ? 1
            : diag.severity === 'warning'
              ? 2
              : diag.severity === 'info'
                ? 3
                : 4,
        message: diag.message,
        ...(diag.code !== undefined ? { code: diag.code } : {}),
        ...(diag.source ? { source: diag.source } : {}),
      }));

      const lspRange = {
        start: {
          line: Math.max(0, range.line - 1),
          character: Math.max(0, range.column - 1),
        },
        end: {
          line: Math.max(0, range.endLine - 1),
          character: Math.max(0, range.endColumn - 1),
        },
      };

      const resolveLazyActions = async (rawList: unknown): Promise<unknown> => {
        if (!Array.isArray(rawList) || !capabilities.supportsCodeActionResolve || isDisposed()) {
          return rawList;
        }
        let unresolvedBudget = 8;
        const resolved = await Promise.all(
          rawList.map(async (item) => {
            if (!item || typeof item !== 'object') return item;
            const rec = item as Record<string, unknown>;
            if (rec['edit'] || rec['command']) return item;
            if (unresolvedBudget <= 0) return item;
            unresolvedBudget -= 1;
            try {
              return await sendCancellableRequest(
                (token) =>
                  connection.sendRequest(
                    CodeActionResolveRequest.type,
                    item as Parameters<typeof connection.sendRequest>[1],
                    token,
                  ),
                reqOptions.signal,
                3_000,
              );
            } catch {
              return item;
            }
          }),
        );
        return resolved;
      };

      const raw = await sendCancellableRequest(
        (token) =>
          connection.sendRequest(
            CodeActionRequest.type,
            {
              textDocument: { uri: uriForRelative(relativePath) },
              range: lspRange,
              context: {
                diagnostics: matchingDiagnostics,
                ...(reqOptions.only && reqOptions.only.length > 0
                  ? { only: [...reqOptions.only] }
                  : {}),
              },
            },
            token,
          ),
        reqOptions.signal,
        DEFAULT_REQUEST_TIMEOUT_MS,
      );
      const resolvedRaw = await resolveLazyActions(raw);
      const actions = normalizeProtocolCodeActions(resolvedRaw, projectRoot, spec.serverId);

      const wantsQuickFix =
        !reqOptions.only ||
        reqOptions.only.length === 0 ||
        reqOptions.only.some((kind) => kind === 'quickfix' || kind.startsWith('quickfix.'));

      if (spec.serverId === 'typescript' && wantsQuickFix && matchingLspDiagnostics.length > 0) {
        const docText = documents.openDocuments.get(relativePath)?.text ?? '';
        let serverSourceActions: ReturnType<typeof normalizeProtocolCodeActions> | undefined;
        if (docText && hasUnusedImportDiagnostic(docText, matchingLspDiagnostics)) {
          const rawSource = await sendCancellableRequest(
            (token) =>
              connection.sendRequest(
                CodeActionRequest.type,
                {
                  textDocument: { uri: uriForRelative(relativePath) },
                  range: lspRange,
                  context: {
                    diagnostics: matchingDiagnostics,
                    only: ['source.removeUnusedImports.ts', 'source.organizeImports.ts'],
                  },
                },
                token,
              ),
            reqOptions.signal,
            3_000,
          ).catch(() => null);
          if (rawSource) {
            const resolvedSource = await resolveLazyActions(rawSource);
            serverSourceActions = normalizeProtocolCodeActions(
              resolvedSource,
              projectRoot,
              spec.serverId,
            );
          }
        }
        const supplemental = buildSupplementalTsQuickFixes({
          serverId: spec.serverId,
          relativePath,
          documentText: docText,
          diagnostics: matchingLspDiagnostics,
          existingActions: actions,
          serverSourceActions,
        });
        if (supplemental.length > 0) {
          return [...actions, ...supplemental];
        }
      }

      return actions;
    },

    async executeCommand(command, args, signal) {
      if (isDisposed() || !capabilities.supportsExecuteCommand || signal?.aborted) return {};
      const run = async () => {
        if (isDisposed() || signal?.aborted) return {};
        const collector: CommandEditCollector = { changes: [] };
        setActiveCommandEditCollector(collector);
        try {
          const result = await sendCancellableRequest(
            (token) =>
              connection.sendRequest(
                ExecuteCommandRequest.type,
                {
                  command,
                  ...(args && args.length > 0 ? { arguments: [...args] } : {}),
                },
                token,
              ),
            signal,
            DEFAULT_REQUEST_TIMEOUT_MS,
          );
          const mergedByPath = new Map<
            string,
            Array<{
              range: { line: number; column: number; endLine: number; endColumn: number };
              newText: string;
            }>
          >();
          const createPaths = new Set<string>();
          for (const ch of collector.changes) {
            if (ch.createIfMissing) createPaths.add(ch.path);
            const existing = mergedByPath.get(ch.path);
            if (existing) existing.push(...ch.edits);
            else mergedByPath.set(ch.path, [...ch.edits]);
          }
          const changes = [...mergedByPath.entries()].map(([path, edits]) => ({
            path,
            edits,
            ...(createPaths.has(path) ? { createIfMissing: true } : {}),
          }));
          return {
            ...(changes.length > 0 ? { edit: { changes } } : {}),
            ...(result !== undefined && result !== null ? { result } : {}),
          };
        } finally {
          if (getActiveCommandEditCollector() === collector) {
            setActiveCommandEditCollector(null);
          }
        }
      };
      const next = commandExecutionQueue.then(run, run);
      commandExecutionQueue = next.catch(() => undefined);
      return next;
    },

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
