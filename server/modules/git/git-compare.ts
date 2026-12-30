/**
 * @file 提供分支聚合对比（base...head）的摘要、文件双版本内容与提交列表读取。
 * @implementation 复用 git-commit-summary 的两阶段 NUL 解析与 git-reader 日志解析，按 merge-base 与 rev-list 计算分叉统计，以二进制和字节上限保护读取双侧文本内容。
 * @updated 2026-12-29T20:40:00-06:00
 */
import {
  gitCompareFilePairResponse,
  gitCompareRequest,
  gitCompareSummary,
  gitHistorySchema,
  gitOid,
  gitPath,
  gitSafeRef,
  type GitCompareFilePairResponse,
  type GitCompareFileSummary,
  type GitCompareRequest,
  type GitCompareSummary,
  type GitHistory,
} from '#shared/git/git-workbench.js';
import { gitError, type LocalGit } from './git-cli.js';
import { parseRawNumstatZ } from './git-commit-summary.js';
import { gitDiffDisplayOptions, gitLogRecordFormat, parseGitLogRecords } from './git-reader.js';

const MAX_COMPARE_TEXT_BYTES = 2 * 1024 * 1024;
const ZERO_OID_PATTERN = /^0+$/u;
const BATCH_CHECK_PATTERN = /^([a-f0-9]{40}|[a-f0-9]{64}) ([a-z]+) (\d+)$/u;
const TREE_LONG_ENTRY_PATTERN = /^(\d{6}) ([a-z]+) ([a-f0-9]{40}|[a-f0-9]{64})\s+(\d+|-)$/u;

