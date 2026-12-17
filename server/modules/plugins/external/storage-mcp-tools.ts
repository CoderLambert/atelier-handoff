/**
 * @file 将已安装并启用的外部插件声明式 storageTools 自动映射为当前会话的受控 MCP 工具。
 * @implementation 零额外进程开销：注册期按项目启用态与权限（storage + mcp-tools）裁剪，执行期复检启用态并按集合前缀读写 PluginStorage（自动触发 SSE 同步看板 UI）。
 * @updated 2026-12-17T17:10:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { InstalledExternalPlugin, PluginStorageOperation } from '#shared/plugins/index.js';
import type { PluginLifecycleService, PluginStorageService } from '../types.js';

export interface ExternalStorageToolRegistrationHost {
  readonly projectId?: string | null;
  readonly pluginLifecycle?: PluginLifecycleService;
  readonly pluginStorage?: PluginStorageService;
  verifyCurrent(): void;
}

export interface ExternalStorageToolRegistrar {
  custom<Shape extends z.ZodRawShape>(
    name: string,
    description: string,
    schema: Shape,
    handler: (args: z.infer<z.ZodObject<Shape>>) => Promise<unknown>,
  ): unknown;
  mcpTools: unknown[];
}

function scopeForProject(projectId?: string | null): string {
  return projectId ? `project:${projectId}` : 'global';
}

function formatCollectionKey(collection: string, id: string): string {
  const cleanId = id.trim();
  if (!cleanId) {
    throw new AppError('INVALID_INPUT', '条目 id 不能为空。', 400);
  }
  return cleanId.startsWith(`${collection}:`) ? cleanId : `${collection}:${cleanId}`;
}

function stripCollectionPrefix(collection: string, key: string): string {
  const prefix = `${collection}:`;
  return key.startsWith(prefix) ? key.slice(prefix.length) : key;
}

function executeStorageOperation(options: {
  storage: PluginStorageService;
  pluginId: string;
  scope: string;
  collection: string;
  operation: PluginStorageOperation;
  id?: string;
  value?: unknown;
}) {
  const { storage, pluginId, scope, collection, operation, id, value } = options;
  if (operation === 'list') {
    const rows = storage.list(pluginId, scope, `${collection}:`);
    return {
      collection,
      scope,
      items: rows.map((row) => ({
        id: stripCollectionPrefix(collection, row.key),
        value: row.value,
        updatedAt: row.updatedAt,
      })),
    };
  }
  if (!id) {
    throw new AppError('INVALID_INPUT', `操作「${operation}」需要提供条目 id。`, 400);
  }
  const fullKey = formatCollectionKey(collection, id);
  if (operation === 'get') {
    const row = storage.get(pluginId, scope, fullKey);
    return {
      collection,
      scope,
      item: row
        ? {
            id: stripCollectionPrefix(collection, row.key),
            value: row.value,
            updatedAt: row.updatedAt,
          }
        : null,
    };
  }
  if (operation === 'upsert') {
    const saved = storage.put(pluginId, scope, fullKey, value ?? {});
    return {
      collection,
      scope,
      item: {
        id: stripCollectionPrefix(collection, saved.key),
        value: saved.value,
        updatedAt: saved.updatedAt,
      },
    };
  }
  const removed = storage.remove(pluginId, scope, fullKey);
  return {
    collection,
    scope,
    id: stripCollectionPrefix(collection, fullKey),
    deleted: removed.deleted,
  };
}

function canExposeStorageTools(
  plugin: InstalledExternalPlugin,
  lifecycle: PluginLifecycleService,
  projectId?: string | null,
): boolean {
  if (!lifecycle.isEnabled(plugin.id, projectId)) return false;
  if (!plugin.grantedPermissions.includes('storage')) return false;
  if (!plugin.grantedPermissions.includes('mcp-tools')) return false;
  return Boolean(plugin.manifest.contributes.storageTools?.length);
}

export function registerExternalPluginStorageTools(
  host: ExternalStorageToolRegistrationHost,
  registration: ExternalStorageToolRegistrar,
): void {
  const { pluginLifecycle, pluginStorage, projectId, verifyCurrent } = host;
  if (!pluginLifecycle || !pluginStorage) return;

  const scope = scopeForProject(projectId);
  const seenNames = new Set<string>();
  for (const existing of registration.mcpTools) {
    if (
      typeof existing === 'object' &&
      existing !== null &&
      'name' in existing &&
      typeof existing.name === 'string'
    ) {
      seenNames.add(existing.name);
    }
  }

  for (const plugin of pluginLifecycle.listInstalled()) {
    if (!canExposeStorageTools(plugin, pluginLifecycle, projectId)) continue;
    const tools = plugin.manifest.contributes.storageTools ?? [];

    for (const tool of tools) {
      if (seenNames.has(tool.name)) continue;
      seenNames.add(tool.name);

      const singleOp = tool.operations.length === 1 ? tool.operations[0] : undefined;
      const assertEnabled = () => {
        if (!pluginLifecycle.isEnabled(plugin.id, projectId)) {
          throw new AppError('PLUGIN_DISABLED', `插件「${plugin.id}」当前已停用。`, 403);
        }
      };

      if (singleOp === 'list') {
        registration.mcpTools.push(
          registration.custom(tool.name, tool.description, {}, async () => {
            verifyCurrent();
            assertEnabled();
            return executeStorageOperation({
              storage: pluginStorage,
              pluginId: plugin.id,
              scope,
              collection: tool.collection,
              operation: 'list',
            });
          }),
        );
        continue;
      }

      if (singleOp === 'get' || singleOp === 'delete') {
        registration.mcpTools.push(
          registration.custom(
            tool.name,
            tool.description,
            { id: z.string().trim().min(1).max(120) },
            async (args) => {
              verifyCurrent();
              assertEnabled();
              return executeStorageOperation({
                storage: pluginStorage,
                pluginId: plugin.id,
                scope,
                collection: tool.collection,
                operation: singleOp,
                id: args.id,
              });
            },
          ),
        );
        continue;
      }

      if (singleOp === 'upsert') {
        registration.mcpTools.push(
          registration.custom(
            tool.name,
            tool.description,
            {
              id: z.string().trim().min(1).max(120),
              value: z.unknown(),
            },
            async (args) => {
              verifyCurrent();
              assertEnabled();
              return executeStorageOperation({
                storage: pluginStorage,
                pluginId: plugin.id,
                scope,
                collection: tool.collection,
                operation: 'upsert',
                id: args.id,
                value: args.value,
              });
            },
          ),
        );
        continue;
      }

      const opEnum = z.enum(
        tool.operations as [PluginStorageOperation, ...PluginStorageOperation[]],
      );
      registration.mcpTools.push(
        registration.custom(
          tool.name,
          tool.description,
          {
            operation: opEnum,
            id: z.string().trim().min(1).max(120).optional(),
            value: z.unknown().optional(),
          },
          async (args) => {
            verifyCurrent();
            assertEnabled();
            return executeStorageOperation({
              storage: pluginStorage,
              pluginId: plugin.id,
              scope,
              collection: tool.collection,
              operation: args.operation,
              id: args.id,
              value: args.value,
            });
          },
        ),
      );
    }
  }
}
