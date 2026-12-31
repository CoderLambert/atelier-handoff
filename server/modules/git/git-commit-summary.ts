/**
 * @file 读取提交的文件变更摘要元数据与按需单文件 Diff。
 * @implementation 使用两阶段 parseRawNumstatZ 解析 --raw --numstat -z 协议，结合短命 cat-file --batch-check 补充 blobSize，并按需拉取单文件 patch，忽略空白时复用 Git 原生 -w。
 * @updated 2027-01-01T01:00:00+08:00
 */
import {
  gitCommitDetailSummarySchema,
  gitCommitFileStatusSchema,
  gitPath,
  type GitCommitDetailSummary,
  type GitCommitFileStatus,
  type GitCommitFileSummary,
  type GitDiff,
} from '#shared/git/git-workbench.js';
import { gitError, type LocalGit } from './git-cli.js';
import { gitDiffDisplayOptions, readableDiff } from './git-reader.js';

const RAW_HEADER_PATTERN =
  /^:(\d{6}) (\d{6}) ([a-f0-9]{40}|[a-f0-9]{64}) ([a-f0-9]{40}|[a-f0-9]{64}) ([AMDRCTUXB])(?:\d+)?$/u;
const NUMSTAT_LINE_PATTERN = /^(-|\d+)\t(-|\d+)\t(.*)$/su;
const ZERO_OID_PATTERN = /^0+$/u;
const BATCH_CHECK_PATTERN = /^([a-f0-9]{40}|[a-f0-9]{64}) ([a-z]+) (\d+)$/u;

export interface ParsedCommitFileRecord {
  readonly path: string;
  readonly previousPath?: string;
  readonly status: GitCommitFileStatus;
  readonly oldMode: string;
  readonly newMode: string;
  readonly oldOid: string;
  readonly newOid: string;
  readonly added: number | null;
  readonly removed: number | null;
  readonly binary: boolean;
  readonly submodule: boolean;
}

let attrSourceSupportPromise: Promise<boolean> | undefined;

function supportsAttrSource(git: LocalGit): Promise<boolean> {
  if (!attrSourceSupportPromise) {
    attrSourceSupportPromise = git
      .text(['--version'])
      .then((out) => {
        const match = /git version (\d+)\.(\d+)/u.exec(out);
        if (!match) return false;
        const major = Number(match[1]);
        const minor = Number(match[2]);
        return major > 2 || (major === 2 && minor >= 40);
      })
      .catch(() => {
        attrSourceSupportPromise = undefined;
        return false;
      });
  }
  return attrSourceSupportPromise;
}

/**
 * 两阶段解析 `git show --format= --raw --numstat --no-abbrev -z -M` 输出：
 * 阶段一按 `:` 前缀读取 `--raw` 记录，阶段二读取 `--numstat` 记录并做严格长度与路径对齐校验。
 */
export function parseRawNumstatZ(raw: string): ParsedCommitFileRecord[] {
  if (!raw) return [];
  const trimmed = raw.endsWith('\0') ? raw.slice(0, -1) : raw;
  if (!trimmed) return [];
  const tokens = trimmed.split('\0');

  interface RawEntry {
    oldMode: string;
    newMode: string;
    oldOid: string;
    newOid: string;
    status: GitCommitFileStatus;
    path: string;
    previousPath?: string;
  }
  interface NumstatEntry {
    path: string;
    previousPath?: string;
    added: number | null;
    removed: number | null;
    binary: boolean;
  }

  const rawEntries: RawEntry[] = [];
  let idx = 0;
  while (idx < tokens.length) {
    const token = tokens[idx];
    if (token === undefined || !token.startsWith(':')) break;
    idx += 1;
    const match = RAW_HEADER_PATTERN.exec(token);
    if (!match) throw gitError('OUTPUT_INVALID', '无法识别 Git 提交原始摘要记录。');
    const oldMode = match[1];
    const newMode = match[2];
    const oldOid = match[3];
    const newOid = match[4];
    const status = gitCommitFileStatusSchema.parse(match[5]);
    if (!oldMode || !newMode || !oldOid || !newOid) {
      throw gitError('OUTPUT_INVALID', '无法识别 Git 提交原始摘要记录。');
    }
    if (status === 'R' || status === 'C') {
      const previousPath = tokens[idx++];
      const path = tokens[idx++];
      if (previousPath === undefined || path === undefined) {
        throw gitError('OUTPUT_INVALID', '无法识别 Git 重命名路径记录。');
      }
      rawEntries.push({
        oldMode,
        newMode,
        oldOid,
        newOid,
        status,
        path: gitPath.parse(path),
        previousPath: gitPath.parse(previousPath),
      });
    } else {
      const path = tokens[idx++];
      if (path === undefined) {
        throw gitError('OUTPUT_INVALID', '无法识别 Git 文件路径记录。');
      }
      rawEntries.push({
        oldMode,
        newMode,
        oldOid,
        newOid,
        status,
        path: gitPath.parse(path),
      });
    }
  }

  const numstatEntries: NumstatEntry[] = [];
  while (idx < tokens.length) {
    const token = tokens[idx++];
    if (token === undefined) break;
    const match = NUMSTAT_LINE_PATTERN.exec(token);
    if (!match) throw gitError('OUTPUT_INVALID', '无法识别 Git 行数统计记录。');
    const addedRaw = match[1];
    const removedRaw = match[2];
    const rest = match[3];
    if (addedRaw === undefined || removedRaw === undefined || rest === undefined) {
      throw gitError('OUTPUT_INVALID', '无法识别 Git 行数统计记录。');
    }
    const binary = addedRaw === '-' || removedRaw === '-';
    const added = binary ? null : Number(addedRaw);
    const removed = binary ? null : Number(removedRaw);
    if (!binary && (!Number.isSafeInteger(added) || !Number.isSafeInteger(removed))) {
      throw gitError('OUTPUT_INVALID', '无法识别 Git 行数统计数值。');
    }
    if (rest === '') {
      const previousPath = tokens[idx++];
      const path = tokens[idx++];
      if (previousPath === undefined || path === undefined) {
        throw gitError('OUTPUT_INVALID', '无法识别 Git 重命名统计路径。');
      }
      numstatEntries.push({
        path: gitPath.parse(path),
        previousPath: gitPath.parse(previousPath),
        added,
        removed,
        binary,
      });
    } else {
      numstatEntries.push({
        path: gitPath.parse(rest),
        added,
        removed,
        binary,
      });
    }
  }

  if (rawEntries.length !== numstatEntries.length) {
    throw gitError('OUTPUT_INVALID', 'Git 提交摘要与行数统计条数不一致。');
  }

  const results: ParsedCommitFileRecord[] = [];
  for (let i = 0; i < rawEntries.length; i++) {
    const rawEntry = rawEntries[i];
    const statEntry = numstatEntries[i];
    if (
      !rawEntry ||
      !statEntry ||
      rawEntry.path !== statEntry.path ||
      rawEntry.previousPath !== statEntry.previousPath
    ) {
      throw gitError('OUTPUT_INVALID', 'Git 提交摘要与行数统计路径不匹配。');
    }
    results.push({
      path: rawEntry.path,
      ...(rawEntry.previousPath ? { previousPath: rawEntry.previousPath } : {}),
      status: rawEntry.status,
      oldMode: rawEntry.oldMode,
      newMode: rawEntry.newMode,
      oldOid: rawEntry.oldOid,
      newOid: rawEntry.newOid,
      added: statEntry.added,
      removed: statEntry.removed,
      binary: statEntry.binary,
      submodule: rawEntry.newMode === '160000' || rawEntry.oldMode === '160000',
    });
  }
  return results;
}

