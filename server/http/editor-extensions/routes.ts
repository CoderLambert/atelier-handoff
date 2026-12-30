/**
 * @file 提供宿主编辑器扩展管理的 HTTP REST 路由（列表/推荐、启停开关、配置更新、重启与安装占位）。
 * @implementation 统一经 shared/editor-extensions Zod Schema 校验输入，委托 EditorExtensionService 执行原子落盘与 LSP 启停联动。
 * @updated 2026-12-22T20:52:00-08:00
 */
import { AppError } from '#shared/errors.js';
import {
  CUSTOM_LSP_PRESETS,
  customLspServerSchema,
  customLspTestRequestSchema,
  editorExtensionActionRequestSchema,
  setEditorExtensionEnabledRequestSchema,
  setFileAssociationRequestSchema,
  updateEditorExtensionSettingsRequestSchema,
} from '#shared/editor-extensions/index.js';
import {
  testCustomLspServer,
  type EditorExtensionService,
  type SnippetService,
} from '#server/modules/editor-extensions/index.js';
import { createSnippetRoutes } from './snippet-routes.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export interface EditorExtensionsRoutesDependencies {
  readonly service: EditorExtensionService;
  readonly snippets?: SnippetService;
  readonly resolveProjectRoot?: (projectId: string) => string | null;
  readonly isShuttingDown: () => boolean;
}

export function createEditorExtensionsRoutes(
  deps: EditorExtensionsRoutesDependencies,
): RouteHandler {
  const { service, isShuttingDown } = deps;
  const snippetHandler = deps.snippets
    ? createSnippetRoutes({ service: deps.snippets, isShuttingDown })
    : null;

  return async (ctx) => {
    const { req, res, url, parts, method } = ctx;
    if (parts[0] !== 'api' || parts[1] !== 'editor-extensions') return false;
    if (parts[2] === 'snippets' && snippetHandler) {
      return snippetHandler(ctx);
    }

    if (parts.length === 2 && method === 'GET') {
      const projectId = url.searchParams.get('projectId');
      const snapshot = await service.list(projectId);
      return json(res, snapshot);
    }

    if (parts.length === 3 && parts[2] === 'custom-lsp' && method === 'GET') {
      return json(res, {
        servers: service.listCustomLspServers(),
        presets: CUSTOM_LSP_PRESETS,
      });
    }

    if (parts.length === 3 && parts[2] === 'custom-lsp' && method === 'POST') {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不允许变更自定义 LSP。', 503);
      }
      const input = customLspServerSchema.parse(await body(req));
      const server = await service.upsertCustomLspServer(input);
      return json(res, { server });
    }

    if (
      parts.length === 4 &&
      parts[2] === 'custom-lsp' &&
      parts[3] === 'test' &&
      method === 'POST'
    ) {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不允许测试自定义 LSP。', 503);
      }
      const input = customLspTestRequestSchema.parse(await body(req));
      const projectRoot =
        input.projectId && deps.resolveProjectRoot
          ? (deps.resolveProjectRoot(input.projectId) ?? undefined)
          : undefined;
      const result = await testCustomLspServer(input.server, projectRoot);
      return json(res, result);
    }

    if (parts.length === 4 && parts[2] === 'custom-lsp' && method === 'DELETE') {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不允许变更自定义 LSP。', 503);
      }
      const rawId = parts[3];
      if (!rawId) return false;
      let id: string;
      try {
        id = decodeURIComponent(rawId);
      } catch {
        throw new AppError('INVALID_INPUT', '无效的自定义 LSP ID 编码。', 400);
      }
      if (!/^custom\.[a-z0-9][a-z0-9._-]{0,63}$/u.test(id)) {
        throw new AppError(
          'INVALID_INPUT',
          '自定义 LSP ID 必须以 custom. 开头且仅含合法字符。',
          400,
        );
      }
      const removed = await service.removeCustomLspServer(id);
      return json(res, { removed, id });
    }

    if (parts.length !== 3 || method !== 'POST') return false;
    if (isShuttingDown()) {
      throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不允许变更编辑器扩展。', 503);
    }

    const action = parts[2];

    if (action === 'toggle') {
      const input = setEditorExtensionEnabledRequestSchema.parse(await body(req));
      const item = await service.setEnabled(input);
      return json(res, item);
    }

    if (action === 'settings') {
      const input = updateEditorExtensionSettingsRequestSchema.parse(await body(req));
      const item = await service.updateSettings(input);
      return json(res, item);
    }

    if (action === 'file-associations') {
      const input = setFileAssociationRequestSchema.parse(await body(req));
      const fileAssociations = await service.setFileAssociation(input);
      return json(res, { fileAssociations });
    }

    if (action === 'restart') {
      const input = editorExtensionActionRequestSchema.parse(await body(req));
      const item = await service.restart(input);
      return json(res, item);
    }

    if (action === 'install') {
      const input = editorExtensionActionRequestSchema.parse(await body(req));
      const item = await service.install(input);
      return json(res, item);
    }

    if (action === 'uninstall') {
      const input = editorExtensionActionRequestSchema.parse(await body(req));
      const item = await service.uninstall(input);
      return json(res, item);
    }

    return false;
  };
}
