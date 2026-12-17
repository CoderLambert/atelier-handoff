/**
 * @file 实现工作台通用插件 KV 存储服务（PluginStorageService）。
 * @implementation 校验插件存在性、项目级启用态、外部插件 storage 权限、单条体积与作用域条目数配额，写删落库后广播 plugins.storage.updated SSE。
 * @updated 2026-12-17T16:10:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import {
  PLUGIN_STORAGE_LIMITS,
  pluginStorageKeySchema,
  pluginStorageScopeSchema,
  type PluginStorageItem,
} from '#shared/plugins/index.js';
import type {
  PluginLifecycleService,
  PluginsRepositoryPort,
  PluginStorageRow,
  PluginStorageService,
} from './types.js';

export interface CreatePluginStorageOptions {
  repo: PluginsRepositoryPort;
  lifecycle: PluginLifecycleService;
  transaction<T>(work: () => T): T;
  emitEvent(runId: string, sessionId: string, type: string, payload: Record<string, unknown>): void;
}

function projectIdFromScope(scope: string): string | undefined {
  return scope.startsWith('project:') ? scope.slice('project:'.length) : undefined;
}

function parseStorageRow(row: PluginStorageRow): PluginStorageItem {
  let value: unknown = null;
  try {
    value = JSON.parse(row.valueJson);
  } catch {
    value = null;
  }
  return {
    pluginId: row.pluginId,
    scope: row.scopeKey,
    key: row.itemKey,
    value,
    updatedAt: row.updatedAt,
  };
}

export function createPluginStorageService(
  options: CreatePluginStorageOptions,
): PluginStorageService {
  const { repo, lifecycle, transaction, emitEvent } = options;

  function assertAuthorized(pluginId: string, rawScope: string): string {
    const scope = pluginStorageScopeSchema.parse(rawScope);
    const manifest = lifecycle.findManifest(pluginId);
    if (!manifest) {
      throw new AppError('PLUGIN_NOT_FOUND', `未找到插件「${pluginId}」。`, 404);
    }
    const projectId = projectIdFromScope(scope);
    if (!lifecycle.isEnabled(pluginId, projectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }
    if (manifest.tier === 'external' && !(manifest.permissions ?? []).includes('storage')) {
      throw new AppError(
        'PLUGIN_PERMISSION_DENIED',
        `插件「${pluginId}」未获得 storage 权限，无法访问插件存储。`,
        403,
      );
    }
    return scope;
  }

  return {
    list(pluginId: string, rawScope: string, prefix?: string): PluginStorageItem[] {
      const scope = assertAuthorized(pluginId, rawScope);
      if (prefix !== undefined && prefix.length > 0) {
        if (
          prefix.length > PLUGIN_STORAGE_LIMITS.maxKeyLength ||
          !pluginStorageKeySchema.safeParse(prefix).success
        ) {
          throw new AppError('INVALID_STORAGE_PREFIX', '存储键前缀格式非法或超出长度限制。', 400);
        }
      }
      return repo.listStorage(pluginId, scope, prefix || undefined).map(parseStorageRow);
    },

    get(pluginId: string, rawScope: string, rawKey: string): PluginStorageItem | undefined {
      const scope = assertAuthorized(pluginId, rawScope);
      const key = pluginStorageKeySchema.parse(rawKey);
      const row = repo.getStorageItem(pluginId, scope, key);
      return row ? parseStorageRow(row) : undefined;
    },

    put(pluginId: string, rawScope: string, rawKey: string, value: unknown): PluginStorageItem {
      const scope = assertAuthorized(pluginId, rawScope);
      const key = pluginStorageKeySchema.parse(rawKey);
      let valueJson: string;
      try {
        const serialized = JSON.stringify(value ?? null);
        if (serialized === undefined) {
          throw new Error('Value cannot be serialized to JSON.');
        }
        valueJson = serialized;
      } catch {
        throw new AppError('INVALID_STORAGE_VALUE', '插件存储值必须是合法的 JSON 数据。', 400);
      }
      if (Buffer.byteLength(valueJson, 'utf8') > PLUGIN_STORAGE_LIMITS.maxValueBytes) {
        throw new AppError(
          'PLUGIN_STORAGE_VALUE_TOO_LARGE',
          `单条存储数据超过 ${Math.floor(PLUGIN_STORAGE_LIMITS.maxValueBytes / 1024)}KB 上限。`,
          413,
        );
      }

      const now = new Date().toISOString();
      const saved = transaction(() => {
        const existing = repo.getStorageItem(pluginId, scope, key);
        if (!existing) {
          const currentCount = repo.countStorageItems(pluginId, scope);
          if (currentCount >= PLUGIN_STORAGE_LIMITS.maxItemsPerScope) {
            throw new AppError(
              'PLUGIN_STORAGE_QUOTA_EXCEEDED',
              `当前作用域存储条目已达 ${PLUGIN_STORAGE_LIMITS.maxItemsPerScope} 条上限。`,
              413,
            );
          }
        }
        const row = repo.putStorageItem({
          pluginId,
          scopeKey: scope,
          itemKey: key,
          valueJson,
          updatedAt: now,
        });
        emitEvent(`plugin-storage-${randomUUID()}`, '', 'plugins.storage.updated', {
          pluginId,
          scope,
          key,
          action: 'put',
          updatedAt: now,
        });
        return row;
      });
      return parseStorageRow(saved);
    },

    remove(pluginId: string, rawScope: string, rawKey: string): { deleted: boolean } {
      const scope = assertAuthorized(pluginId, rawScope);
      const key = pluginStorageKeySchema.parse(rawKey);
      const deleted = transaction(() => {
        const removed = repo.deleteStorageItem(pluginId, scope, key);
        if (removed) {
          emitEvent(`plugin-storage-${randomUUID()}`, '', 'plugins.storage.updated', {
            pluginId,
            scope,
            key,
            action: 'delete',
            updatedAt: new Date().toISOString(),
          });
        }
        return removed;
      });
      return { deleted };
    },
  };
}
