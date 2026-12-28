/**
 * @file 提供项目 AST 规则目录、本地个人偏好 CRUD、Before/After 造规则预览与工作区结构化搜索替换 HTTP REST 路由。
 * @implementation 保留 GET /api/projects/:id/ast-rules 完全向后兼容，扩展 search/replace POST 端点；统一校验停机状态、项目归属、ruleId、Zod 请求体，并通过局部 withAbortSignal 去重断连自动中止与监听器清理。
 * @updated 2026-12-28T03:14:00-08:00
 */
import {
  astReplaceRequestSchema,
  astRuleIdSchema,
  astRulePreferencesResponseSchema,
  astRulePreferenceUpsertSchema,
  astRulePreviewRequestSchema,
  astSearchRequestSchema,
  type AstRulePreference,
  type AstRulePreferenceUpsert,
} from '#shared/ast-rules/index.js';
import { AppError } from '#shared/errors.js';
import {
  loadAstRuleCatalog,
  previewAstRule,
  replaceAstWorkspace,
  searchAstWorkspace,
} from '#server/modules/ast-rules/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export interface AbortableResponse {
  readonly writableEnded: boolean;
  readonly destroyed: boolean;
  on(event: 'close', listener: () => void): unknown;
  off(event: 'close', listener: () => void): unknown;
}

export interface AstRulePreferencesStore {
  readonly listByProject: (projectId: string) => AstRulePreference[];
  readonly upsert: (
    projectId: string,
    ruleId: string,
    input: AstRulePreferenceUpsert,
  ) => AstRulePreference;
  readonly remove: (projectId: string, ruleId: string) => boolean;
}

export interface AstRulesRoutesDependencies {
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly isShuttingDown: () => boolean;
  readonly preferences?: AstRulePreferencesStore;
}

export async function withAbortSignal<T>(
  res: AbortableResponse,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  };
  if (res.destroyed && !res.writableEnded) {
    controller.abort();
  } else {
    res.on('close', onClose);
  }
  try {
    return await fn(controller.signal);
  } finally {
    res.off('close', onClose);
  }
}

function parseRuleIdOrThrow(rawRuleId: string): string {
  const parsed = astRuleIdSchema.safeParse(rawRuleId);
  if (!parsed.success) {
    throw new AppError(
      'INVALID_INPUT',
      `AST 规则 ID「${rawRuleId}」格式无效，仅允许小写字母、数字与连字符。`,
      400,
    );
  }
  return parsed.data;
}

function requirePreferencesStore(
  preferences: AstRulePreferencesStore | undefined,
): AstRulePreferencesStore {
  if (!preferences) {
    throw new AppError('SERVICE_UNAVAILABLE', 'AST 规则偏好仓储未装配。', 503);
  }
  return preferences;
}

export function createAstRulesRoutes(deps: AstRulesRoutesDependencies): RouteHandler {
  const { resolveProjectRoot, isShuttingDown, preferences } = deps;

  return async ({ req, res, parts, method }) => {
    if (parts[0] !== 'api' || parts[1] !== 'projects' || parts[3] !== 'ast-rules') {
      return false;
    }

    const projectId = parts[2];
    if (!projectId) return false;

    const assertActiveProject = (message: string): string => {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', message, 503);
      }
      const projectRoot = resolveProjectRoot(projectId);
      if (!projectRoot) {
        throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
      }
      return projectRoot;
    };

    // GET /api/projects/:id/ast-rules
    if (parts.length === 4 && method === 'GET') {
      const projectRoot = assertActiveProject('服务正在关闭，暂不允许读取 AST 规则目录。');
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
    }

    // GET /api/projects/:id/ast-rules/preferences
    if (parts.length === 5 && parts[4] === 'preferences' && method === 'GET') {
      assertActiveProject('服务正在关闭，暂不允许读取 AST 规则偏好。');
      const repo = requirePreferencesStore(preferences);
      const payload = astRulePreferencesResponseSchema.parse({
        projectId,
        preferences: repo.listByProject(projectId),
      });
      return json(res, payload);
    }

    // PUT /api/projects/:id/ast-rules/preferences/:ruleId
    if (parts.length === 6 && parts[4] === 'preferences' && method === 'PUT') {
      assertActiveProject('服务正在关闭，暂不允许更新 AST 规则偏好。');
      const repo = requirePreferencesStore(preferences);
      const ruleId = parseRuleIdOrThrow(parts[5] ?? '');
      const rawBody = await body(req);
      const input = astRulePreferenceUpsertSchema.parse(rawBody);
      const updated = repo.upsert(projectId, ruleId, input);
      return json(res, updated);
    }

    // DELETE /api/projects/:id/ast-rules/preferences/:ruleId
    if (parts.length === 6 && parts[4] === 'preferences' && method === 'DELETE') {
      assertActiveProject('服务正在关闭，暂不允许删除 AST 规则偏好。');
      const repo = requirePreferencesStore(preferences);
      const ruleId = parseRuleIdOrThrow(parts[5] ?? '');
      const deleted = repo.remove(projectId, ruleId);
      return json(res, { deleted });
    }

    // POST /api/projects/:id/ast-rules/preview-rule
    if (parts.length === 5 && parts[4] === 'preview-rule' && method === 'POST') {
      const projectRoot = assertActiveProject('服务正在关闭，暂不允许执行 AST 规则预览。');
      const rawBody = await body(req);
      const request = astRulePreviewRequestSchema.parse(rawBody);
      return withAbortSignal(res, async (signal) => {
        const payload = await previewAstRule({ projectRoot, request, signal });
        return json(res, payload);
      });
    }

    // POST /api/projects/:id/ast-rules/search
    if (parts.length === 5 && parts[4] === 'search' && method === 'POST') {
      const projectRoot = assertActiveProject('服务正在关闭，暂不允许执行 AST 结构化搜索。');
      const rawBody = await body(req);
      const request = astSearchRequestSchema.parse(rawBody);
      return withAbortSignal(res, async (signal) => {
        const payload = await searchAstWorkspace({ projectRoot, request, signal });
        return json(res, payload);
      });
    }

    // POST /api/projects/:id/ast-rules/replace
    if (parts.length === 5 && parts[4] === 'replace' && method === 'POST') {
      const projectRoot = assertActiveProject('服务正在关闭，暂不允许执行 AST 结构化替换。');
      const rawBody = await body(req);
      const request = astReplaceRequestSchema.parse(rawBody);
      return withAbortSignal(res, async (signal) => {
        const payload = await replaceAstWorkspace({ projectRoot, request, signal });
        return json(res, payload);
      });
    }

    return false;
  };
}
