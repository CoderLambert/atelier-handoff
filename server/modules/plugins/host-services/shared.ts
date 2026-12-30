/**
 * @file 宿主插件能力适配器的共享路径解析、安全断言与原子写入辅助函数。
 * @implementation 提供项目根目录解析、非根路径与 .claude 顶层保护断言、资源作用域匹配以及 O_NOFOLLOW 临时文件原子写入，供 plugin-host 各子适配器复用。
 * @updated 2026-12-26T07:25:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, open, realpath, unlink } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { AppError } from '#shared/errors.js';
import type { Project } from '#shared/types.js';
import { renameWithRetry } from '#server/infra/platform/fs-safe.js';
import type { PluginResourceScope } from './types.js';
import { closeQuietly, catchMissingFile } from '#shared/utils/async.js';

export interface PluginHostProjectLookup {
  getProject(projectId: string): Project | undefined;
}

export interface PluginHostFsAuditEntry {
  pluginId: string;
  projectId: string;
  operation: 'writeFile' | 'mkdir' | 'rename' | 'unlink' | 'rm' | 'copy';
  path: string;
  bytesWritten?: number;
}

export const matchesResourceScope = (projectId: string, scope?: PluginResourceScope): boolean =>
  !scope
    ? true
    : scope.projectId
      ? projectId === scope.projectId
      : scope.shouldAffectProject
        ? scope.shouldAffectProject(projectId)
        : true;

export async function resolveProjectRoot(
  projects: PluginHostProjectLookup,
  projectId: string,
): Promise<{ project: Project; root: string }> {
  const project = projects.getProject(projectId);
  if (!project) {
    throw new AppError('PROJECT_NOT_FOUND', `未找到项目「${projectId}」。`, 404);
  }
  const root = await realpath(project.path).catch(() => {
    throw new AppError('PROJECT_UNAVAILABLE', '绑定项目目录不存在或不可访问。', 409);
  });
  return { project, root };
}

export function assertNonRootPath(root: string, targetPath: string): string {
  const rel = relative(root, targetPath);
  if (!rel) {
    throw new AppError('PATH_DENIED', '禁止对项目根目录执行此操作。', 403);
  }
  return rel;
}

export function assertNotTopLevelClaudeDir(relPath: string): void {
  const parts = relPath.split(sep).filter(Boolean);
  if (parts.length === 1 && parts[0]?.toLowerCase() === '.claude') {
    throw new AppError('PATH_DENIED', '禁止重命名、替换或删除 .claude 敏感配置目录。', 403);
  }
}

export async function atomicWriteNoFollow(targetPath: string, payload: Buffer): Promise<void> {
  const dir = dirname(targetPath);
  const tmpPath = join(dir, `.atelier-plugin-tmp-${process.pid}-${randomUUID()}`);
  const flags =
    constants.O_CREAT |
    constants.O_EXCL |
    constants.O_WRONLY |
    (typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0);
  const handle = await open(tmpPath, flags, 0o600);
  try {
    await handle.writeFile(payload);
    await handle.close();
    await chmod(tmpPath, 0o600).catch(() => undefined);
    await renameWithRetry(tmpPath, targetPath);
  } catch (error) {
    await closeQuietly(handle);
    await unlink(tmpPath).catch(catchMissingFile(undefined));
    throw error;
  }
}
