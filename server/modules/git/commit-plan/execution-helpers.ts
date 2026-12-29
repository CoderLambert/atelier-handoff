/**
 * @file 提供多提交计划执行期的底层 Git 索引读取、提交者身份检查、对象覆盖写入与错误码归一化辅助。
 * @implementation 封装安全文件读取、commit.gpgSign 拦截、hash-object/update-index/write-tree 覆盖管线与 durable fsync 参数。
 * @updated 2026-12-29T03:15:00-08:00
 */
import { createHash } from 'node:crypto';
import { gitOid } from '#shared/git/git-workbench.js';
import { AppError } from '#shared/errors.js';
import { fingerprint } from '#server/infra/attachments/files.js';
import { MAX_COMMIT_JOURNAL_INDEX_BYTES } from '../commit-journal.js';
import type { GitCommitPlanCompiledFile } from './compiler.js';
import { gitError, type LocalGit } from '../git-cli.js';
import { readHeadTarget, readRegularFileSafely } from '../git-safe-io.js';

export const stalePlanError = () =>
  gitError('PLAN_STALE', '提交计划对应的分支、索引或工作区已变化，请重新核对。');

export const durableGitFlags = ['-c', 'core.fsync=all', '-c', 'core.fsyncMethod=fsync'];
export const safeIndexFlags = [
  ...durableGitFlags,
  '-c',
  'core.splitIndex=false',
  '-c',
  'index.sparse=false',
];

export async function readSafeGitIndex(path: string): Promise<Buffer | null> {
  const result = await readRegularFileSafely(path, {
    maxBytes: MAX_COMMIT_JOURNAL_INDEX_BYTES,
  });
  if (result.status === 'ok') return result.bytes;
  if (result.status === 'missing') return null;
  if (result.status === 'changed' || result.reason === 'replaced') throw stalePlanError();
  if (result.reason === 'open')
    throw gitError('PLAN_INDEX_UNSAFE', 'Git 索引不是可安全读取的普通文件。');
  throw gitError('PLAN_INDEX_UNSAFE', 'Git 索引不是受支持的普通文件。');
}

export async function readCommitHeadTarget(git: LocalGit) {
  return readHeadTarget(git);
}

export async function readCommitSettings(git: LocalGit) {
  const options = { userCommitConfig: true };
  const signing = await git.text(['config', '--type=bool', '--get', 'commit.gpgSign'], {
    ...options,
    allowExit: [1],
  });
  if (signing.trim() === 'true')
    throw gitError('COMMIT_SIGNING', '当前 Git 配置要求签名，请使用本机 Git 提交。');
  try {
    return await Promise.all(
      ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'].map((key) =>
        git.text(['-c', 'user.useConfigOnly=true', 'var', key], options).then((value) => {
          const identity = /^(\S[^\r\n]*?) <([^<>\s]+)> \d+ [+-]\d{4}\r?\n$/u.exec(value);
          if (!identity) throw gitError('COMMIT_IDENTITY', '请为本机 Git 配置提交者姓名和邮箱。');
          return identity[1] + ' <' + identity[2] + '>';
        }),
      ),
    );
  } catch (error) {
    if (error instanceof AppError && error.code === 'GIT_COMMAND_FAILED')
      throw gitError('COMMIT_IDENTITY', '请为本机 Git 配置提交者姓名和邮箱。');
    throw error;
  }
}

export async function applyCompiledOverlayToIndex(
  git: LocalGit,
  indexFile: string,
  files: readonly GitCommitPlanCompiledFile[],
  format: 'sha1' | 'sha256',
) {
  const zero = '0'.repeat(format === 'sha1' ? 40 : 64);
  // Remove first: a file-to-directory transition cannot safely be installed in path sort order.
  const removes: Buffer[] = [];
  const adds: Buffer[] = [];
  for (const file of files) {
    removes.push(Buffer.from('0 ' + zero + '\t' + file.path + '\0'));
    if (file.state.kind === 'missing') continue;
    const state = file.state;
    const bytes = Buffer.from(state.content, state.encoding === 'utf8' ? 'utf8' : 'base64');
    const expected = createHash(format)
      .update('blob ' + bytes.length + '\0')
      .update(bytes)
      .digest('hex');
    if (
      !['100644', '100755'].includes(state.mode) ||
      bytes.length !== state.size ||
      fingerprint(bytes) !== state.digest ||
      (state.oid !== null && expected !== state.oid)
    )
      throw gitError('PLAN_INVALID', '编译后的文件内容或模式无效。');
    const oid = gitOid.parse(
      (
        await git.text([...durableGitFlags, 'hash-object', '-w', '--no-filters', '--stdin'], {
          input: bytes,
        })
      ).trim(),
    );
    if (oid !== expected) throw gitError('PLAN_INVALID', 'Git 对象与冻结文件内容不一致。');
    adds.push(Buffer.from(state.mode + ' ' + oid + '\t' + file.path + '\0'));
  }
  if (files.length)
    await git.run([...safeIndexFlags, 'update-index', '-z', '--index-info'], {
      indexFile,
      input: Buffer.concat([...removes, ...adds]),
    });
  return gitOid.parse((await git.text([...safeIndexFlags, 'write-tree'], { indexFile })).trim());
}

export function normalizeCommitPlanFailureReason(error: unknown) {
  if (error instanceof AppError) return error.code;
  if (error instanceof Error && error.name === 'AbortError') return 'GIT_PLAN_CANCELLED';
  return 'GIT_PLAN_EXECUTION_FAILED';
}
