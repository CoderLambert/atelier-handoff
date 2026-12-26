/**
 * @file 注册通用实时任务日志流（LogStream）的 HTTP 路由。
 * @implementation 提供按作用域查询日志流列表、按 streamId 获取步骤进度元数据、按字符游标增量分页读取或下载原始日志文本，以及显式取消正在运行的后台任务流。
 * @updated 2026-12-26T12:15:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { LOG_STREAM_ID_RE } from '#shared/log-streams/index.js';
import {
  DEFAULT_LOG_PAGE_LIMIT,
  MAX_LOG_PAGE_LIMIT,
  type LogStreamService,
} from '#server/modules/log-streams/index.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

function parseNonNegativeInt(raw: string | null, fallback: number, max?: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return max !== undefined ? Math.min(max, parsed) : parsed;
}

export function createLogStreamRoutes(logStreams: LogStreamService): RouteHandler {
  return ({ res, method, parts, url }) => {
    if (parts[0] !== 'api' || parts[1] !== 'log-streams') {
      return false;
    }

    // GET /api/log-streams?projectId=...&scopeKind=...&scopeId=...&scopePrefix=...
    if (method === 'GET' && parts.length === 2) {
      const projectId = url.searchParams.get('projectId')?.trim() || undefined;
      const scopeKind = url.searchParams.get('scopeKind')?.trim() || undefined;
      const scopeId = url.searchParams.get('scopeId')?.trim() || undefined;
      const scopePrefix = url.searchParams.get('scopePrefix')?.trim() || undefined;
      const limit = parseNonNegativeInt(url.searchParams.get('limit'), 30, 100);
      return json(res, {
        streams: logStreams.list({ projectId, scopeKind, scopeId, scopePrefix, limit }),
      });
    }

    const streamId = parts[2];
    if (!streamId || !LOG_STREAM_ID_RE.test(streamId)) {
      throw new AppError('LOG_STREAM_NOT_FOUND', '未找到对应的任务日志流。', 404);
    }

    // GET /api/log-streams/:streamId
    if (method === 'GET' && parts.length === 3) {
      const meta = logStreams.getMeta(streamId);
      if (!meta) {
        throw new AppError('LOG_STREAM_NOT_FOUND', `未找到任务日志流：${streamId}`, 404);
      }
      return json(res, meta);
    }

    // GET /api/log-streams/:streamId/output?offset=0&limit=32000&download=1
    if (method === 'GET' && parts.length === 4 && parts[3] === 'output') {
      if (url.searchParams.get('download') === '1') {
        const text = logStreams.readFullText(streamId);
        if (text === null) {
          throw new AppError('LOG_STREAM_NOT_FOUND', `未找到任务日志流：${streamId}`, 404);
        }
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${streamId}.log"`,
          'Cache-Control': 'no-store',
        });
        res.end(text);
        return true;
      }

      const offset = parseNonNegativeInt(url.searchParams.get('offset'), 0);
      const limit = Math.max(
        1,
        parseNonNegativeInt(
          url.searchParams.get('limit'),
          DEFAULT_LOG_PAGE_LIMIT,
          MAX_LOG_PAGE_LIMIT,
        ),
      );
      const page = logStreams.readOutput(streamId, offset, limit);
      if (!page) {
        throw new AppError('LOG_STREAM_NOT_FOUND', `未找到任务日志流：${streamId}`, 404);
      }
      return json(res, page);
    }

    // POST /api/log-streams/:streamId/cancel
    if (method === 'POST' && parts.length === 4 && parts[3] === 'cancel') {
      const result = logStreams.cancel(streamId);
      if (!result) {
        throw new AppError('LOG_STREAM_NOT_FOUND', `未找到任务日志流：${streamId}`, 404);
      }
      return json(res, {
        streamId,
        cancelled: result.cancelled,
        meta: result.meta,
      });
    }

    return false;
  };
}
