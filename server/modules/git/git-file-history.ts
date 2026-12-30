/**
 * @file 读取单个文件的 --follow Git 提交历史（支持重命名追踪与分页）。
 * @implementation 复用 git-reader.ts 的 gitLogRecordFormat 与 parseGitLogRecords 解析 NUL 分隔记录，严格校验路径并钳制 limit/offset。
 * @updated 2026-12-29T21:15:00-06:00
 */
import {
  gitFileHistoryResponse,
  gitPath,
  type GitFileHistoryResponse,
} from '#shared/git/git-workbench.js';
import type { LocalGit } from './git-cli.js';
import { gitLogRecordFormat, parseGitLogRecords } from './git-reader.js';

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

export async function readGitFileHistory(
  git: LocalGit,
  params: { path: string; limit?: number; offset?: number },
  signal?: AbortSignal,
): Promise<GitFileHistoryResponse> {
  const path = gitPath.parse(params.path);
  const rawLimit = params.limit ?? DEFAULT_LIMIT;
  const limit = Number.isFinite(rawLimit)
    ? Math.min(MAX_LIMIT, Math.max(1, Math.trunc(rawLimit)))
    : DEFAULT_LIMIT;
  const rawOffset = params.offset ?? 0;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;

  const raw = await git.text(
    ['log', '--follow', gitLogRecordFormat, '-z', `--max-count=${offset + limit + 1}`, '--', path],
    { signal, allowExit: [128] },
  );

  const parsed = parseGitLogRecords(raw);
  const items = parsed.slice(offset, offset + limit);
  const nextOffset = parsed.length > offset + limit ? offset + limit : null;

  return gitFileHistoryResponse.parse({ path, items, nextOffset });
}
