/**
 * @file 提供无状态行内 AI 修复的 HTTP SSE 路由（POST /api/projects/:id/ast-fix）。
 * @implementation 在开启 SSE 响应前完成停机、项目归属、256 KB 字节上限、1 轮微调上限与路径安全边界校验，随后流式推送 AstFixSseEvent 并支持客户端断连中止。
 * @updated 2026-12-27T10:52:00-08:00
 */
import {
  AST_FIX_ERROR_CODES,
  AST_FIX_MAX_CONTENT_BYTES,
  astFixRequestSchema,
  type AstFixSseEvent,
} from '#shared/code-actions/ast-fix.js';
import { AppError } from '#shared/errors.js';
import {
  runAstFixSession,
  validateAstFixFilePath,
  type RunAstFixSessionParams,
} from '#server/modules/code-actions/index.js';
import { body } from '../body.js';
import { withClientDisconnect } from '../disconnect.js';
import type { RouteHandler } from '../types.js';

const MAX_AST_FIX_BODY_BYTES = AST_FIX_MAX_CONTENT_BYTES + 128 * 1024;

export interface AstFixRoutesDependencies {
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly isShuttingDown: () => boolean;
  readonly runSession?: (params: RunAstFixSessionParams) => Promise<void>;
  readonly resolveModelConfig?: () => RunAstFixSessionParams['modelConfig'];
  readonly checkVirtualTsErrors?: RunAstFixSessionParams['checkVirtualTsErrors'];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createAstFixRoutes(deps: AstFixRoutesDependencies): RouteHandler {
  const { resolveProjectRoot, isShuttingDown, resolveModelConfig, checkVirtualTsErrors } = deps;
  const executeSession = deps.runSession ?? runAstFixSession;

  return async ({ req, res, parts, method }) => {
    if (
      parts.length !== 4 ||
      parts[0] !== 'api' ||
      parts[1] !== 'projects' ||
      parts[3] !== 'ast-fix' ||
      method !== 'POST'
    ) {
      return false;
    }

    const projectId = parts[2];
    if (!projectId) return false;

    if (isShuttingDown()) {
      throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不允许执行行内修复。', 503);
    }

    const projectRoot = resolveProjectRoot(projectId);
    if (!projectRoot) {
      throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
    }

    const rawBody = await body(req, MAX_AST_FIX_BODY_BYTES);
    if (isPlainRecord(rawBody)) {
      if (
        typeof rawBody.content === 'string' &&
        Buffer.byteLength(rawBody.content, 'utf8') > AST_FIX_MAX_CONTENT_BYTES
      ) {
        throw new AppError(
          AST_FIX_ERROR_CODES.FILE_TOO_LARGE,
          '文件内容超过 256 KB 上限，请改用主会话处理。',
          413,
        );
      }
      const rawRound = rawBody.refineRound;
      const hasInstruction =
        typeof rawBody.refineInstruction === 'string' &&
        rawBody.refineInstruction.trim().length > 0;
      if ((typeof rawRound === 'number' && rawRound > 1) || (hasInstruction && rawRound !== 1)) {
        throw new AppError(
          AST_FIX_ERROR_CODES.REFINE_LIMIT_REACHED,
          '原位微调最多支持 1 轮，如需继续调整请转主会话处理。',
          400,
        );
      }
    }

    const request = astFixRequestSchema.parse(rawBody);
    await validateAstFixFilePath(projectRoot, request.filePath);

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const emitSse = (event: AstFixSseEvent): void => {
      if (res.destroyed || res.writableEnded) return;
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    try {
      await withClientDisconnect(res, async (signal) => {
        const modelConfig = resolveModelConfig ? resolveModelConfig() : undefined;
        await executeSession({
          projectId,
          projectRoot,
          request,
          emit: emitSse,
          signal,
          ...(modelConfig ? { modelConfig } : {}),
          ...(checkVirtualTsErrors ? { checkVirtualTsErrors } : {}),
        });
        return true;
      });
    } catch (error) {
      if (error instanceof AppError) {
        emitSse({ type: 'error', code: error.code, message: error.message });
      } else {
        emitSse({
          type: 'error',
          code: 'AST_FIX_INTERNAL_ERROR',
          message: error instanceof Error ? error.message : '行内修复执行失败。',
        });
      }
      emitSse({ type: 'done' });
    } finally {
      if (!res.destroyed && !res.writableEnded) {
        res.end();
      }
    }

    return true;
  };
}
