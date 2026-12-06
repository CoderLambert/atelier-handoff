/**
 * @file 清理待删除会话在应用数据根中的自有文件和 SDK 私有目录。
 * @implementation 先校验仓储清单，再按描述符逐级定位目录；只容忍缺失项，并同步目录变更以支持重试。
 * @updated 2026-11-30T14:30:00+08:00
 */
import { constants, type BigIntStats } from 'node:fs';
import {
  lstat,
  open,
  readdir,
  readFile,
  realpath,
  rmdir,
  stat,
  unlink,
  type FileHandle,
} from 'node:fs/promises';
import { isAbsolute, join, normalize } from 'node:path';
import { rmdirWithRetry, rmWithRetry } from '#server/infra/platform/fs-safe.js';
import { pathsEqual } from '#server/infra/platform/path.js';
import { z } from 'zod';
import { fingerprint } from '#server/infra/attachments/files.js';

type SessionFileIds = {
  toolIds: readonly string[];
  attachmentIds: readonly string[];
  artifactIds: readonly string[];
};
type Directory = {
  handle: FileHandle;
  info: BigIntStats;
  path: string | Buffer;
  parent?: Directory;
  mountId: string | undefined;
};

const uuid = z.uuid().length(36);
export const isSessionFileUuid = (id: string): boolean => uuid.safeParse(id).success;

function isToolId(id: string): boolean {
  if (typeof id !== 'string' || id.length > 602) return false;
  // Historic records can use a single ID; SDK calls add the run and optionally the actor.
  const parts = id.split(':');
  return (
    parts.length <= 3 &&
    parts.every((part) => part.length > 0 && part.length <= 200 && !/[^a-zA-Z0-9_-]/.test(part))
  );
}

const missing = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';
const sameInode = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino;
const descriptorPath = ({ handle }: Directory) => `/proc/self/fd/${handle.fd}`;
const childPath = (parent: Directory, name: string) => `${descriptorPath(parent)}/${name}`;

async function lookup<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch (error) {
    if (!missing(error)) throw error;
  }
}

async function verify(directory: Directory): Promise<void> {
  if (directory.parent) await verify(directory.parent);
  const named = await lstat(directory.path, { bigint: true });
  if (!named.isDirectory() || !sameInode(named, directory.info))
    throw new Error('Session file cleanup directory was replaced');
}

async function withDirectory(
  path: string | Buffer,
  parent: Directory | undefined,
  owner: bigint,
  scope: 'ancestor' | 'data' | 'owned',
  work: (directory: Directory) => Promise<void>,
): Promise<void> {
  const handle = await lookup(() =>
    open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW),
  );
  if (!handle) {
    if (parent) {
      await verify(parent);
      // An earlier attempt may have unlinked this directory but failed to sync its parent.
      if (scope === 'owned') await parent.handle.sync();
    }
    return;
  }
  try {
    const info = await handle.stat({ bigint: true });
    const ancestor = scope === 'ancestor';
    if (
      !info.isDirectory() ||
      (info.uid !== owner && !(ancestor && info.uid === 0n)) ||
      ((info.mode & 0o022n) !== 0n && !(ancestor && (info.mode & 0o1000n) !== 0n)) ||
      (scope === 'owned' && info.dev !== parent?.info.dev)
    )
      throw new Error('Session file cleanup directory is not owned or trusted');
    // The data root itself may be a separate volume. Descendants must remain on
    // that mount, including when a bind mount shares the same device number.
    const mountId = ancestor
      ? undefined
      : /^mnt_id:\s*([0-9]+)$/m.exec(await readFile(`/proc/self/fdinfo/${handle.fd}`, 'utf8'))?.[1];
    if (!ancestor && (!mountId || (scope === 'owned' && mountId !== parent?.mountId)))
      throw new Error('Session file cleanup directory crossed a mount boundary');
    const directory = { handle, info, path, parent, mountId };
    // Do not confuse missing procfs with an absent owned path.
    if (!parent && !sameInode(info, await stat(descriptorPath(directory), { bigint: true })))
      throw new Error('Session file cleanup requires trusted directory descriptors');
    await work(directory);
  } finally {
    await handle.close();
  }
}

async function unlinkFiles(directory: Directory, names: readonly string[]): Promise<void> {
  await verify(directory);
  // unlink never follows a leaf symlink and rejects an unexpected directory.
  for (const name of names) await lookup(() => unlink(childPath(directory, name)));
  await verify(directory);
  // Sync even if all names were absent: a prior unlink may have succeeded before sync failed.
  await directory.handle.sync();
}

async function deleteSdkDirectory(
  parent: Directory,
  path: string | Buffer,
  owner: bigint,
): Promise<void> {
  await withDirectory(path, parent, owner, 'owned', async (directory) => {
    await verify(directory);
    // Buffer paths preserve even SDK filenames which are not valid UTF-8 on Linux.
    const prefix = Buffer.from(`${descriptorPath(directory)}/`);
    for (const entry of await readdir(descriptorPath(directory), { encoding: 'buffer' })) {
      const entryPath = Buffer.concat([prefix, entry]);
      const info = await lookup(() => lstat(entryPath, { bigint: true }));
      if (!info) continue;
      if (info.isDirectory()) await deleteSdkDirectory(directory, entryPath, owner);
      else {
        await verify(directory);
        await lookup(() => unlink(entryPath)); // Never follow an SDK-internal symlink.
      }
    }
    await directory.handle.sync();
    await verify(directory);
    // rmdir, not recursive rm: the named entry cannot redirect traversal. An unexpected
    // new child yields ENOTEMPTY and leaves the deletion pending for another attempt.
    await lookup(() => rmdir(path));
    await verify(parent);
    await parent.handle.sync();
  });
}

