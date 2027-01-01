/**
 * @file 固定操作员显式选择的原生扩展项目与专用目录。
 * @implementation 拒绝个人配置、路径别名、重叠和可被其他用户写入的目录。每次使用前重验设备和 inode。
 * @updated 2027-01-01T20:25:00+08:00
 */
import { realpathSync, statSync, lstatSync } from 'node:fs';
import { hasErrorCode } from '#shared/utils/async.js';
import { isAbsolute, join, sep } from 'node:path';

function identity(path: string) {
  if (!isAbsolute(path) || path === sep || realpathSync(path) !== path)
    throw new Error('unsupported_profile');
  const s = statSync(path, { bigint: true });
  if (!s.isDirectory() || Number(s.uid) !== process.getuid?.() || (s.mode & 0o022n) !== 0n)
    throw new Error('unsupported_profile');
  return [String(s.dev), String(s.ino)];
}
function overlaps(a: string, b: string) {
  return a === b || a.startsWith(b + sep) || b.startsWith(a + sep);
}
function resolveOptional(path: string) {
  try {
    return realpathSync(path);
  } catch (error) {
    if (!hasErrorCode(error, 'ENOENT')) throw error;
    return path;
  }
}
function rejectLinkedConfig(path: string) {
  try {
    if (lstatSync(path).isSymbolicLink()) throw new Error('unsupported_profile');
  } catch (error) {
    if (!hasErrorCode(error, 'ENOENT')) throw error;
  }
}
export function trustedProject(root: string, home: string, user: string, personal?: string) {
  const snapshot = () => {
    const profiles = [join(user, '.codex'), ...(personal ? [personal] : [])];
    if (
      root === user ||
      home === user ||
      overlaps(root, home) ||
      profiles.some((path) =>
        [path, resolveOptional(path)].some((dir) => overlaps(home, dir) || overlaps(root, dir)),
      )
    )
      throw new Error('unsupported_profile');
    const config = join(root, '.codex');
    rejectLinkedConfig(config);
    for (const dir of [home, config])
      for (const file of ['config.toml', 'hooks.json']) rejectLinkedConfig(join(dir, file));
    return JSON.stringify([root, identity(root), home, identity(home)]);
  };
  const key = snapshot();
  return {
    root,
    key,
    valid(cwd: string) {
      try {
        return cwd === root && snapshot() === key;
      } catch {
        return false;
      }
    },
  };
}
