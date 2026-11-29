/**
 * @file 核对用户级桌面更新的进程状态和数据库备份。
 * @implementation 通过 profile 私有 socket 申请正常退出，以只读连接保存和复核一致性快照。
 * @updated 2026-11-29T18:15:00+08:00
 */
import { chmod, lstat, readFile, readlink, realpath } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import {
  localUpdateReply,
  localUpdateSocketName,
  type LocalUpdateReply,
} from '../../shared/desktop-local-update.js';
import { localUpdateRequest } from '../../shared/desktop-local-update.js';
import { statIfPresent } from './local-update-files.mjs';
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