async function resolveCompareRefs(
  git: LocalGit,
  rawBaseRef: string,
  rawHeadRef: string,
  signal?: AbortSignal,
): Promise<{
  baseRef: string;
  headRef: string;
  baseOid: string;
  headOid: string;
  mergeBaseOid: string | null;
}> {
  const baseRef = gitSafeRef.parse(rawBaseRef);
  const headRef = gitSafeRef.parse(rawHeadRef);
  const [baseOid, headOid] = await Promise.all([
    git.oid(baseRef, signal),
    git.oid(headRef, signal),
  ]);
  if (!baseOid) throw gitError('REF_NOT_FOUND', `找不到基准引用：${baseRef}`, 404);
  if (!headOid) throw gitError('REF_NOT_FOUND', `找不到目标引用：${headRef}`, 404);
  const mergeBaseRaw = (
    await git.text(['merge-base', baseOid, headOid], { signal, allowExit: [1] })
  ).trim();
  const mergeBaseOid = gitOid.safeParse(mergeBaseRaw).data ?? null;
  return { baseRef, headRef, baseOid, headOid, mergeBaseOid };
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

const NUMSTAT_LINE_PATTERN = /^(-|\d+)\t(-|\d+)\t(.*)$/su;

function parseNumstatMap(
  raw: string,
): Map<string, { added: number | null; removed: number | null }> {
  const result = new Map<string, { added: number | null; removed: number | null }>();
  if (!raw) return result;
  const trimmed = raw.endsWith('\0') ? raw.slice(0, -1) : raw;
  if (!trimmed) return result;
  const tokens = trimmed.split('\0');
  let idx = 0;
  while (idx < tokens.length) {
    const token = tokens[idx++];
    if (token === undefined) break;
    const match = NUMSTAT_LINE_PATTERN.exec(token);
    if (!match || match[1] === undefined || match[2] === undefined || match[3] === undefined) {
      throw gitError('OUTPUT_INVALID', '无法识别 Git 行数统计记录。');
    }
    const binary = match[1] === '-' || match[2] === '-';
    const added = binary ? null : Number(match[1]);
    const removed = binary ? null : Number(match[2]);
    if (match[3] === '') {
      const previousPath = tokens[idx++];
      const path = tokens[idx++];
      if (previousPath === undefined || path === undefined) {
        throw gitError('OUTPUT_INVALID', '无法识别 Git 重命名统计路径。');
      }
      result.set(gitPath.parse(path), { added, removed });
    } else {
      result.set(gitPath.parse(match[3]), { added, removed });
    }
  }
  return result;
}

export async function readGitCompareSummary(
  git: LocalGit,
  req: GitCompareRequest,
  signal?: AbortSignal,
): Promise<GitCompareSummary> {
  const parsedReq = gitCompareRequest.parse(req);
  const { baseRef, headRef, baseOid, headOid, mergeBaseOid } = await resolveCompareRefs(
    git,
    parsedReq.baseRef,
    parsedReq.headRef,
    signal,
  );

  const countRaw = (
    await git.text(['rev-list', '--left-right', '--count', `${baseOid}...${headOid}`], { signal })
  ).trim();
  const countMatch = /^(\d+)\s+(\d+)$/u.exec(countRaw);
  const behind = countMatch?.[1] ? Number(countMatch[1]) : 0;
  const ahead = countMatch?.[2] ? Number(countMatch[2]) : 0;

  const diffRange = mergeBaseOid ? [mergeBaseOid, headOid] : [baseOid, headOid];
  const [raw, wsNumstatRaw] = await Promise.all([
    git.text(
      [
        'diff',
        '--raw',
        '--numstat',
        '--no-abbrev',
        '-z',
        '--find-renames',
        ...gitDiffDisplayOptions,
        ...diffRange,
        '--',
      ],
      { signal, maxBuffer: 16 * 1024 * 1024 },
    ),
    parsedReq.ignoreWhitespace
      ? git.text(
          [
            'diff',
            '--numstat',
            '-z',
            '--find-renames',
            '--ignore-all-space',
            ...gitDiffDisplayOptions,
            ...diffRange,
            '--',
          ],
          { signal, maxBuffer: 16 * 1024 * 1024 },
        )
      : Promise.resolve(undefined),
  ]);
  const parsed = parseRawNumstatZ(raw);
  const wsCounts = wsNumstatRaw !== undefined ? parseNumstatMap(wsNumstatRaw) : undefined;
  const blobOids: string[] = [];
  for (const item of parsed) {
    if (item.submodule) continue;
    const targetOid = item.status === 'D' ? item.oldOid : item.newOid;
    if (!ZERO_OID_PATTERN.test(targetOid)) blobOids.push(targetOid);
  }
  const sizes = await readBlobSizes(git, blobOids, signal);

  let totalAdded = 0;
  let totalRemoved = 0;
  const files: GitCompareFileSummary[] = parsed.map((item) => {
    const wsStat = wsCounts?.get(item.path);
    const added =
      wsCounts === undefined ? item.added : item.binary ? null : wsStat ? wsStat.added : 0;
    const removed =
      wsCounts === undefined ? item.removed : item.binary ? null : wsStat ? wsStat.removed : 0;
    if (added !== null) totalAdded += added;
    if (removed !== null) totalRemoved += removed;
    const targetOid = item.status === 'D' ? item.oldOid : item.newOid;
    const blobSize = item.submodule ? null : (sizes.get(targetOid) ?? null);
    return {
      path: item.path,
      ...(item.previousPath ? { previousPath: item.previousPath } : {}),
      status: item.status,
      oldMode: item.oldMode,
      newMode: item.newMode,
      added,
      removed,
      binary: item.binary,
      submodule: item.submodule,
      blobSize,
    };
  });

  return gitCompareSummary.parse({
    baseRef,
    headRef,
    baseOid,
    headOid,
    mergeBaseOid,
    ahead,
    behind,
    files,
    totalAdded,
    totalRemoved,
  });
}

interface RevisionFileState {
  readonly text: string;
  readonly binary: boolean;
  readonly truncated: boolean;
}

async function readRevisionFile(
  git: LocalGit,
  rev: string,
  path: string,
  signal?: AbortSignal,
): Promise<RevisionFileState> {
  const entries = await git.text(['ls-tree', '-l', '-z', rev, '--', path], {
    signal,
    allowExit: [128],
  });
  let blobOid: string | undefined;
  let size: number | undefined;
  let isBlob = false;
  for (const entry of entries.split('\0')) {
    const tab = entry.indexOf('\t');
    if (tab === -1 || entry.slice(tab + 1) !== path) continue;
    const match = TREE_LONG_ENTRY_PATTERN.exec(entry.slice(0, tab));
    if (!match) continue;
    if (match[2] !== 'blob') {
      return { text: '', binary: true, truncated: false };
    }
    const oid = gitOid.safeParse(match[3]).data;
    const parsedSize = match[4] === '-' ? undefined : Number(match[4]);
    if (oid && parsedSize !== undefined && Number.isSafeInteger(parsedSize) && parsedSize >= 0) {
      blobOid = oid;
      size = parsedSize;
      isBlob = true;
      break;
    }
  }
  if (!isBlob || !blobOid || size === undefined) {
    return { text: '', binary: false, truncated: false };
  }
  if (size > MAX_COMPARE_TEXT_BYTES) {
    return { text: '', binary: false, truncated: true };
  }
  const bytes = await git.run(['cat-file', 'blob', blobOid], {
    signal,
    maxBuffer: MAX_COMPARE_TEXT_BYTES + 1024,
  });
  if (bytes.includes(0)) {
    return { text: '', binary: true, truncated: false };
  }
  try {
    return {
      text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
      binary: false,
      truncated: false,
    };
  } catch {
    return { text: '', binary: true, truncated: false };
  }
}

export async function readGitCompareFilePair(
  git: LocalGit,
  params: { baseRef: string; headRef: string; path: string; previousPath?: string },
  signal?: AbortSignal,
): Promise<GitCompareFilePairResponse> {
  const path = gitPath.parse(params.path);
  const originalPath = params.previousPath ? gitPath.parse(params.previousPath) : path;
  const { baseOid, headOid, mergeBaseOid } = await resolveCompareRefs(
    git,
    params.baseRef,
    params.headRef,
    signal,
  );
  const baseRev = mergeBaseOid ?? baseOid;
  const [original, modified] = await Promise.all([
    readRevisionFile(git, baseRev, originalPath, signal),
    readRevisionFile(git, headOid, path, signal),
  ]);
  const binary = original.binary || modified.binary;
  const truncated = original.truncated || modified.truncated;
  return gitCompareFilePairResponse.parse({
    originalText: binary ? '' : original.text,
    modifiedText: binary ? '' : modified.text,
    binary,
    ...(truncated ? { truncated: true } : {}),
  });
}

export async function readGitCompareCommits(
  git: LocalGit,
  params: { baseRef: string; headRef: string; limit?: number; offset?: number },
  signal?: AbortSignal,
): Promise<GitHistory> {
  const { baseOid, headOid } = await resolveCompareRefs(
    git,
    params.baseRef,
    params.headRef,
    signal,
  );
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 25)));
  const offset = Math.max(0, Math.trunc(params.offset ?? 0));
  const raw = await git.text(
    [
      'log',
      gitLogRecordFormat,
      '-z',
      `--max-count=${limit + 1}`,
      `--skip=${offset}`,
      `${baseOid}..${headOid}`,
      '--',
    ],
    { signal },
  );
  const parsed = parseGitLogRecords(raw);
  return gitHistorySchema.parse({
    items: parsed.slice(0, limit),
    nextOffset: parsed.length > limit ? offset + limit : null,
  });
}
