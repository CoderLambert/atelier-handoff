/**
 * @file 固定项目原生角色目录并复核宿主写入边界。
 * @implementation 使用无链接目录描述符、所有者与路径身份校验，排除个人配置和未授权根。
 * @updated 2027-01-02T13:00:00+08:00
 */
import { fstatSync, lstatSync, readlinkSync, realpathSync, type BigIntStats } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { authorizeRoot, isSensitiveCredentialName } from '#server/infra/attachments/path-policy.js';
import { isPathInside } from '#server/infra/platform/path.js';
import { AppError } from '#shared/errors.js';
import { hasErrorCode } from '#shared/utils/async.js';
import { withRootDirectory, type Directory } from '../file-loader.js';

export const conflict = () =>
  new AppError('SUBAGENT_CONFLICT', '项目目录或目标已变化，请重新预览。', 409);
export const components = ['.claude', 'agents'];

function checkOwner(info: BigIntStats) {
  if (info.uid !== BigInt(process.geteuid?.() ?? -1) || (info.mode & 0o022n) !== 0n)
    throw conflict();
}
export function identity(info: BigIntStats) {
  checkOwner(info);
  return `${info.dev}:${info.ino}:${info.birthtimeNs}`;
}

// Resolve the existing prefix, not just the full path: agents may not exist yet.
// A dangling symlink is not a missing component we can safely append verbatim.
function prospectivePath(path: string) {
  const missing: string[] = [];
  let current = path;
  for (;;) {
    try {
      return join(realpathSync.native(current), ...missing.reverse());
    } catch (error) {
      if (!hasErrorCode(error, 'ENOENT') || lstatSync(current, { throwIfNoEntry: false }))
        throw conflict();
      const parent = dirname(current);
      if (parent === current) throw conflict();
      missing.push(basename(current));
      current = parent;
    }
  }
}

export function checkPersonalOverlap(target: string) {
  const overlaps = (path: string) => isPathInside(path, target) || isPathInside(target, path);
  const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  // The agents child can itself be a symlink, independently of the discovery override.
  for (const path of [config, join(config, 'agents'), process.env.ATELIER_USER_CLAUDE_AGENTS_DIR]) {
    if (path && (overlaps(path) || overlaps(prospectivePath(path)))) throw conflict();
  }
}

export async function withProject(root: string, visit: (dir: Directory) => Promise<void>) {
  if (
    process.platform !== 'linux' ||
    (process.arch !== 'x64' && process.arch !== 'arm64') ||
    root.split('/').some(isSensitiveCredentialName) ||
    isPathInside(root, homedir()) ||
    (await authorizeRoot(root)) !== root
  )
    throw conflict();
  checkPersonalOverlap(join(root, ...components));
  await withRootDirectory(root, false, visit);
}

export function directoryFd(dir: Directory) {
  const match = /^\/proc\/self\/fd\/(\d+)$/.exec(dir.access);
  if (!match) throw conflict();
  return Number(match[1]); // withDirectory keeps this descriptor open throughout stage.
}

// An open fd pins an inode, not its location. Check each pinned directory after
// the last callback, without yielding before mkdir or starting ln. This is not
// atomic with linkat against another process that can rename the directory.
export function verifyPinned(directories: readonly Directory[]) {
  for (const dir of directories) {
    const expected = identity(dir.info);
    if (
      identity(fstatSync(directoryFd(dir), { bigint: true })) !== expected ||
      identity(lstatSync(dir.absolute, { bigint: true })) !== expected ||
      readlinkSync(dir.access) !== dir.absolute
    )
      throw conflict();
  }
}
