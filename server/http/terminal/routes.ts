/**
 * @file 提供人工终端生命周期和连接票据的 HTTP 接口。
 * @implementation 使用应用的公共请求边界，解析会话及 runtime 身份，向终端服务申请同源一次性票据。
 * @updated 2026-12-17T14:00:00+08:00
 */
import { z } from 'zod';
import { terminalCreateRequestSchema, terminalRuntimeRequestSchema } from '#shared/terminal.js';
import { AppError } from '#shared/errors.js';
import type { TerminalManager } from '#server/modules/terminal/index.js';
import { loadSshConfigHosts } from '#server/modules/terminal/ssh-config.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export interface TerminalRouteOptions {
  isPluginEnabled?: (pluginId: string, projectId?: string | null) => boolean;
  sessionProjectId?: (sessionId: string) => string | null | undefined;
}

export function createTerminalRoutes(
  manager: Pick<TerminalManager, 'capabilities' | 'list' | 'create' | 'close' | 'ticket'> &
    Partial<Pick<TerminalManager, 'projectIdFor'>>,
  isHiddenSideChat: (id: string) => boolean = () => false,
  options: TerminalRouteOptions = {},
): RouteHandler {
  return async ({ req, res, parts, method }) => {
    if (
      parts.length === 3 &&
      parts[0] === 'api' &&
      parts[1] === 'terminals' &&
      parts[2] === 'capabilities' &&
      method === 'GET'
    )
      return json(res, manager.capabilities());
    if (
      parts.length === 3 &&
      parts[0] === 'api' &&
      parts[1] === 'terminals' &&
      parts[2] === 'ssh-hosts' &&
      method === 'GET'
    )
      return json(res, await loadSshConfigHosts());
    if (parts[0] !== 'api' || parts[1] !== 'sessions' || parts[3] !== 'terminals') return false;
    const sessionId = z.uuid().parse(parts[2]);
    if (isHiddenSideChat(sessionId))
      throw new AppError('CONTEXT_DENIED', '未转正的侧聊不能使用人工终端。', 403);
    if (parts.length === 4 && method === 'GET') return json(res, manager.list(sessionId));
    if (parts.length === 4 && method === 'POST') {
      const payload = terminalCreateRequestSchema.parse(await body(req));
      const projectId = options.sessionProjectId?.(sessionId) ?? payload.projectId;
      if (options.isPluginEnabled && !options.isPluginEnabled('atelier.terminal', projectId)) {
        throw new AppError('PLUGIN_DISABLED', '内置终端插件已停用。', 403);
      }
      return json(res, await manager.create(sessionId, payload));
    }
    if (parts.length === 5 && method === 'DELETE') {
      const terminalId = z.uuid().parse(parts[4]);
      const { runtimeId } = terminalRuntimeRequestSchema.parse(await body(req));
      return json(res, await manager.close(sessionId, runtimeId, terminalId));
    }
    if (parts.length === 6 && parts[5] === 'attach-ticket' && method === 'POST') {
      const terminalId = z.uuid().parse(parts[4]);
      const { runtimeId } = terminalRuntimeRequestSchema.parse(await body(req));
      const projectId =
        manager.projectIdFor?.(sessionId, terminalId) ?? options.sessionProjectId?.(sessionId);
      if (options.isPluginEnabled && !options.isPluginEnabled('atelier.terminal', projectId)) {
        throw new AppError('PLUGIN_DISABLED', '内置终端插件已停用。', 403);
      }
      const origin = req.headers.origin;
      if (!origin) throw new AppError('ORIGIN_DENIED', '终端连接需要有效的同源请求。', 403);
      return json(res, manager.ticket(sessionId, runtimeId, terminalId, origin));
    }
    return false;
  };
}
