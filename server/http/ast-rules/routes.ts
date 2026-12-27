/**
 * @file 提供项目生效 AST 规则目录的只读 HTTP REST 路由。
 * @implementation 暴露 GET /api/projects/:id/ast-rules，统一校验停机状态与项目归属，委托 server/modules/ast-rules 的 loadAstRuleCatalog 返回经 Zod 校验的规则摘要列表，并将畸形配置/YAML 错误归一为 4xx AppError。
 * @updated 2026-12-27T10:03:00-08:00
 */
import { AppError } from '#shared/errors.js';
import { loadAstRuleCatalog } from '#server/modules/ast-rules/index.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export interface AstRulesRoutesDependencies {
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly isShuttingDown: () => boolean;
}

export function createAstRulesRoutes(deps: AstRulesRoutesDependencies): RouteHandler {
  const { resolveProjectRoot, isShuttingDown } = deps;

  return async ({ res, parts, method }) => {
    if (
      parts.length !== 4 ||
      parts[0] !== 'api' ||
      parts[1] !== 'projects' ||
      parts[3] !== 'ast-rules' ||
      method !== 'GET'
    ) {
      return false;
    }

    const projectId = parts[2];
    if (!projectId) return false;

    if (isShuttingDown()) {
      throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不允许读取 AST 规则目录。', 503);
    }

    const projectRoot = resolveProjectRoot(projectId);
    if (!projectRoot) {
      throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
    }

    try {
      const payload = await loadAstRuleCatalog(projectId, projectRoot);
      return json(res, payload);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'AST_RULES_CONFIG_INVALID',
        '项目的 ast-grep 规则配置无效或无法解析。',
        422,
      );
    }
  };
}
