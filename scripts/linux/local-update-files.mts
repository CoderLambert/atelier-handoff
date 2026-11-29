/**
 * @file 在私有目录写入更新状态并验证候选发行文件。
 * @implementation 校验清单字节、权限及目录完整性；通过同目录 rename 发布状态和菜单入口。
 * @updated 2026-11-29T18:10:00+08:00
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { z } from 'zod';

export async function digest(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export async function statIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  }
}

export async function privateDirectory(path: string) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const info = await lstat(path);
  if (!info.isDirectory() || info.mode & 0o077 || info.uid !== process.getuid?.())
    throw new Error(`Expected a private directory owned by this user: ${path}`);
}

async function replace(path: string, prepare: (tmp: string) => Promise<void>) {
  const tmp = join(dirname(path), `.${basename(path)}.${randomUUID()}`);
  try {
    await prepare(tmp);
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

export function writeState(path: string, value: unknown) {
  return replace(path, (tmp) =>
    writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx', mode: 0o600, flush: true }),
  );
}

export function switchRelease(path: string, target: string) {
  return replace(path, (tmp) => symlink(target, tmp));
}

const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const inventoryFile = 'resources/resource-inventory.json';
const inventorySchema = z.object({
  schemaVersion: z.literal(1),
  platform: z.literal('linux-x64-glibc'),
  files: z.array(
    z.object({
      path: z
        .string()
        .refine((name) =>
          name.split('/').every((part) => Boolean(part) && part !== '..' && part !== '.'),
        ),
      bytes: z.int().nonnegative(),
      mode: z.string().regex(/^[0-7]{3}$/u),
      sha256: sha,
    }),
  ),
});
export const candidateSchema = z.strictObject({
  source: sha,
  inventory: sha,
  schemaVersion: z.int().min(1),
});
export type Candidate = z.infer<typeof candidateSchema>;

export async function readJson(path: string): Promise<unknown> {
  const info = await lstat(path);
  if (!info.isFile() || info.size > 8_000_000) throw new Error(`Invalid metadata file: ${path}`);
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

export async function verifyCandidate(root: string, expected?: string) {
  const manifest = join(root, inventoryFile);
  const inventory = inventorySchema.parse(await readJson(manifest));
  const hash = await digest(manifest);
  if (expected && expected !== hash)
    throw new Error('Candidate inventory changed after acceptance.');
  const files = new Map(inventory.files.map((item) => [item.path, item]));
  if (
    files.size !== inventory.files.length ||
    !files.has('atelier') ||
    !files.has('resources/runtime/server/main.js') ||
    files.has(inventoryFile)
  )
    throw new Error('Invalid candidate file list.');
  async function verify(directory: string, relative: string) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await verify(path, name);
      else if (!entry.isFile()) throw new Error(`Unexpected candidate entry: ${name}`);
      else if (name !== inventoryFile) {
        const file = files.get(name);
        const stat = await lstat(path);
        if (
          !file ||
          !stat.isFile() ||
          file.bytes !== stat.size ||
          (stat.mode & 0o777).toString(8) !== file.mode ||
          file.sha256 !== (await digest(path))
        )
          throw new Error(`Candidate file does not match its inventory: ${name}`);
        files.delete(name);
      }
    }
  }
  if ((await realpath(root)) !== root) throw new Error('Candidate is not a real directory.');
  await verify(root, '');
  if (files.size) throw new Error('Candidate is incomplete.');
  return hash;
}