export async function deleteSessionOwnedFiles(
  dataRoot: string,
  sessionId: string,
  filesForSession: (id: string) => SessionFileIds,
  options?: { platform?: NodeJS.Platform },
): Promise<void> {
  if (!isSessionFileUuid(sessionId)) throw new Error('Invalid session cleanup ID');
  const { toolIds, attachmentIds, artifactIds } = filesForSession(sessionId);
  if (
    !toolIds.every(isToolId) ||
    !attachmentIds.every(isSessionFileUuid) ||
    !artifactIds.every(isSessionFileUuid)
  )
    throw new Error('Invalid session cleanup file ID');
  if (
    !isAbsolute(dataRoot) ||
    dataRoot === '/' ||
    normalize(dataRoot) !== dataRoot ||
    dataRoot.includes('\0')
  )
    throw new Error('Invalid session cleanup data root');
  const tools = toolIds.flatMap((id) => {
    const key = fingerprint(id);
    return [key, `${key}.log`];
  });
  const platform = options?.platform ?? process.platform;
  if (platform !== 'linux' || !process.geteuid) {
    await deleteSessionOwnedFilesPortable(
      dataRoot,
      sessionId,
      {
        tools,
        attachmentIds,
        artifactIds,
      },
      platform,
    );
    return;
  }
  const owner = BigInt(process.geteuid());
  const parts = ['/', ...dataRoot.replace(/\/$/, '').slice(1).split('/')];
  async function walk(index: number, parent?: Directory): Promise<void> {
    const name = parts[index];
    if (name === undefined) throw new Error('Missing session cleanup data root');
    const root = index === parts.length - 1;
    await withDirectory(
      parent ? childPath(parent, name) : name,
      parent,
      owner,
      root ? 'data' : 'ancestor',
      async (directory) => {
        if (!root) return walk(index + 1, directory);
        await verify(directory);
        for (const [kind, names] of [
          ['tool-output', tools],
          ['attachments', attachmentIds],
          ['artifacts', artifactIds],
        ] as const) {
          if (names.length)
            await withDirectory(childPath(directory, kind), directory, owner, 'owned', (owned) =>
              unlinkFiles(owned, names),
            );
        }
        await withDirectory(childPath(directory, 'sdk'), directory, owner, 'owned', (sdk) =>
          deleteSdkDirectory(sdk, childPath(sdk, sessionId), owner),
        );
      },
    );
  }
  await walk(0);
}

async function deleteSdkDirectoryPortable(
  dirPath: string,
  platform: NodeJS.Platform,
): Promise<void> {
  const info = await lookup(() => lstat(dirPath, { bigint: true }));
  if (!info) return;
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error('Session file cleanup SDK directory is not a trusted directory');
  }
  for (const entry of await readdir(dirPath, { withFileTypes: true })) {
    const child = join(dirPath, entry.name);
    const childInfo = await lookup(() => lstat(child, { bigint: true }));
    if (!childInfo) continue;
    if (childInfo.isDirectory() && !childInfo.isSymbolicLink()) {
      await deleteSdkDirectoryPortable(child, platform);
    } else {
      await lookup(() => rmWithRetry(child, { recursive: false, force: true, platform }));
    }
  }
  await lookup(() => rmdirWithRetry(dirPath, { platform }));
}

async function deleteSessionOwnedFilesPortable(
  dataRoot: string,
  sessionId: string,
  ids: {
    tools: readonly string[];
    attachmentIds: readonly string[];
    artifactIds: readonly string[];
  },
  platform: NodeJS.Platform,
): Promise<void> {
  const rootInfo = await lstat(dataRoot, { bigint: true });
  if (
    rootInfo.isSymbolicLink() ||
    !rootInfo.isDirectory() ||
    !pathsEqual(await realpath(dataRoot), dataRoot)
  ) {
    throw new Error('Session file cleanup data root is not a trusted directory');
  }
  for (const [kind, names] of [
    ['tool-output', ids.tools],
    ['attachments', ids.attachmentIds],
    ['artifacts', ids.artifactIds],
  ] as const) {
    if (!names.length) continue;
    const dir = join(dataRoot, kind);
    const dirInfo = await lookup(() => lstat(dir, { bigint: true }));
    if (!dirInfo) continue;
    if (dirInfo.isSymbolicLink() || !dirInfo.isDirectory()) {
      throw new Error('Session file cleanup directory is not trusted');
    }
    for (const name of names) {
      await lookup(() => rmWithRetry(join(dir, name), { recursive: false, force: true, platform }));
    }
  }
  const sdkRoot = join(dataRoot, 'sdk');
  const sdkInfo = await lookup(() => lstat(sdkRoot, { bigint: true }));
  if (sdkInfo) {
    if (sdkInfo.isSymbolicLink() || !sdkInfo.isDirectory()) {
      throw new Error('Session file cleanup SDK root is not trusted');
    }
    await deleteSdkDirectoryPortable(join(sdkRoot, sessionId), platform);
  }
}
