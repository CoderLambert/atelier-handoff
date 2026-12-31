/**
 * @file 计算已授权项目的依赖环境版本。
 * @implementation 核实实际工作目录，限量读取普通清单和锁文件，按平台、项目依赖、安装目录状态和运行时版本约束生成摘要。
 * @updated 2027-01-01T01:56:00+08:00
 */
import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { readRegularFileNoFollow } from '#server/infra/platform/fs-safe.js';
import type { RecoveryEvidence } from '#shared/memory/experience.js';
import { z } from 'zod';

async function optionalState(path: string, directory = false) {
  try {
    if (!directory)
      return (await readRegularFileNoFollow(path, { maxBytes: 16 * 1024 })).toString('base64');
    const stat = await lstat(path, { bigint: true });
    if (!stat.isDirectory()) throw Error('Unexpected dependency directory');
    return String(stat.mtimeNs) + ':' + String(stat.ctimeNs);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}
const locks = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', yarn: 'yarn.lock' };
export async function environmentVersion(root: string, manager: RecoveryEvidence['manager']) {
  if ((await realpath(root)) !== resolve(root)) throw Error('Workspace changed');
  const manifest = await readRegularFileNoFollow(join(root, 'package.json'), {
    maxBytes: 256 * 1024,
  });
  z.record(z.string(), z.unknown()).parse(JSON.parse(manifest.toString('utf8')));
  const lock = await readRegularFileNoFollow(join(root, locks[manager]), {
    maxBytes: 4 * 1024 * 1024,
  });
  const pins = await Promise.all(
    ['.node-version', '.nvmrc', '.tool-versions'].map((file) => optionalState(join(root, file))),
  );
  const installed = await optionalState(join(root, 'node_modules'), true);
  if (!lock.length || (await realpath(root)) !== resolve(root))
    throw Error('Missing dependency state');
  return createHash('sha256')
    .update(
      JSON.stringify([
        process.platform,
        process.arch,
        process.versions.node,
        pins,
        installed,
        manager,
        manifest.length,
      ]),
    )
    .update(manifest)
    .update(lock)
    .digest('hex');
}
