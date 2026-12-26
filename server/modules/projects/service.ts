/**
 * @file 管理项目绑定和目录可用性。
 * @implementation 重新核对项目根目录，拒绝私有数据目录并保留已绑定路径的回执与通知。
 * @updated 2026-12-26T01:24:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { basename } from 'node:path';
import { channelAssistantProjectId } from '#shared/channels/channels.js';
import { AppError, now } from '#shared/errors.js';
import { authorizeRoot, inside } from '#server/infra/attachments/files.js';
import type { Store } from '#server/store.js';
import { LocalGit } from '#server/modules/git/index.js';
import { branchFor } from './branch.js';

export function createProjectService(
  store: Pick<Store, 'directory' | 'list' | 'put' | 'update' | 'event'>,
) {
  async function list() {
    return Promise.all(
      store
        .list('projects')
        .filter(({ id }) => id !== channelAssistantProjectId)
        .map(async (project) => {
          let available = false;
          try {
            available = (await authorizeRoot(project.path)) === project.path;
          } catch (error) {
            console.warn(
              `[projects-service] project path unavailable (${project.id}):`,
              error instanceof Error ? error.message : String(error),
            );
          }
          return store.update('projects', project.id, {
            available,
            branch: available ? await branchFor(project.path) : project.branch,
          });
        }),
    );
  }

  async function bind(input: string, requireGit = false, signal?: AbortSignal) {
    const path = await authorizeRoot(input);
    if (inside(await realpath(store.directory), path))
      throw new AppError('PATH_DENIED', '不能把工作台私有数据目录绑定为项目。', 403);
    if (requireGit) await LocalGit.open(path, signal);
    const branch = await branchFor(path);
    signal?.throwIfAborted();
    const existing = store.list('projects').find((p) => p.path === path);
    const project = existing
      ? requireGit
        ? store.update('projects', existing.id, { available: true, branch })
        : existing
      : store.put('projects', {
          id: randomUUID(),
          name: basename(path),
          path,
          branch,
          available: true,
          createdAt: now(),
        });
    store.event('project-' + project.id, '', 'project.bound', { projectId: project.id });
    return { project, created: !existing };
  }

  return { list, bind };
}

export type ProjectService = ReturnType<typeof createProjectService>;
