/**
 * @file 提供带 SHA-256 并发校验与原子替换语义的 Git 冲突文件安全写回服务。
 * @implementation 校验共享请求契约、UTF-8 字节上限与工作树内真实路径（拒绝路径穿越与符号链接），暂存前拒绝未解决的冲突标记，使用 O_NOFOLLOW 安全读取核对摘要后写入同目录临时文件并原子 rename，按需执行 git add。
 * @updated 2026-12-29T21:50:00-06:00
 */
import { createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath, rename, unlink } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { parseConflictDocument } from '#shared/git/conflict-parser.js';
import {
  gitConflictWriteReceipt,
  gitConflictWriteRequest,
  type GitConflictWriteReceipt,
  type GitConflictWriteRequest,
} from '#shared/git/git-workbench.js';
import { gitError, type LocalGit } from './git-cli.js';
import { errnoIs, readRegularFileSafely } from './git-safe-io.js';

const MAX_CONFLICT_FILE_BYTES = 5_000_000;
const TEMP_WRITE_FLAGS =
  constants.O_WRONLY |
  constants.O_CREAT |
  constants.O_EXCL |
  (typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0);

const sha256Hex = (data: Buffer) => createHash('sha256').update(data).digest('hex');

function isInsideRoot(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

async function resolveSafeWorktreeFile(gitRoot: string, relPath: string): Promise<string> {
  const canonicalRoot = await realpath(gitRoot);
  const candidate = resolve(canonicalRoot, relPath);
  if (!isInsideRoot(canonicalRoot, candidate)) {
    throw gitError('UNSAFE_PATH', '冲突文件路径超出工作树范围。', 400);
  }

  let stat;
  try {
    stat = await lstat(candidate);
  } catch (error) {
    if (errnoIs(error, 'ENOENT')) {
      throw gitError('FILE_MISSING', '冲突文件不存在或无法访问。', 404);
    }
    throw gitError('UNSAFE_PATH', '冲突文件路径无法安全访问。', 400);
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw gitError('UNSAFE_PATH', '不支持写回符号链接或非常规文件。', 400);
  }

  const realParent = await realpath(dirname(candidate));
  if (realParent !== canonicalRoot && !isInsideRoot(canonicalRoot, realParent)) {
    throw gitError('UNSAFE_PATH', '冲突文件父目录超出工作树范围。', 400);
  }
  const canonicalTarget = join(realParent, basename(candidate));
  const realTarget = await realpath(canonicalTarget);
  if (!isInsideRoot(canonicalRoot, realTarget)) {
    throw gitError('UNSAFE_PATH', '冲突文件真实路径超出工作树范围。', 400);
  }
  return canonicalTarget;
}

export async function writeGitConflictResolution(
  git: LocalGit,
  req: GitConflictWriteRequest,
): Promise<GitConflictWriteReceipt> {
  const parsed = gitConflictWriteRequest.parse(req);
  if (Buffer.byteLength(parsed.content, 'utf8') > MAX_CONFLICT_FILE_BYTES) {
    throw gitError('FILE_TOO_LARGE', '冲突文件内容超过 5 MB 字节上限。', 413);
  }
  if (parsed.stageAfterWrite && parseConflictDocument(parsed.content).hasConflicts) {
    throw gitError('CONFLICT_MARKERS_REMAIN', '文件中仍存在未解决的冲突标记，无法暂存。', 409);
  }
  const targetPath = await resolveSafeWorktreeFile(git.root, parsed.path);

  const current = await readRegularFileSafely(targetPath, {
    maxBytes: MAX_CONFLICT_FILE_BYTES,
    requireSingleLink: true,
    verifyPathInode: true,
    preStat: true,
  });
  if (current.status === 'missing') {
    throw gitError('FILE_MISSING', '冲突文件不存在或无法访问。', 404);
  }
  if (current.status !== 'ok') {
    throw gitError('UNSAFE_PATH', '冲突文件当前状态不安全，请刷新后重试。', 400);
  }

  const currentSha256 = sha256Hex(current.bytes);
  if (currentSha256 !== parsed.expectedSha256) {
    throw gitError('CONFLICT_STALE', '文件在编辑期间已发生变化，请刷新后重试。', 409);
  }

  const nextBytes = Buffer.from(parsed.content, 'utf8');
  const nextSha256 = sha256Hex(nextBytes);
  const tempPath = join(
    dirname(targetPath),
    `.${basename(targetPath)}.${process.pid}.${randomBytes(8).toString('hex')}.atelier-tmp`,
  );

  let tempCreated = false;
  try {
    const mode = Number(current.stat.mode & 0o777n) || 0o644;
    const handle = await open(tempPath, TEMP_WRITE_FLAGS, mode);
    tempCreated = true;
    try {
      await handle.writeFile(nextBytes);
    } finally {
      await handle.close();
    }
    await rename(tempPath, targetPath);
    tempCreated = false;
  } finally {
    if (tempCreated) {
      await unlink(tempPath).catch(() => {});
    }
  }

  if (parsed.stageAfterWrite) {
    await git.run(['add', '--', parsed.path]);
  }

  return gitConflictWriteReceipt.parse({
    updated: true,
    staged: Boolean(parsed.stageAfterWrite),
    sha256: nextSha256,
  });
}
