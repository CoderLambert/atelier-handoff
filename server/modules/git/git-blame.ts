/**
 * @file 提供单行 Git Blame（--porcelain）只读查询与解析器。
 * @implementation 复用 LocalGit 受限执行环境与 resolveProjectPath 路径护栏，支持识别未提交行与未跟踪文件，面向编辑器 Inline Git Blame 行尾弱提示。
 * @updated 2026-12-21T06:58:00-08:00
 */
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import type { LocalGit } from './git-cli.js';

export interface GitLineBlame {
  readonly oid: string;
  readonly shortOid: string;
  readonly author: string;
  readonly authorTimeMs: number;
  readonly summary: string;
  readonly uncommitted: boolean;
}

const ZERO_OID = '0000000000000000000000000000000000000000';
const OID_HEADER_REGEX = /^([0-9a-f]{40})\s+\d+\s+\d+/u;

export function parseGitBlamePorcelain(output: string): GitLineBlame | null {
  const trimmed = output.trim();
  if (!trimmed) return null;

  const lines = output.split(/\r?\n/u);
  const headerMatch = OID_HEADER_REGEX.exec(lines[0] ?? '');
  if (!headerMatch || !headerMatch[1]) return null;

  const oid = headerMatch[1];
  const uncommitted = oid === ZERO_OID;
  let author = '';
  let authorTimeSec = 0;
  let summary = '';

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (line.startsWith('\t')) break;
    if (line.startsWith('author ')) {
      author = line.slice('author '.length).trim();
    } else if (line.startsWith('author-time ')) {
      const parsed = Number.parseInt(line.slice('author-time '.length).trim(), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        authorTimeSec = parsed;
      }
    } else if (line.startsWith('summary ')) {
      summary = line.slice('summary '.length).trim();
    }
  }

  return {
    oid,
    shortOid: oid.slice(0, 7),
    author: author || (uncommitted ? 'Not Committed Yet' : 'Unknown'),
    authorTimeMs: authorTimeSec * 1000,
    summary,
    uncommitted,
  };
}

export async function readGitLineBlame(
  git: LocalGit,
  relativePath: string,
  line: number,
  signal?: AbortSignal,
): Promise<GitLineBlame | null> {
  if (!Number.isInteger(line) || line < 1) return null;
  // Enforce project root boundary (rejects .., symlinks, and sensitive paths).
  await resolveProjectPath(git.root, relativePath);

  const raw = await git.run(
    ['blame', '--porcelain', '-L', `${line},${line}`, '--', relativePath],
    {
      signal,
      allowExit: [128],
      maxBuffer: 256 * 1024,
    },
  );
  // Use non-fatal UTF-8 decoding so a single non-UTF-8 source line never breaks blame with 409.
  const output = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(raw);
  return parseGitBlamePorcelain(output);
}
