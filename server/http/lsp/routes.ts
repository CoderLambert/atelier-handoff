/**
 * @file 提供宿主 LSP 诊断/语义导航/补全/签名提示/相对路径目录列举与受控工作区文件保存的 HTTP REST 路由。
 * @implementation 统一校验项目归属与请求 Schema，暴露 type-definition、implementation 与 document-highlight 等导航高亮端点，支持断连 AbortSignal 取消在途 LSP 请求，并在受控保存成功后自动向 LSP 广播 didSave 通知。
 * @updated 2027-01-01T16:56:40+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  lspCloseDocumentRequestSchema,
  lspCodeActionRequestSchema,
  lspExecuteCommandRequestSchema,
  lspCompletionRequestSchema,
  lspCompletionResolveRequestSchema,
  lspPathEntriesRequestSchema,
  lspSeveritySchema,
  lspSignatureHelpRequestSchema,
  lspSyncDocumentRequestSchema,
  saveProjectFileRequestSchema,
} from '#shared/lsp/index.js';
import type { EditorExtensionService } from '#server/modules/editor-extensions/index.js';
import {
  MAX_EDITABLE_FILE_BYTES,
  saveProjectFile,
  type LspManager,
  listRelativePathEntries,
} from '#server/modules/lsp/index.js';
import { body } from '../body.js';
import { withClientDisconnect } from '../disconnect.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';
import { handleLspEditRoutes } from './edit-routes.js';
import { handleLspNavigationRoutes } from './navigation-routes.js';

const MAX_CONTENT_BODY_BYTES = MAX_EDITABLE_FILE_BYTES + 256 * 1024;
const diagnosticsSeverityQuerySchema = z.union([z.literal('all'), lspSeveritySchema]);

export interface LspRoutesDependencies {
  readonly lsp: LspManager;
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly isShuttingDown: () => boolean;
  readonly editorExtensions?: Pick<EditorExtensionService, 'isExtensionEnabled' | 'dataDir'>;
}

export function createLspRoutes(deps: LspRoutesDependencies): RouteHandler {
  const { lsp, resolveProjectRoot, isShuttingDown, editorExtensions } = deps;
  const requireProjectRoot = (projectId: string, shutdownMsg = '服务正在关闭。'): string => {
    if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', shutdownMsg, 503);
    const projectRoot = resolveProjectRoot(projectId);
    if (!projectRoot) throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
    return projectRoot;
  };

  return async ({ req, res, url, parts, method }) => {
    if (parts[0] !== 'api' || parts[1] !== 'projects') return false;
    const projectId = parts[2];
    if (!projectId) return false;

    if (parts.length === 4 && parts[3] === 'file' && method === 'GET') {
      const pathParam = url.searchParams.get('path');
      if (pathParam?.startsWith('@external/')) {
        requireProjectRoot(projectId, '服务正在关闭，暂不允许读取外部依赖文件。');
        // Silently ignore sessionId: always validate against projectId's external read-only whitelist.
        const externalDoc = await lsp.readExternalFile(projectId, pathParam);
        return json(res, externalDoc);
      }
      return false;
    }

    if (
      parts.length === 5 &&
      parts[3] === 'files' &&
      (parts[4] === 'content' || parts[4] === 'binary-content') &&
      method === 'PUT'
    ) {
      const projectRoot = requireProjectRoot(projectId, '服务正在关闭，暂不允许保存文件。');
      const binary = parts[4] === 'binary-content';
      const input = saveProjectFileRequestSchema.parse(
        await body(req, binary ? 23 * 1024 * 1024 : MAX_CONTENT_BODY_BYTES),
      );
      if (binary !== (input.encoding === 'base64'))
        throw new AppError('INVALID_INPUT', 'Invalid file encoding.', 400);
      if (input.path.startsWith('@external/')) {
        throw new AppError('PATH_DENIED', '外部只读依赖文件禁止保存。', 403);
      }
      const saved = await saveProjectFile({
        projectRoot,
        relativePath: input.path,
        content: input.content,
        encoding: input.encoding,
        expectedVersion: input.encoding ? input.expectedVersion : undefined,
        expectedMtimeMs: input.expectedMtimeMs,
      });
      // Non-blocking: disk save must never stall on cold LSP startup (e.g. rust-analyzer / jdtls).
      if (!binary)
        void lsp.notifySaved(projectId, saved.path, input.content).catch(() => undefined);
      return json(res, saved);
    }

    if (parts[3] !== 'lsp' || parts.length !== 5) return false;
    const action = parts[4];

    if (action === 'status' && method === 'GET') {
      return json(res, lsp.getStatus(projectId));
    }

    if (action === 'diagnostics' && method === 'GET') {
      const pathParam = url.searchParams.get('path') ?? undefined;
      const severityRaw = url.searchParams.get('severity') ?? 'all';
      const severity = diagnosticsSeverityQuerySchema.parse(severityRaw);
      const limitRaw = url.searchParams.get('limit');
      const waitMsRaw = url.searchParams.get('waitMs');
      const limit =
        limitRaw !== null && limitRaw !== ''
          ? z.coerce.number().int().min(1).max(2000).parse(limitRaw)
          : undefined;
      const waitMs =
        waitMsRaw !== null && waitMsRaw !== ''
          ? z.coerce.number().int().min(0).max(15_000).parse(waitMsRaw)
          : undefined;
      return withClientDisconnect(res, async (signal) => {
        const result = await lsp.getDiagnostics(projectId, {
          ...(pathParam ? { path: pathParam } : {}),
          severity,
          ...(limit !== undefined ? { limit } : {}),
          ...(waitMs !== undefined ? { waitMs } : {}),
          signal,
        });
        return json(res, result);
      });
    }

    if (action === 'oxlint-scan' && method === 'POST') {
      requireProjectRoot(projectId, '服务正在关闭，暂不允许执行全仓扫描。');
      return withClientDisconnect(res, async (signal) => {
        const result = await lsp.scanOxlintWorkspace(projectId, { signal });
        return json(res, result);
      });
    }

    if (action === 'oxlint-scan' && method === 'DELETE') {
      requireProjectRoot(projectId);
      return json(res, lsp.clearOxlintWorkspace(projectId));
    }

    if (action === 'logs' && method === 'GET') {
      requireProjectRoot(projectId);
      return json(res, {
        logs: lsp.getLogs?.(projectId, url.searchParams.get('serverId')?.trim() || undefined) ?? [],
      });
    }

    if (action && (await handleLspNavigationRoutes({ req, res, action, method, projectId, lsp }))) {
      return true;
    }

    if (action === 'completion' && method === 'POST') {
      const input = lspCompletionRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const result = await lsp.getCompletion(projectId, input.path, input.line, input.column, {
          triggerKind: input.triggerKind,
          triggerCharacter: input.triggerCharacter,
          serverId: input.serverId,
          excludeServerIds: input.excludeServerIds,
          signal,
        });
        return json(res, result);
      });
    }

    if (action === 'completion-resolve' && method === 'POST') {
      const input = lspCompletionResolveRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const item = await lsp.resolveCompletionItem(projectId, input.path, input.item, signal);
        return json(res, { item });
      });
    }

    if (action === 'signature-help' && method === 'POST') {
      const input = lspSignatureHelpRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const signatureHelp = await lsp.getSignatureHelp(
          projectId,
          input.path,
          input.line,
          input.column,
          {
            triggerCharacter: input.triggerCharacter,
            isRetrigger: input.isRetrigger,
            signal,
          },
        );
        return json(res, { signatureHelp });
      });
    }

    if (action === 'path-entries' && method === 'POST') {
      const projectRoot = resolveProjectRoot(projectId);
      if (!projectRoot) {
        throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
      }
      const input = lspPathEntriesRequestSchema.parse(await body(req));
      const entries = await listRelativePathEntries(projectRoot, input.fromPath, input.dirPrefix);
      return json(res, { entries });
    }

    if (action === 'sync' && method === 'POST') {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      }
      const input = lspSyncDocumentRequestSchema.parse(await body(req, MAX_CONTENT_BODY_BYTES));
      await lsp.syncDocument(projectId, input.path, input.content, input.version);
      return json(res, { ok: true });
    }

    if (action === 'code-actions' && method === 'POST') {
      const input = lspCodeActionRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const actions = await lsp.getCodeActions(projectId, input.path, input.range, {
          only: input.only,
          signal,
        });
        return json(res, { actions });
      });
    }

    if (action === 'execute-command' && method === 'POST') {
      const input = lspExecuteCommandRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const result = await lsp.executeCommand(
          projectId,
          input.path,
          input.command,
          input.arguments,
          {
            serverId: input.serverId,
            signal,
          },
        );
        return json(res, result);
      });
    }

    if (
      action &&
      (await handleLspEditRoutes({
        req,
        res,
        action,
        method,
        projectId,
        lsp,
        editorExtensions,
        requireProjectRoot,
      }))
    ) {
      return true;
    }

    if (action === 'close' && method === 'POST') {
      const input = lspCloseDocumentRequestSchema.parse(await body(req));
      await lsp.closeDocument(projectId, input.path);
      return json(res, { ok: true });
    }

    return false;
  };
}
