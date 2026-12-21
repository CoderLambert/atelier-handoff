/**
 * @file 提供宿主编辑器扩展管理的 HTTP REST 路由（列表/推荐、启停开关、配置更新、重启与安装占位）。
 * @implementation 统一经 shared/editor-extensions Zod Schema 校验输入，委托 EditorExtensionService 执行原子落盘与 LSP 启停联动。
 * @updated 2026-12-21T03:24:00-08:00
 */
import { AppError } from '#shared/errors.js';
import {
  editorExtensionActionRequestSchema,
  setEditorExtensionEnabledRequestSchema,
  updateEditorExtensionSettingsRequestSchema,
} from '#shared/editor-extensions/index.js';
import type { EditorExtensionService } from '#server/modules/editor-extensions/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export interface EditorExtensionsRoutesDependencies {
  readonly service: EditorExtensionService;
  readonly isShuttingDown: () => boolean;
}

export function createEditorExtensionsRoutes(
  deps: EditorExtensionsRoutesDependencies,
): RouteHandler {
  const { service, isShuttingDown } = deps;

  return async ({ req, res, url, parts, method }) => {
    if (parts[0] !== 'api' || parts[1] !== 'editor-extensions') return false;

    if (parts.length === 2 && method === 'GET') {
      const projectId = url.searchParams.get('projectId');
      const snapshot = await service.list(projectId);
      return json(res, snapshot);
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
