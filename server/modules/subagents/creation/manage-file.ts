/**
 * @file 执行已固定目录中的原生角色文件读取和原子替换。
 * @implementation 有界读取并核对 inode、内容版本和链接数；提交前同步复核目标与暂存文件。
 * @updated 2027-01-02T13:00:00+08:00
 */
import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import {
  constants,
  fstatSync,
  lstatSync,
  readSync,
  renameSync,
  unlinkSync,
  type BigIntStats,
} from 'node:fs';
import { open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fingerprint } from '#server/infra/attachments/path-policy.js';
import { openReadOnly } from '#server/infra/platform/fs-safe.js';
import { subagentMarkdownLimit } from '#shared/subagents/manage.js';
import { closeQuietly } from '#shared/utils/async.js';
import type { Directory } from '../file-loader.js';
import { conflict, identity } from './destination.js';

function fileVersion(info: BigIntStats) {
  if (!info.isFile() || info.nlink !== 1n || info.size > BigInt(subagentMarkdownLimit))
    throw conflict();
  return `${identity(info)}:${info.ctimeNs}:${info.mtimeNs}:${info.size}`;
}

export function editVersion(
  binding: string,
  directories: readonly Directory[],
  info: BigIntStats,
  markdown: string,
) {
  return fingerprint(
    JSON.stringify([
      binding,
      directories.map((dir) => identity(dir.info)),
      fileVersion(info),
      fingerprint(markdown),
    ]),
  );
}

function readBytes(fd: number, size: number) {
  const bytes = Buffer.alloc(size + 1);
  let used = 0;
  while (used < bytes.length) {
    const count = readSync(fd, bytes, used, bytes.length - used, used);
    if (!count) break;
    used += count;
  }
  if (used !== size) throw conflict();
  return bytes.subarray(0, used);
}

export async function withRoleFile(
  target: string,
  visit: (file: { markdown: string; info: BigIntStats; verify: () => void }) => Promise<void>,
) {
  const initial = lstatSync(target, { bigint: true });
  const expected = fileVersion(initial);
  const handle = await openReadOnly(target);
  try {
    const verify = () => {
      if (
        expected !== fileVersion(fstatSync(handle.fd, { bigint: true })) ||
        expected !== fileVersion(lstatSync(target, { bigint: true }))
      )
        throw conflict();
    };
    verify();
    const bytes = readBytes(handle.fd, Number(initial.size));
    verify();
    if (!isUtf8(bytes)) throw conflict();
    await visit({ markdown: bytes.toString('utf8'), info: initial, verify });
  } finally {
    await closeQuietly(handle);
  }
}

export async function replaceRoleFile(
  target: string,
  markdown: string,
  mode: bigint,
  guard: () => void,
  committed: (info: BigIntStats) => void,
) {
  const staged = join(dirname(target), `.atelier-subagent-${randomUUID()}.tmp`);
  const bytes = Buffer.from(markdown);
  if (bytes.length > subagentMarkdownLimit || bytes.toString('utf8') !== markdown) throw conflict();
  const handle = await open(
    staged,
    constants.O_RDWR | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o600,
  );
  let replaced = false;
  try {
    await handle.writeFile(bytes);
    await handle.chmod(Number(mode & 0o777n));
    await handle.sync();
    guard();
    const info = fstatSync(handle.fd, { bigint: true });
    if (
      fileVersion(info) !== fileVersion(lstatSync(staged, { bigint: true })) ||
      !readBytes(handle.fd, bytes.length).equals(bytes) ||
      fileVersion(info) !== fileVersion(fstatSync(handle.fd, { bigint: true }))
    )
      throw conflict();
    // No asynchronous gap between the final fence and the namespace operation.
    guard();
    renameSync(staged, target);
    replaced = true;
    committed(fstatSync(handle.fd, { bigint: true }));
  } finally {
    try {
      if (!replaced) {
        const entry = lstatSync(staged, { bigint: true, throwIfNoEntry: false });
        const held = fstatSync(handle.fd, { bigint: true });
        if (entry?.dev === held.dev && entry.ino === held.ino) unlinkSync(staged);
      }
    } finally {
      await closeQuietly(handle);
    }
  }
}
