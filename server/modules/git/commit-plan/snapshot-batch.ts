/**
 * @file 为 commit-plan 快照采集提供单次请求局部的批量 check-attr 与 cat-file 读取辅助。
 * @implementation 按 500 路径分批执行 check-attr --stdin -z，并用短命 cat-file --batch-check / --batch 取代逐对象子进程；所有输出均做严格协议与长度核对。
 * @updated 2026-12-28T23:36:00-08:00
 */
import { gitError, type LocalGit } from '../git-cli.js';
import { MAX_SNAPSHOT_METADATA, type GitCommitPlanFile } from './snapshot-schema.js';

const MAX_CHECK_ATTR_BATCH = 500;
const SNAPSHOT_ATTR_NAMES = ['filter', 'text', 'eol', 'working-tree-encoding', 'diff'] as const;
const BATCH_CHECK_LINE = /^([a-f0-9]{40}|[a-f0-9]{64}) ([a-z]+) (\d+)$/u;
const BATCH_BLOB_HEADER = /^([a-f0-9]{40}|[a-f0-9]{64}) blob (\d+)$/u;

export type BatchedBlobMeta = { readonly type: string; readonly size: number } | 'missing';

export async function readBatchedGitAttributes(
  git: LocalGit,
  paths: readonly string[],
  signal?: AbortSignal,
): Promise<Map<string, GitCommitPlanFile['attributes']>> {
  const result = new Map<string, GitCommitPlanFile['attributes']>();
  for (const path of paths) {
    result.set(path, []);
  }
  if (paths.length === 0) return result;

  for (let offset = 0; offset < paths.length; offset += MAX_CHECK_ATTR_BATCH) {
    const chunk = paths.slice(offset, offset + MAX_CHECK_ATTR_BATCH);
    const stdin = Buffer.from(chunk.join('\0') + '\0');
    const [indexRaw, worktreeRaw] = await Promise.all([
      git.text(['check-attr', '--cached', '-z', '--stdin', ...SNAPSHOT_ATTR_NAMES], {
        signal,
        input: stdin,
        maxBuffer: MAX_SNAPSHOT_METADATA,
      }),
      git.text(['check-attr', '-z', '--stdin', ...SNAPSHOT_ATTR_NAMES], {
        signal,
        input: stdin,
        maxBuffer: MAX_SNAPSHOT_METADATA,
      }),
    ]);

    const parseChunk = (raw: string, source: 'index' | 'worktree') => {
      const values = raw.split('\0');
      const expectedTokens = chunk.length * SNAPSHOT_ATTR_NAMES.length * 3;
      if (values.pop() !== '' || values.length !== expectedTokens) {
        throw gitError('OUTPUT_INVALID', '无法识别 Git 文件属性。');
      }
      for (let p = 0; p < chunk.length; p++) {
        const expectedPath = chunk[p];
        const bucket = expectedPath !== undefined ? result.get(expectedPath) : undefined;
        if (expectedPath === undefined || !bucket) {
          throw gitError('OUTPUT_INVALID', '无法识别 Git 文件属性。');
        }
        for (let a = 0; a < SNAPSHOT_ATTR_NAMES.length; a++) {
          const base = (p * SNAPSHOT_ATTR_NAMES.length + a) * 3;
          const actualPath = values[base];
          const name = values[base + 1];
          const value = values[base + 2];
          if (actualPath !== expectedPath || name === undefined || value === undefined) {
            throw gitError('OUTPUT_INVALID', '无法识别 Git 文件属性。');
          }
          bucket.push({ source, name, value });
        }
      }
    };

    // Preserve exact index-then-worktree attribute ordering per file.
    parseChunk(indexRaw, 'index');
    parseChunk(worktreeRaw, 'worktree');
  }
  return result;
}

export async function readBatchedBlobMetadata(
  git: LocalGit,
  oids: readonly string[],
  signal?: AbortSignal,
): Promise<Map<string, BatchedBlobMeta>> {
  const uniqueOids = Array.from(new Set(oids));
  const result = new Map<string, BatchedBlobMeta>();
  if (uniqueOids.length === 0) return result;

  const raw = await git.text(['cat-file', '--batch-check'], {
    signal,
    input: Buffer.from(uniqueOids.join('\n') + '\n'),
    maxBuffer: MAX_SNAPSHOT_METADATA,
  });
  const lines = raw.split('\n');
  if (lines.pop() !== '' || lines.length !== uniqueOids.length) {
    throw gitError('OUTPUT_INVALID', '无法识别 Git 对象大小。');
  }
  for (let i = 0; i < uniqueOids.length; i++) {
    const requested = uniqueOids[i];
    const line = lines[i];
    if (requested === undefined || line === undefined) {
      throw gitError('OUTPUT_INVALID', '无法识别 Git 对象大小。');
    }
    if (line === requested + ' missing') {
      result.set(requested, 'missing');
      continue;
    }
    const match = BATCH_CHECK_LINE.exec(line);
    const size = match?.[3] !== undefined ? Number(match[3]) : Number.NaN;
    if (!match || match[1] !== requested || !match[2] || !Number.isSafeInteger(size) || size < 0) {
      throw gitError('OUTPUT_INVALID', '无法识别 Git 对象大小。');
    }
    result.set(requested, { type: match[2], size });
  }
  return result;
}

export async function readBatchedBlobBytes(
  git: LocalGit,
  oids: readonly string[],
  expectedSizes: ReadonlyMap<string, number>,
  maxTotalBytes: number,
  signal?: AbortSignal,
): Promise<Map<string, Buffer>> {
  const uniqueOids = Array.from(new Set(oids));
  const result = new Map<string, Buffer>();
  if (uniqueOids.length === 0) return result;

  const maxBuffer = maxTotalBytes + uniqueOids.length * 128 + 1024;
  const raw = await git.run(['cat-file', '--batch'], {
    signal,
    input: Buffer.from(uniqueOids.join('\n') + '\n'),
    maxBuffer,
  });

  let pos = 0;
  for (const requested of uniqueOids) {
    const nl = raw.indexOf(0x0a, pos);
    if (nl === -1) throw gitError('OUTPUT_INVALID', '无法识别 Git 对象内容。');
    const header = raw.subarray(pos, nl).toString('utf8');
    const match = BATCH_BLOB_HEADER.exec(header);
    const size = match?.[2] !== undefined ? Number(match[2]) : Number.NaN;
    const expected = expectedSizes.get(requested);
    if (
      !match ||
      match[1] !== requested ||
      !Number.isSafeInteger(size) ||
      size < 0 ||
      (expected !== undefined && expected !== size)
    ) {
      throw gitError('PLAN_STALE', '工作树在规划快照期间发生变化，请重新读取。');
    }
    const bodyStart = nl + 1;
    const bodyEnd = bodyStart + size;
    if (bodyEnd >= raw.length || raw[bodyEnd] !== 0x0a) {
      throw gitError('OUTPUT_INVALID', '无法识别 Git 对象内容。');
    }
    result.set(requested, Buffer.from(raw.subarray(bodyStart, bodyEnd)));
    pos = bodyEnd + 1;
  }
  if (pos !== raw.length) {
    throw gitError('OUTPUT_INVALID', '无法识别 Git 对象内容。');
  }
  return result;
}
