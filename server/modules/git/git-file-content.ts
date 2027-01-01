/**
 * @file 读取 Git 文件版本的普通对象与文本内容。
 * @implementation 按字面路径解析普通文件的索引或提交对象，按调用方预算限制 blob 读取，文本入口另行执行 UTF-8 校验。
 * @updated 2026-12-31T22:35:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { gitOid, type GitWorkingFileSource } from '#shared/git/git-workbench.js';
import {
  MAX_TEXT,
  readProjectText,
  sensitiveProjectPath,
} from '#server/infra/attachments/files.js';
import type { LocalGit } from './git-cli.js';

const INDEX_ENTRY_PATTERN = /^100(?:644|755) ([a-f0-9]{40}|[a-f0-9]{64}) 0$/u;
const TREE_LONG_ENTRY_PATTERN = /^100(?:644|755) blob ([a-f0-9]{40}|[a-f0-9]{64})\s+(\d+)$/u;

export async function readGitFileContent(
  git: LocalGit,
  path: string,
  source: GitWorkingFileSource | { oid: string; parent: boolean },
  signal?: AbortSignal,
) {
  if (source === 'worktree') return { text: await readProjectText(git.root, path) };

  const bytes = await readGitBlob(git, path, source, MAX_TEXT, signal);
  if (bytes.includes(0)) throw new AppError('BINARY_FILE', '该文件是二进制文件。', 415);
  try {
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    throw new AppError('UNSUPPORTED_ENCODING', '该文件不是 UTF-8 文本。', 415);
  }
}

export async function readGitBlob(
  git: LocalGit,
  path: string,
  source: Exclude<GitWorkingFileSource, 'worktree'> | { oid: string; parent: boolean },
  limit: number,
  signal?: AbortSignal,
) {
  if (sensitiveProjectPath(path)) throw new AppError('PATH_DENIED', '无法打开受保护的文件。', 403);
  const options = { signal };
  const fromIndex = source === 'index';
  let blob: string | undefined;
  let size: number | undefined;

  if (fromIndex) {
    const entries = await git.text(
      ['--literal-pathspecs', 'ls-files', '--stage', '-z', '--', path],
      options,
    );
    for (const entry of entries.split('\0')) {
      const tab = entry.indexOf('\t');
      if (tab === -1 || entry.slice(tab + 1) !== path) continue;
      const match = INDEX_ENTRY_PATTERN.exec(entry.slice(0, tab));
      const oid = gitOid.safeParse(match?.[1]);
      if (oid.success) {
        blob = oid.data;
        break;
      }
    }
    if (!blob) throw new AppError('FILE_UNAVAILABLE', '此版本没有可预览的普通文件。', 404);
    size = Number((await git.text(['cat-file', '-s', blob], options)).trim());
  } else {
    const ref = typeof source === 'object' ? source.oid + (source.parent ? '^1' : '') : 'HEAD';
    const entries = await git.text(
      ['--literal-pathspecs', 'ls-tree', '-l', '-z', ref, '--', path],
      {
        signal,
        allowExit: [128],
      },
    );
    for (const entry of entries.split('\0')) {
      const tab = entry.indexOf('\t');
      if (tab === -1 || entry.slice(tab + 1) !== path) continue;
      const match = TREE_LONG_ENTRY_PATTERN.exec(entry.slice(0, tab));
      const oid = gitOid.safeParse(match?.[1]);
      if (oid.success && match?.[2] !== undefined) {
        blob = oid.data;
        size = Number(match[2]);
        break;
      }
    }
    if (!blob || size === undefined)
      throw new AppError('FILE_UNAVAILABLE', '此版本没有可预览的普通文件。', 404);
  }

  if (!Number.isSafeInteger(size) || size < 0 || size > limit)
    throw new AppError('FILE_TOO_LARGE', '文件超过预览大小限制。', 413, false, {
      actual: size,
      limit,
    });
  return git.run(['cat-file', 'blob', blob], { signal, maxBuffer: limit });
}
