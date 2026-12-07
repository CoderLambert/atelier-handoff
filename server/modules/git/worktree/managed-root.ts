/**
 * @file 解析、校验并更新受管工作树存储目录配置。
 * @implementation 策略 B：仅在不存在活跃/暂存独立工作树且无进行中工作树操作时允许修改，保存前强制校验绝对路径、非系统根目录、与已授权项目无双向重叠及可写权限。
 * @updated 2026-12-07T08:40:00-06:00
 */
import { access, mkdir, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { AppError } from '#shared/errors.js';
import {
  updateWorktreeRootInputSchema,
  type WorktreeRootSettings,
} from '#shared/git/worktree-root.js';
import type { Store } from '#server/store.js';
import { directoriesOverlap } from './lease-manager.js';

export function defaultManagedWorktreeRoot(dataDirectory: string): string {
  return join(dataDirectory, 'worktrees');
}

export function resolveManagedWorktreeRoot(
  store: Pick<Store, 'workspaceLayout'>,
  defaultRoot: string,
): string {
  return store.workspaceLayout.readWorktreeRoot() ?? defaultRoot;
}

export function countBlockingLinkedWorktrees(store: Pick<Store, 'list' | 'gitWorktrees'>): {
  activeLinkedCount: number;
  pendingOperationsCount: number;
} {
  let activeLinkedCount = 0;
  for (const project of store.list('projects')) {
    for (const row of store.gitWorktrees.byProject(project.id)) {
      if (
        row.mode === 'linked' &&
        (row.directoryIdentity !== null || row.retained === 'relocated')
      ) {
        activeLinkedCount += 1;
      }
    }
  }
  const pendingOperationsCount = store.gitWorktrees.pendingOperations().length;
  return { activeLinkedCount, pendingOperationsCount };
}

export function readWorktreeRootSettings(
  store: Pick<Store, 'directory' | 'list' | 'gitWorktrees' | 'workspaceLayout'>,
): WorktreeRootSettings {
  const defaultRoot = defaultManagedWorktreeRoot(store.directory);
  const customRoot = store.workspaceLayout.readWorktreeRoot();
  const { activeLinkedCount, pendingOperationsCount } = countBlockingLinkedWorktrees(store);
  return {
    customRoot,
    effectiveRoot: customRoot ?? defaultRoot,
    defaultRoot,
    activeLinkedCount,
    pendingOperationsCount,
    canModify: activeLinkedCount === 0 && pendingOperationsCount === 0,
  };
}

export async function updateWorktreeRootSettings(
  store: Pick<Store, 'directory' | 'list' | 'gitWorktrees' | 'workspaceLayout'>,
  raw: unknown,
): Promise<WorktreeRootSettings> {
  const { customRoot } = updateWorktreeRootInputSchema.parse(raw);
  const { activeLinkedCount, pendingOperationsCount } = countBlockingLinkedWorktrees(store);
  if (activeLinkedCount > 0 || pendingOperationsCount > 0) {
    throw new AppError(
      'WORKTREE_ROOT_BUSY',
      '当前仍有未回收的独立工作树或进行中的工作树操作，请先完成并清理后再修改存储目录。',
      409,
    );
  }

  if (customRoot === null) {
    store.workspaceLayout.saveWorktreeRoot(null);
    return readWorktreeRootSettings(store);
  }

  if (!isAbsolute(customRoot)) {
    throw new AppError('INVALID_WORKTREE_ROOT', '工作树存储目录必须是绝对路径。', 400);
  }

  const normalized = resolve(customRoot);
  const home = resolve(homedir());
  if (dirname(normalized) === normalized || normalized === home) {
    throw new AppError(
      'INVALID_WORKTREE_ROOT',
      '不能将文件系统根目录或用户主目录本身设为工作树存储目录，请指定独立子目录。',
      400,
    );
  }

  const projects = store.list('projects');
  if (projects.some((project) => directoriesOverlap(normalized, project.path))) {
    throw new AppError(
      'GIT_DIRECTORY_OVERLAP',
      '工作树存储目录不能与任何已授权项目目录重叠。',
      409,
    );
  }

  try {
    await mkdir(normalized, { recursive: true, mode: 0o700 });
    await access(normalized, constants.R_OK | constants.W_OK);
  } catch {
    throw new AppError('INVALID_WORKTREE_ROOT', '无法创建或写入指定的工作树存储目录。', 400);
  }

  const canonical = await realpath(normalized).catch(() => normalized);
  if (
    dirname(canonical) === canonical ||
    canonical === home ||
    projects.some((project) => directoriesOverlap(canonical, project.path))
  ) {
    throw new AppError(
      'GIT_DIRECTORY_OVERLAP',
      '工作树存储目录解析后的真实路径与已授权项目目录重叠或不可用。',
      409,
    );
  }

  store.workspaceLayout.saveWorktreeRoot(canonical);
  return readWorktreeRootSettings(store);
}
