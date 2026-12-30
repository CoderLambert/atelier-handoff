/**
 * @file 提供代码片段工作台与编辑器运行时的 HTTP REST 路由（四源列表、详情、按语言合并、原子保存、删除、校验与 VS Code 双向导入导出）。
 * @implementation 严守薄路由边界（零业务逻辑与直接 FS 访问），经 shared/editor-extensions Zod Schema 校验后委托 SnippetService 执行。
 * @updated 2026-12-30T15:25:00+08:00
 */
import { AppError } from '#shared/errors.js';
import {
  snippetDeleteRequestSchema,
  snippetImportVscodeRequestSchema,
  snippetLanguageIdSchema,
  snippetPackIdSchema,
  snippetSourceLayerSchema,
  snippetUpsertRequestSchema,
  snippetValidateRequestSchema,
  writableSnippetLayerSchema,
} from '#shared/editor-extensions/index.js';
import type { SnippetService } from '#server/modules/editor-extensions/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export interface SnippetRoutesDependencies {
  readonly service: SnippetService;
  readonly isShuttingDown: () => boolean;
}

function decodeSegment(raw: string, label: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new AppError('INVALID_INPUT', `无效的 ${label} 编码。`, 400);
  }
}

export function createSnippetRoutes(deps: SnippetRoutesDependencies): RouteHandler {
  const { service, isShuttingDown } = deps;

  return async ({ req, res, url, parts, method }) => {
    if (parts[0] !== 'api' || parts[1] !== 'editor-extensions' || parts[2] !== 'snippets') {
      return false;
    }

    const projectId = url.searchParams.get('projectId') || null;

    // GET /api/editor-extensions/snippets/packs
    if (parts.length === 4 && parts[3] === 'packs' && method === 'GET') {
      const includeFirstDetail = url.searchParams.get('includeFirstDetail') === '1';
      const rawInitialLayer = url.searchParams.get('initialLayer');
      const rawInitialPackId = url.searchParams.get('initialPackId');
      const initialLayer = rawInitialLayer
        ? snippetSourceLayerSchema.parse(rawInitialLayer)
        : undefined;
      const initialPackId = rawInitialPackId
        ? snippetPackIdSchema.parse(rawInitialPackId)
        : undefined;
      return json(
        res,
        await service.listPacks(projectId, {
          includeFirstDetail,
          ...(initialLayer ? { initialLayer } : {}),
          ...(initialPackId ? { initialPackId } : {}),
        }),
      );
    }

    // GET /api/editor-extensions/snippets/resolved?language=typescript&projectId=...
    if (parts.length === 4 && parts[3] === 'resolved' && method === 'GET') {
      const rawLang = url.searchParams.get('language') ?? '';
      const language = snippetLanguageIdSchema.parse(rawLang);
      return json(res, await service.resolveForLanguage(language, projectId));
    }

    // GET /api/editor-extensions/snippets/packs/:layer/:packId
    if (parts.length === 6 && parts[3] === 'packs' && method === 'GET') {
      const layer = snippetSourceLayerSchema.parse(decodeSegment(parts[4] ?? '', 'layer'));
      const packId = snippetPackIdSchema.parse(decodeSegment(parts[5] ?? '', 'packId'));
      return json(res, await service.getPack(layer, packId, projectId));
    }

    // GET /api/editor-extensions/snippets/export-vscode/:layer/:packId
    if (parts.length === 6 && parts[3] === 'export-vscode' && method === 'GET') {
      const layer = snippetSourceLayerSchema.parse(decodeSegment(parts[4] ?? '', 'layer'));
      const packId = snippetPackIdSchema.parse(decodeSegment(parts[5] ?? '', 'packId'));
      return json(res, await service.exportVscode(layer, packId, projectId));
    }

    // POST /api/editor-extensions/snippets/validate
    if (parts.length === 4 && parts[3] === 'validate' && method === 'POST') {
      const input = snippetValidateRequestSchema.parse(await body(req));
      return json(res, await service.validatePack(input.pack, input.projectId ?? projectId));
    }

    // PUT /api/editor-extensions/snippets/packs
    if (parts.length === 4 && parts[3] === 'packs' && method === 'PUT') {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不允许保存代码片段包。', 503);
      }
      const input = snippetUpsertRequestSchema.parse(await body(req));
      return json(res, await service.upsertPack(input));
    }

    // POST /api/editor-extensions/snippets/import-vscode
    if (parts.length === 4 && parts[3] === 'import-vscode' && method === 'POST') {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不允许导入代码片段包。', 503);
      }
      const input = snippetImportVscodeRequestSchema.parse(await body(req));
      return json(res, await service.importVscode(input));
    }

    // DELETE /api/editor-extensions/snippets/packs/:scope/:packId
    if (parts.length === 6 && parts[3] === 'packs' && method === 'DELETE') {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不允许删除代码片段包。', 503);
      }
      const scope = writableSnippetLayerSchema.parse(decodeSegment(parts[4] ?? '', 'scope'));
      const packId = snippetPackIdSchema.parse(decodeSegment(parts[5] ?? '', 'packId'));
      const expectedSha256 = url.searchParams.get('expectedSha256') ?? undefined;
      const input = snippetDeleteRequestSchema.parse({
        scope,
        packId,
        ...(projectId ? { projectId } : {}),
        ...(expectedSha256 !== undefined ? { expectedSha256 } : {}),
      });
      return json(res, await service.deletePack(input));
    }

    return false;
  };
}
