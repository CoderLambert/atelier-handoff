/**
 * @file 将已安装并启用的外部插件声明式 storageTools 自动映射为当前会话的受控 MCP 工具。
 * @implementation 注册期保留来源与包摘要，按 run.mode 裁剪读写操作（readonly 收敛至 list/get，空集不注册）并为纯读工具透传 readOnlyHint；执行期统一 64 KiB 入参校验与返回值封顶、写删审批（host.approve）、TOCTOU 二次复检与 mcp.call_started/finished 审计事件。
 * @updated 2027-01-01T02:18:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { ToolDescriptor } from '#shared/tools/interop/types.js';
import type { InstalledExternalPlugin, PluginStorageOperation } from '#shared/plugins/index.js';
import type { PluginLifecycleService, PluginStorageService } from '../types.js';
import {
  READ_ONLY_PLUGIN_MCP_TOOL_EXTRAS,
  assertEditModeForPluginMcp,
  encodeAndCheckPluginMcpArgs,
  formatPluginMcpCommand,
  runWithPluginMcpAudit,
  type ExternalPluginMcpHost,
  type ExternalPluginMcpToolExtras,
} from './mcp-governance.js';

export interface ExternalStorageToolRegistrationHost extends ExternalPluginMcpHost {
  readonly pluginLifecycle?: PluginLifecycleService;
  readonly pluginStorage?: PluginStorageService;
}

export interface ExternalStorageToolRegistrar {
  custom<Shape extends z.ZodRawShape>(
    name: string,
    description: string,
    schema: Shape,
    handler: (args: z.infer<z.ZodObject<Shape>>, id: string) => Promise<unknown>,
    extras?: ExternalPluginMcpToolExtras,
    metadata?: Pick<ToolDescriptor, 'source' | 'revision' | 'access'>,
  ): unknown;
  mcpTools: unknown[];
}

const READ_STORAGE_OPERATIONS: ReadonlySet<PluginStorageOperation> = new Set(['list', 'get']);

function isMutatingStorageOperation(operation: PluginStorageOperation): boolean {
  return !READ_STORAGE_OPERATIONS.has(operation);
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

function assertStoragePluginAuthorized(
  lifecycle: PluginLifecycleService,
  pluginId: string,
  expectedDigest: string,
  projectId?: string | null,
): void {
  if (!lifecycle.isEnabled(pluginId, projectId)) {
    throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前已停用。`, 403);
  }
  const latest = lifecycle.getInstalledRecord(pluginId);
  if (
    !latest ||
    !latest.grantedPermissions.includes('storage') ||
    !latest.grantedPermissions.includes('mcp-tools')
  ) {
    throw new AppError(
      'PLUGIN_PERMISSION_DENIED',
      `插件「${pluginId}」缺少执行 storageTools 所需的 storage / mcp-tools 权限。`,
      403,
    );
  }
  if (latest.packageDigest !== expectedDigest) {
    throw new AppError(
      'PLUGIN_PACKAGE_CHANGED',
      `插件「${pluginId}」包摘要已变更，当前调用已中止。`,
      409,
    );
  }
}

export function registerExternalPluginStorageTools(
  host: ExternalStorageToolRegistrationHost,
  registration: ExternalStorageToolRegistrar,
  installed?: readonly InstalledExternalPlugin[],
): void {
  const { pluginLifecycle, pluginStorage, projectId } = host;
  if (!pluginLifecycle || !pluginStorage) return;

  const isEditMode = host.run.mode === 'edit';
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

  for (const plugin of installed ?? pluginLifecycle.listInstalled()) {
    if (!canExposeStorageTools(plugin, pluginLifecycle, projectId)) continue;
    const tools = plugin.manifest.contributes.storageTools ?? [];

    for (const tool of tools) {
      // Legacy direct registrars can arrive with a pre-populated array. Catalog batches
      // start empty and resolve the complete set of eligible declarations together.
      if (!installed && seenNames.has(tool.name)) {
        host.event('mcp.registration_conflict', { pluginId: plugin.id, name: tool.name });
        continue;
      }

      const exposedOps: readonly PluginStorageOperation[] = isEditMode
        ? tool.operations
        : tool.operations.filter((op) => READ_STORAGE_OPERATIONS.has(op));
      if (exposedOps.length === 0) continue;

      if (!installed) seenNames.add(tool.name);

      const isExposedReadOnly = exposedOps.every((op) => READ_STORAGE_OPERATIONS.has(op));
      const metadata = {
        source: { sourceKind: 'plugin-storage', ownerId: plugin.id, localName: tool.name },
        revision: plugin.packageDigest,
        access: isExposedReadOnly ? 'read' : 'approval',
      } as const;
      const extras = {
        ...(isExposedReadOnly ? READ_ONLY_PLUGIN_MCP_TOOL_EXTRAS : {}),
        searchHint: `plugin ${plugin.id} ${tool.name} storage 插件存储`,
      };

      const description =
        !isEditMode && exposedOps.length < tool.operations.length
          ? `${tool.description}（当前为只读模式，仅允许 ${exposedOps.join('/')} 操作）`
          : tool.description;

      const runStorageTool = async (
        args: Record<string, unknown>,
        toolCallId: string,
        operation: PluginStorageOperation,
        id?: string,
        value?: unknown,
      ): Promise<unknown> => {
        const resolvedToolCallId = toolCallId || randomUUID();
        encodeAndCheckPluginMcpArgs(args);
        host.verifyCurrent();
        assertStoragePluginAuthorized(pluginLifecycle, plugin.id, metadata.revision, projectId);

        if (isMutatingStorageOperation(operation)) {
          assertEditModeForPluginMcp(host);
          await host.approve(
            {
              toolCallId: resolvedToolCallId,
              kind: 'mcp',
              command: formatPluginMcpCommand(plugin.id, tool.name, args),
              reason: `通过插件 ${plugin.id} 的存储工具 ${tool.name} 执行 ${operation} 操作。`,
            },
            host.toolSignal(),
          );
          host.verifyCurrent();
          await host.verifyDispatch();
          assertEditModeForPluginMcp(host);
          assertStoragePluginAuthorized(pluginLifecycle, plugin.id, metadata.revision, projectId);
        } else {
          await host.verifyDispatch();
          assertStoragePluginAuthorized(pluginLifecycle, plugin.id, metadata.revision, projectId);
        }

        return runWithPluginMcpAudit({
          host,
          pluginId: plugin.id,
          source: 'plugin-storage',
          toolName: tool.name,
          toolCallId: resolvedToolCallId,
          execute: async () =>
            executeStorageOperation({
              storage: pluginStorage,
              pluginId: plugin.id,
              scope,
              collection: tool.collection,
              operation,
              id,
              value,
            }),
        });
      };

      const originalSingleOp = tool.operations.length === 1 ? tool.operations[0] : undefined;

      if (originalSingleOp === 'list') {
        registration.mcpTools.push(
          registration.custom(
            tool.name,
            description,
            {},
            (args, toolCallId) => runStorageTool(args, toolCallId, 'list'),
            extras,
            metadata,
          ),
        );
        continue;
      }

      if (originalSingleOp === 'get' || originalSingleOp === 'delete') {
        registration.mcpTools.push(
          registration.custom(
            tool.name,
            description,
            { id: z.string().trim().min(1).max(120) },
            (args, toolCallId) => runStorageTool(args, toolCallId, originalSingleOp, args.id),
            extras,
            metadata,
          ),
        );
        continue;
      }

      if (originalSingleOp === 'upsert') {
        registration.mcpTools.push(
          registration.custom(
            tool.name,
            description,
            {
              id: z.string().trim().min(1).max(120),
              value: z.unknown(),
            },
            (args, toolCallId) => runStorageTool(args, toolCallId, 'upsert', args.id, args.value),
            extras,
            metadata,
          ),
        );
        continue;
      }

      const opEnum = z.enum(exposedOps as [PluginStorageOperation, ...PluginStorageOperation[]]);
      const supportsUpsert = exposedOps.includes('upsert');
      if (supportsUpsert) {
        registration.mcpTools.push(
          registration.custom(
            tool.name,
            description,
            {
              operation: opEnum,
              id: z.string().trim().min(1).max(120).optional(),
              value: z.unknown().optional(),
            },
            (args, toolCallId) =>
              runStorageTool(args, toolCallId, args.operation, args.id, args.value),
            extras,
            metadata,
          ),
        );
      } else {
        registration.mcpTools.push(
          registration.custom(
            tool.name,
            description,
            {
              operation: opEnum,
              id: z.string().trim().min(1).max(120).optional(),
            },
            (args, toolCallId) => runStorageTool(args, toolCallId, args.operation, args.id),
            extras,
            metadata,
          ),
        );
      }
    }
  }
}
