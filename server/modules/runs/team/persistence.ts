/**
 * @file 在会话私有 SDK 目录中保存团队任务的恢复快照。
 * @implementation 按项目、会话与工作区文件身份隔离，用同目录原子替换提交快照，并保留已归档任务的去重收据。
 * @updated 2027-01-02T14:30:00+08:00
 */
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { isErrnoException } from '#shared/errors.js';
import { fingerprint } from '#server/infra/attachments/files.js';
import { openReadOnlySync } from '#server/infra/platform/fs-safe.js';
import { maxTeamTasks, teamTaskSchema, type TeamTask } from './scheduler-types.js';

const taskFile = /^[a-f0-9]{64}\.json$/;
const recordSchema = z.object({ scope: z.string(), task: teamTaskSchema });
const maxFileBytes = 8 * 1024 * 1024;

export function teamWorkspaceIdentity(path: string): string {
  const canonical = realpathSync(path);
  const metadata = statSync(canonical, { bigint: true });
  if (!metadata.isDirectory()) throw new Error('Team workspace unavailable');
  return JSON.stringify([canonical, metadata.dev.toString(), metadata.ino.toString()]);
}

function directoryExists(path: string, create: boolean): boolean {
  if (create) {
    try {
      mkdirSync(path, { mode: 0o700 });
    } catch (error) {
      if (!isErrnoException(error) || error.code !== 'EEXIST') throw error;
    }
  }
  try {
    if (!lstatSync(path).isDirectory()) throw new Error('Invalid private team directory');
    return true;
  } catch (error) {
    if (isErrnoException(error) && error.code === 'ENOENT') return false;
    throw error;
  }
}

export function createTeamPersistence(
  dataRoot: string,
  projectId: string,
  sessionId: string,
  workspaceIdentity: string,
) {
  const root = realpathSync(dataRoot);
  const session = z.uuid().parse(sessionId);
  const scope = fingerprint(JSON.stringify([projectId, session, workspaceIdentity]));
  const parts = ['sdk', session, 'team-tasks', scope];
  function directory(create = false): string | undefined {
    let path = root;
    for (const part of parts) {
      path = join(path, part);
      if (!directoryExists(path, create)) return undefined;
    }
    return path;
  }
  const filename = (id: string) => fingerprint(id) + '.json';
  function read(path: string, expectedFile: string): TeamTask | undefined {
    let fd: number;
    try {
      if (!lstatSync(path).isFile()) throw new Error('Invalid team task snapshot');
      fd = openReadOnlySync(path);
    } catch (error) {
      if (isErrnoException(error) && error.code === 'ENOENT') return undefined;
      throw error;
    }
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.size > maxFileBytes) throw new Error('Invalid team task snapshot');
      const stored = recordSchema.parse(JSON.parse(readFileSync(fd, 'utf8')));
      if (stored.scope !== scope || filename(stored.task.id) !== expectedFile)
        throw new Error('Team task snapshot owner does not match');
      return stored.task;
    } finally {
      closeSync(fd);
    }
  }
  return {
    restore(): TeamTask[] {
      const path = directory();
      if (!path) return [];
      const files = readdirSync(path).filter((name) => taskFile.test(name));
      if (files.length > maxTeamTasks) throw new Error('Team task snapshot limit exceeded');
      return files
        .flatMap((name) => {
          const task = read(join(path, name), name);
          return task ? [task] : [];
        })
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    save(task: TeamTask): void {
      const path = directory(true);
      if (!path) throw new Error('Team task snapshot directory unavailable');
      const temp = join(path, '.atelier-tmp-' + randomUUID());
      const contents = JSON.stringify({ scope, task });
      if (Buffer.byteLength(contents) > maxFileBytes)
        throw new Error('Team task snapshot too large');
      const fd = openSync(temp, 'wx', 0o600);
      try {
        try {
          writeFileSync(fd, contents);
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        renameSync(temp, join(path, filename(task.id)));
      } finally {
        rmSync(temp, { force: true });
      }
    },
    archive(task: TeamTask): void {
      const path = directory();
      if (!path || !task.closed) throw new Error('Cannot archive a non-closed team task');
      const name = filename(task.id);
      renameSync(join(path, name), join(path, 'archived-' + name));
    },
    readArchived(id: string): TeamTask | undefined {
      const path = directory();
      const name = filename(id);
      return path ? read(join(path, 'archived-' + name), name) : undefined;
    },
  };
}
