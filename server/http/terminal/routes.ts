/**
 * @file 提供人工终端生命周期、连接票据及快捷命令/脚本库的 HTTP 接口。
 * @implementation 使用应用的公共请求边界，解析会话、项目根路径及 runtime 身份，向终端服务申请同源一次性票据并托管双层快捷命令与脚本 CRUD/预演。
 * @updated 2026-12-25T19:40:00+08:00
 */
import { z } from 'zod';
import { terminalCreateRequestSchema, terminalRuntimeRequestSchema } from '#shared/terminal.js';
import {
  quickCommandMigrateRequestSchema,
  quickCommandPrepareRunRequestSchema,
  quickCommandUpsertRequestSchema,
} from '#shared/terminal/quick-commands.js';
import { AppError } from '#shared/errors.js';
import {
  defaultQuickCommandsStore,
  loadSshConfigHosts,
  type QuickCommandsStore,
  type TerminalManager,
} from '#server/modules/terminal/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export interface TerminalRouteOptions {
  isPluginEnabled?: (pluginId: string, projectId?: string | null) => boolean;
  sessionProjectId?: (sessionId: string) => string | null | undefined;
  projectRootFor?: (projectId: string) => string | null;
  quickCommands?: QuickCommandsStore;
}

export function createTerminalRoutes(
  manager: Pick<TerminalManager, 'capabilities' | 'list' | 'create' | 'close' | 'ticket'> &
    Partial<Pick<TerminalManager, 'projectIdFor'>>,
  isHiddenSideChat: (id: string) => boolean = () => false,
  options: TerminalRouteOptions = {},
): RouteHandler {
  const quickCommands = options.quickCommands ?? defaultQuickCommandsStore;
  const resolveVerifiedProjectRoot = (projectId?: string | null): string | null => {
    if (!projectId) return null;
    const parsedId = z.uuid().parse(projectId);
    const root = options.projectRootFor?.(parsedId) ?? null;
    if (!root) {
      throw new AppError('PROJECT_NOT_FOUND', '找不到对应的项目路径。', 404);
    }
    return root;
  };

  return async ({ req, res, url, parts, method }) => {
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

    if (parts[0] === 'api' && parts[1] === 'terminals' && parts[2] === 'quick-commands') {
      const assertTerminalPluginEnabled = (projectId?: string | null) => {
        if (options.isPluginEnabled && !options.isPluginEnabled('atelier.terminal', projectId)) {
          throw new AppError('PLUGIN_DISABLED', '内置终端插件已停用。', 403);
        }
      };
      if (parts.length === 3 && method === 'GET') {
        const projectId = url.searchParams.get('projectId');
        assertTerminalPluginEnabled(projectId);
        const projectRoot = resolveVerifiedProjectRoot(projectId);
        return json(res, await quickCommands.list(projectRoot));
      }
      if (parts.length === 3 && method === 'POST') {
        const payload = quickCommandUpsertRequestSchema.parse(await body(req));
        assertTerminalPluginEnabled(payload.projectId);
        const projectRoot =
          payload.scope === 'project' ? resolveVerifiedProjectRoot(payload.projectId) : null;
        return json(
          res,
          await quickCommands.upsert({
            ...payload,
            projectRoot,
          }),
        );
      }
      if (parts.length === 4 && parts[3] === 'migrate' && method === 'POST') {
        assertTerminalPluginEnabled(null);
        const payload = quickCommandMigrateRequestSchema.parse(await body(req));
        return json(res, await quickCommands.migrateLegacy(payload.commands));
      }
      if (parts.length === 4 && parts[3] === 'restore-builtins' && method === 'POST') {
        const projectId = url.searchParams.get('projectId');
        assertTerminalPluginEnabled(projectId);
        const projectRoot = resolveVerifiedProjectRoot(projectId);
        return json(res, await quickCommands.restoreBuiltins(projectRoot));
      }
      if (parts.length === 4 && parts[3] === 'prepare-run' && method === 'POST') {
        const payload = quickCommandPrepareRunRequestSchema.parse(await body(req));
        assertTerminalPluginEnabled(payload.projectId);
        const projectRoot = resolveVerifiedProjectRoot(payload.projectId);
        return json(
          res,
          await quickCommands.prepareRun({
            id: payload.id,
            projectRoot,
            params: payload.params,
            shellKind: payload.shellKind,
          }),
        );
      }
      if (parts.length === 4 && method === 'DELETE') {
        const rawId = parts[3] ?? '';
        const id = decodeURIComponent(rawId);
        const scope = z.enum(['project', 'global', 'builtin']).parse(url.searchParams.get('scope'));
        const projectId = url.searchParams.get('projectId');
        assertTerminalPluginEnabled(projectId);
        const projectRoot = scope === 'project' ? resolveVerifiedProjectRoot(projectId) : null;
        return json(
          res,
          await quickCommands.remove({
            scope,
            id,
            projectRoot,
          }),
        );
      }
      return false;
    }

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
