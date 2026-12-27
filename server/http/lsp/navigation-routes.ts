/**
 * @file 提供宿主 LSP 语义导航、引用高亮、悬停、文档符号与颜色的子路由处理器。
 * @implementation 按 action 分发只读 LSP 查询端点，并统一通过 withClientDisconnect 在客户端断连时取消在途请求。
 * @updated 2026-12-27T04:12:00-06:00
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  lspDocumentColorsRequestSchema,
  lspDocumentSymbolsRequestSchema,
  lspPositionRequestSchema,
  lspReferencesRequestSchema,
} from '#shared/lsp/index.js';
import type { LspManager } from '#server/modules/lsp/index.js';
import { body } from '../body.js';
import { withClientDisconnect } from '../disconnect.js';
import { json } from '../response.js';

export interface LspNavigationRouteContext {
  req: IncomingMessage;
  res: ServerResponse;
  action: string;
  method: string;
  projectId: string;
  lsp: LspManager;
}

export async function handleLspNavigationRoutes({
  req,
  res,
  action,
  method,
  projectId,
  lsp,
}: LspNavigationRouteContext): Promise<boolean> {
  if (method !== 'POST') return false;

  if (action === 'definition') {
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

  if (action === 'type-definition') {
    const input = lspPositionRequestSchema.parse(await body(req));
    return withClientDisconnect(res, async (signal) => {
      const locations =
        (await lsp.getTypeDefinition?.(projectId, input.path, input.line, input.column, signal)) ??
        [];
      return json(res, { locations });
    });
  }

  if (action === 'implementation') {
    const input = lspPositionRequestSchema.parse(await body(req));
    return withClientDisconnect(res, async (signal) => {
      const locations =
        (await lsp.getImplementation?.(projectId, input.path, input.line, input.column, signal)) ??
        [];
      return json(res, { locations });
    });
  }

  if (action === 'document-highlight') {
    const input = lspPositionRequestSchema.parse(await body(req));
    return withClientDisconnect(res, async (signal) => {
      const highlights =
        (await lsp.getDocumentHighlights?.(
          projectId,
          input.path,
          input.line,
          input.column,
          signal,
        )) ?? [];
      return json(res, { highlights });
    });
  }

  if (action === 'references') {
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

  if (action === 'hover') {
    const input = lspPositionRequestSchema.parse(await body(req));
    return withClientDisconnect(res, async (signal) => {
      const hover = await lsp.getHover(projectId, input.path, input.line, input.column, signal);
      return json(res, { hover });
    });
  }

  if (action === 'symbols') {
    const input = lspDocumentSymbolsRequestSchema.parse(await body(req));
    return withClientDisconnect(res, async (signal) => {
      const symbols = await lsp.getDocumentSymbols(projectId, input.path, signal);
      return json(res, { symbols });
    });
  }

  if (action === 'colors') {
    const input = lspDocumentColorsRequestSchema.parse(await body(req));
    return withClientDisconnect(res, async (signal) => {
      const colors = await lsp.getDocumentColors(projectId, input.path, signal);
      return json(res, { colors });
    });
  }

  return false;
}
