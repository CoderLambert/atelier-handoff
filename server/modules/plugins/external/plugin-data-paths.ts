/**
 * @file 统一解析与初始化外部插件隔离持久化数据目录（$ATELIER_DATA_DIR/plugin-data）。
 * @implementation 强制以 pluginIdSchema 校验插件 ID，对 projectId 执行稳定哈希防路径穿越与跨平台非法字符，以 0o700 创建作用域隔离目录，并暴露默认磁盘配额常量。
 * @updated 2026-12-19T10:00:00-08:00
 */
import { createHash } from 'node:crypto';
import { chmod, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { AppError } from '#shared/errors.js';
import { pluginIdSchema } from '#shared/plugins/index.js';

export const DEFAULT_PLUGIN_DATA_QUOTA_BYTES = 256 * 1024 * 1024;
export const PLUGIN_DATA_ROOT_SEGMENT = 'plugin-data';

function assertSafePluginId(pluginId: string): string {
  const parsed = pluginIdSchema.safeParse(pluginId);
  if (!parsed.success) {
    throw new AppError('INVALID_INPUT', `非法插件 ID「${pluginId}」。`, 400);
  }
  return parsed.data;
}

export function normalizePluginDataProjectSegment(projectId: string): string {
  const trimmed = projectId.trim();
  if (!trimmed) {
    throw new AppError('INVALID_INPUT', 'projectId 不能为空。', 400);
  }
  const hash = createHash('sha256').update(trimmed, 'utf8').digest('hex').slice(0, 16);
  const safePrefix = trimmed
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return `${safePrefix || 'proj'}-${hash}`;
}

export function resolvePluginDataRoot(dataDir: string, pluginId: string): string {
  const safeId = assertSafePluginId(pluginId);
  return resolve(join(dataDir, PLUGIN_DATA_ROOT_SEGMENT, safeId));
}

export function resolvePluginGlobalDataDir(dataDir: string, pluginId: string): string {
  return join(resolvePluginDataRoot(dataDir, pluginId), 'global');
}

export function resolvePluginDataScopeDir(
  dataDir: string,
  pluginId: string,
  projectId: string | null,
): string {
  const root = resolvePluginDataRoot(dataDir, pluginId);
  if (!projectId || !projectId.trim()) {
    return join(root, 'global');
  }
  return join(root, 'projects', normalizePluginDataProjectSegment(projectId));
}

export async function ensurePluginDataScopeDir(
  dataDir: string,
  pluginId: string,
  projectId: string | null,
): Promise<{
  readonly pluginRoot: string;
  readonly dataDir: string;
  readonly globalDataDir: string;
}> {
  const pluginRoot = resolvePluginDataRoot(dataDir, pluginId);
  const globalDataDir = resolvePluginGlobalDataDir(dataDir, pluginId);
  const scopeDir = resolvePluginDataScopeDir(dataDir, pluginId, projectId);
  await mkdir(globalDataDir, { recursive: true, mode: 0o700 });
  await chmod(pluginRoot, 0o700).catch(() => undefined);
  await chmod(globalDataDir, 0o700).catch(() => undefined);
  if (scopeDir !== globalDataDir) {
    await mkdir(scopeDir, { recursive: true, mode: 0o700 });
    await chmod(scopeDir, 0o700).catch(() => undefined);
  }
  return {
    pluginRoot,
    dataDir: scopeDir,
    globalDataDir,
  };
}
