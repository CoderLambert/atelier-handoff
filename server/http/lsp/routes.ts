/**
 * @file 提供宿主 LSP 诊断/语义导航与受控工作区文件保存的 HTTP REST 路由。
 * @implementation 统一校验项目归属与请求 Schema，支持断连 AbortSignal 取消在途 LSP 请求，并在受控保存成功后自动向 LSP 广播 didSave 通知。
 * @updated 2026-12-21T01:40:00-08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  lspCloseDocumentRequestSchema,
  lspDocumentSymbolsRequestSchema,
  lspPositionRequestSchema,
  lspReferencesRequestSchema,
  lspSeveritySchema,
  lspSyncDocumentRequestSchema,
  saveProjectFileRequestSchema,
} from '#shared/lsp/index.js';
import {
  MAX_EDITABLE_FILE_BYTES,
  saveProjectFile,
  type LspManager,
} from '#server/modules/lsp/index.js';
import { body } from '../body.js';
import { withClientDisconnect } from '../disconnect.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

const MAX_CONTENT_BODY_BYTES = MAX_EDITABLE_FILE_BYTES + 256 * 1024;

const diagnosticsSeverityQuerySchema = z.union([z.literal('all'), lspSeveritySchema]);

export interface LspRoutesDependencies {
  readonly lsp: LspManager;
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly isShuttingDown: () => boolean;
}

export function createLspRoutes(deps: LspRoutesDependencies): RouteHandler {
  const { lsp, resolveProjectRoot, isShuttingDown } = deps;

  return async ({ req, res, url, parts, method }) => {
    if (parts[0] !== 'api' || parts[1] !== 'projects') return false;
    const projectId = parts[2];
    if (!projectId) return false;

    // Controlled workspace file save: PUT /api/projects/:projectId/files/content
    if (parts.length === 5 && parts[3] === 'files' && parts[4] === 'content' && method === 'PUT') {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不允许保存文件。', 503);
      }
      const projectRoot = resolveProjectRoot(projectId);
      if (!projectRoot) {
        throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
      }
      const input = saveProjectFileRequestSchema.parse(await body(req, MAX_CONTENT_BODY_BYTES));
      const saved = await saveProjectFile({
        projectRoot,
        relativePath: input.path,
        content: input.content,
        expectedMtimeMs: input.expectedMtimeMs,
      });
      // Notify LSP of the saved content without failing the completed disk write.
      await lsp.notifySaved(projectId, saved.path, input.content).catch(() => undefined);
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
          ? z.coerce.number().int().min(1).max(200).parse(limitRaw)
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

    if (action === 'definition' && method === 'POST') {
      const input = lspPositionRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const locations = await lsp.getDefinition(
          projectId,
          input.path,
          input.line,
          input.column,
          signal,
        );
        return json(res, { locations });
      });
    }

    if (action === 'references' && method === 'POST') {
      const input = lspReferencesRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const locations = await lsp.getReferences(
          projectId,
          input.path,
          input.line,
          input.column,
          input.includeDeclaration ?? true,
          signal,
        );
        return json(res, { locations });
      });
    }

    if (action === 'hover' && method === 'POST') {
      const input = lspPositionRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const hover = await lsp.getHover(projectId, input.path, input.line, input.column, signal);
        return json(res, { hover });
      });
    }

    if (action === 'symbols' && method === 'POST') {
      const input = lspDocumentSymbolsRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const symbols = await lsp.getDocumentSymbols(projectId, input.path, signal);
        return json(res, { symbols });
      });
    }

    if (action === 'sync' && method === 'POST') {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      }
      const input = lspSyncDocumentRequestSchema.parse(await body(req, MAX_CONTENT_BODY_BYTES));
      await lsp.syncDocument(projectId, input.path, input.content, input.version);
      return json(res, { ok: true });
    }

    if (action === 'close' && method === 'POST') {
      const input = lspCloseDocumentRequestSchema.parse(await body(req));
      await lsp.closeDocument(projectId, input.path);
      return json(res, { ok: true });
    }

    return false;
  };
}
