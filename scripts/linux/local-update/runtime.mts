/**
 * @file 核对用户级桌面更新的进程状态、数据目录排他租约和数据库备份。
 * @implementation 通过 profile 私有 socket 申请正常退出，以 node:sqlite 持有与服务端兼容的跨进程租约锁，并以只读连接保存和复核一致性快照。
 * @updated 2026-12-29T23:31:00+08:00
 */
import { chmodSync, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { chmod, readFile, readlink, realpath } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { isAbsolute, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { isErrnoException } from '#shared/errors.js';
import {
  localUpdateReply,
  localUpdateSocketName,
  type LocalUpdateReply,
  localUpdateRequest,
} from '#shared/desktop/local-update.js';
import { statIfPresent } from './files.mjs';
import type { z } from 'zod';

type Request = z.infer<typeof localUpdateRequest>;

export async function controlDesktop(
  profile: string,
  op: Request,
): Promise<LocalUpdateReply | undefined> {
  const path = join(profile, localUpdateSocketName);
  if (Buffer.byteLength(path) >= 108)
    throw new Error('Profile path is too long for Linux desktop control.');
  const profileInfo = await statIfPresent(profile);
  if (!profileInfo) return;
  if (
    !profileInfo.isDirectory() ||
    profileInfo.uid !== process.getuid?.() ||
    profileInfo.mode & 0o077 ||
    (await realpath(profile)) !== profile
  )
    throw new Error('Update requires a private profile owned by the current user.');
  const info = await statIfPresent(path);
  if (!info) return;
  if (!info.isSocket() || info.uid !== profileInfo.uid)
    throw new Error('Invalid desktop update socket.');
  return new Promise((resolve, reject) => {
    const socket = createConnection(path, () => socket.end(op));
    socket.setTimeout(5_000, () =>
      socket.destroy(new Error('Desktop did not answer the update probe.')),
    );
    let response = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      response += chunk;
      if (response.length > 8_192) socket.destroy(new Error('Oversize update reply.'));
    });
    socket.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED' || error.code === 'ENOENT') resolve(undefined);
      else reject(error);
    });
    socket.on('end', () => {
      try {
        resolve(localUpdateReply.parse(JSON.parse(response)));
      } catch (error) {
        reject(error);
      }
    });
  });
}

export async function identify(reply: LocalUpdateReply, executable: string, data: string) {
  if (
    reply.data !== data ||
    reply.executable !== executable ||
    (await readlink(`/proc/${reply.pid}/exe`).catch(() => '')) !== executable
  )
    throw new Error('The responding desktop is not the expected installed instance.');
}

export async function until<T>(
  seconds: number,
  check: () => Promise<T | undefined>,
): Promise<T | undefined> {
  const limit = performance.now() + seconds * 1_000;
  do {
    const result = await check();
    if (result !== undefined) return result;
    if (performance.now() >= limit) break;
    await delay(Math.min(800, Math.max(0, limit - performance.now())));
  } while (true);
}

export async function dataIdle(data: string) {
  return !(await statIfPresent(join(data, 'server.lock')));
}

export async function profileOwner(profile: string) {
  const lock = join(profile, 'SingletonLock');
  const state = await statIfPresent(lock);
  if (!state) return false;
  if (!state.isSymbolicLink() || state.uid !== process.getuid?.()) return true;
  // Unknown/remote locks are never removed or treated as proof of a stopped process.
  const name = await readlink(lock).catch(() => '');
  const match = /-(\d+)$/u.exec(name);
  const pid = match?.[1];
  const host = pid && name.slice(0, -(pid.length + 1));
  if (!pid || host !== (await readFile('/proc/sys/kernel/hostname', 'utf8')).trim()) return true;
  return Boolean(await statIfPresent(`/proc/${pid}`));
}

function database(path: string) {
  return new DatabaseSync(path, { readOnly: true });
}

export function schemaVersion(path: string) {
  const db = database(path);
  try {
    const version = db.prepare('PRAGMA user_version').get()?.user_version;
    if (typeof version !== 'number' || version < 1)
      throw new Error('Invalid workbench database schema version.');
    return version;
  } finally {
    db.close();
  }
}