async function readBlobSizes(
  git: LocalGit,
  oids: readonly string[],
  signal?: AbortSignal,
): Promise<Map<string, number>> {
  const unique = Array.from(new Set(oids.filter((oid) => !ZERO_OID_PATTERN.test(oid))));
  const sizes = new Map<string, number>();
  if (unique.length === 0) return sizes;

  const raw = await git.text(['cat-file', '--batch-check'], {
    signal,
    input: Buffer.from(unique.join('\n') + '\n'),
    maxBuffer: 8 * 1024 * 1024,
  });
  for (const line of raw.split('\n')) {
    if (!line) continue;
    const match = BATCH_CHECK_PATTERN.exec(line);
    if (!match || match[2] !== 'blob' || !match[1] || !match[3]) continue;
    const size = Number(match[3]);
    if (Number.isSafeInteger(size) && size >= 0) {
      sizes.set(match[1], size);
    }
  }
  return sizes;
}

export async function readCommitDetailSummary(
  git: LocalGit,
  oid: string,
  signal?: AbortSignal,
): Promise<GitCommitDetailSummary> {
  if ((await git.oid(oid, signal)) !== oid) throw gitError('BASE_MISSING', '本机提交不可用。', 404);
  const useAttrSource = await supportsAttrSource(git);
  const raw = await git.text(
    [
      ...(useAttrSource ? [`--attr-source=${oid}`] : []),
      'show',
      '--format=',
      '--diff-merges=first-parent',
      '--raw',
      '--numstat',
      '--no-abbrev',
      '-z',
      '-M',
      ...gitDiffDisplayOptions,
      oid,
      '--',
    ],
    { signal, maxBuffer: 16 * 1024 * 1024 },
  );
  const parsed = parseRawNumstatZ(raw);
  const blobOids: string[] = [];
  for (const item of parsed) {
    if (item.submodule) continue;
    const targetOid = item.status === 'D' ? item.oldOid : item.newOid;
    if (!ZERO_OID_PATTERN.test(targetOid)) blobOids.push(targetOid);
  }
  const sizes = await readBlobSizes(git, blobOids, signal);

  let totalAdded = 0;
  let totalRemoved = 0;
  const files: GitCommitFileSummary[] = parsed.map((item) => {
    if (item.added !== null) totalAdded += item.added;
    if (item.removed !== null) totalRemoved += item.removed;
    const targetOid = item.status === 'D' ? item.oldOid : item.newOid;
    const blobSize = item.submodule ? null : (sizes.get(targetOid) ?? null);
    return {
      path: item.path,
      ...(item.previousPath ? { previousPath: item.previousPath } : {}),
      status: item.status,
      oldMode: item.oldMode,
      newMode: item.newMode,
      added: item.added,
      removed: item.removed,
      binary: item.binary,
      submodule: item.submodule,
      blobSize,
    };
  });

  return gitCommitDetailSummarySchema.parse({
    oid,
    files,
    totalAdded,
    totalRemoved,
  });
}

export async function readCommitFileDiff(
  git: LocalGit,
  oid: string,
  path: string,
  previousPath?: string,
  signal?: AbortSignal,
  ignoreWhitespace = false,
): Promise<GitDiff> {
  if ((await git.oid(oid, signal)) !== oid) throw gitError('BASE_MISSING', '本机提交不可用。', 404);
  const useAttrSource = await supportsAttrSource(git);
  const text = await git.text(
    [
      ...(useAttrSource ? [`--attr-source=${oid}`] : []),
      'show',
      '--format=',
      '--diff-merges=first-parent',
      ...gitDiffDisplayOptions,
      ...(ignoreWhitespace ? ['-w'] : []),
      '-M',
      oid,
      '--',
      ...(previousPath ? [previousPath] : []),
      path,
    ],
    { signal },
  );
  return readableDiff(text);
}