export async function backupDatabase(from: string, to: string) {
  const source = database(from);
  try {
    await backup(source, to);
  } finally {
    source.close();
  }
  await chmod(to, 0o600);
  const db = database(to);
  try {
    if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
      throw new Error('Database backup failed quick_check.');
  } finally {
    db.close();
  }
}

export function checkPreserved(path: string, saved: string, expectedVersion: number) {
  if (schemaVersion(path) !== expectedVersion)
    throw new Error('The reopened database schema is not the tested version.');
  const db = database(path);
  try {
    db.prepare('ATTACH DATABASE ? AS prior').run(`${pathToFileURL(saved).href}?mode=ro`);
    for (const [table, key] of [
      ['projects', 'id'],
      ['sessions', 'id'],
      ['settings', 'key'],
    ] as const) {
      const removed = db
        .prepare(
          `SELECT ${key} FROM prior.${table} EXCEPT SELECT ${key} FROM main.${table} LIMIT 1`,
        )
        .get();
      if (removed) throw new Error(`Missing pre-update records in ${table}.`);
    }
  } finally {
    db.close();
  }
}

function isSqliteBusyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ('errcode' in error && error.errcode === 5) return true;
  if ('code' in error && error.code === 'SQLITE_BUSY') return true;
  return false;
}

/**
 * Standalone node:sqlite counterpart to server/data-owner.ts so the bundled
 * apply.mjs worker never pulls in native CJS addons like better-sqlite3.
 * POSIX advisory locks on .atelier-owner.sqlite are mutually exclusive with
 * the server's better-sqlite3 lease across processes.
 */
export function acquireLocalDataOwner(data: string): () => void {
  const legacy = join(data, 'server.lock');
  const lease = join(data, '.atelier-owner.sqlite');
  const uid = process.getuid?.();
  const safeFile = (path: string) => {
    try {
      const info = lstatSync(path);
      if (!info.isFile() || (uid !== undefined && info.uid !== uid))
        throw new Error('Data owner lock file must be a regular file owned by the current user.');
      return true;
    } catch (error) {
      if ((isErrnoException(error) ? error.code : undefined) !== 'ENOENT') throw error;
      return false;
    }
  };
  let db: DatabaseSync | undefined;
  if (!isAbsolute(data)) throw new Error('Data directory must be an absolute path.');
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const info = lstatSync(data);
  if (!info.isDirectory() || (uid !== undefined && info.uid !== uid))
    throw new Error('Data directory must be owned by the current user.');
  if (process.platform !== 'win32' && (info.mode & 0o077) !== 0) chmodSync(data, 0o700);
  safeFile(lease);
  try {
    const owner = new DatabaseSync(lease);
    db = owner;
    owner.exec('PRAGMA busy_timeout = 0; BEGIN IMMEDIATE');
  } catch (error) {
    db?.close();
    if (isSqliteBusyError(error))
      throw new Error('Workspace data is currently locked by another runtime.', { cause: error });
    throw error;
  }
  try {
    if (safeFile(legacy)) {
      const text = readFileSync(legacy, 'utf8');
      const pid = Number(text);
      if (!/^[1-9]\d{0,9}$/.test(text) || pid > 0x7fffffff)
        throw new Error('Invalid legacy workspace lock file format.');
      try {
        process.kill(pid, 0);
        throw new Error('Workspace data is currently locked by another runtime.');
      } catch (error) {
        if ((isErrnoException(error) ? error.code : undefined) !== 'ESRCH') throw error;
      }
      unlinkSync(legacy);
    }
    try {
      writeFileSync(legacy, String(process.pid), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if ((isErrnoException(error) ? error.code : undefined) === 'EEXIST')
        throw new Error('Workspace data is currently locked by another runtime.', { cause: error });
      throw error;
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      try {
        unlinkSync(legacy);
      } finally {
        db?.close();
      }
    };
  } catch (error) {
    db?.close();
    throw error;
  }
}
