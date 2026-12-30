/**
 * @file 构造单文件统一 Hunk 补丁并执行 Hunk 级暂存、取消暂存与丢弃。
 * @implementation 校验共享契约与单文件补丁头（白名单头行、精确 Hunk 行计数、禁止重命名/模式/二进制与跨路径补丁），通过 git apply --unidiff-zero 与标准输入安全应用。
 * @updated 2026-12-29T20:55:00-06:00
 */
import { gitHunkApplyRequest, type GitHunkApplyRequest } from '#shared/git/git-workbench.js';
import { gitError, type LocalGit } from './git-cli.js';

export interface GitHunkPatchInput {
  readonly oldStart: number;
  readonly oldLines: number;
  readonly newStart: number;
  readonly newLines: number;
  readonly lines: readonly string[];
}

export function buildUnifiedHunkPatch(filePath: string, hunk: GitHunkPatchInput): string {
  const header = [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`,
  ];
  return [...header, ...hunk.lines].join('\n') + '\n';
}

function invalidPatch(message: string) {
  return gitError('INVALID_PATCH', message, 400);
}

function normalizeHeaderPath(raw: string, prefix: 'a/' | 'b/'): string {
  const withoutTimestamp = raw.split('\t')[0]?.trim() ?? '';
  if (withoutTimestamp === '/dev/null') return '/dev/null';
  if (withoutTimestamp.startsWith(prefix)) return withoutTimestamp.slice(prefix.length);
  return withoutTimestamp;
}

const NO_NEWLINE_SENTINEL = '\\ No newline at end of file';

function verifySingleFilePatch(patch: string, expectedPath: string): void {
  const lines = patch.split(/\r?\n/u);
  const oldPaths: string[] = [];
  const newPaths: string[] = [];
  let diffHeaderCount = 0;
  let hunkCount = 0;
  let inHunk = false;
  let oldRemaining = 0;
  let newRemaining = 0;

  for (const line of lines) {
    if (inHunk) {
      if (line.startsWith('+')) {
        newRemaining -= 1;
      } else if (line.startsWith('-')) {
        oldRemaining -= 1;
      } else if (line.startsWith(' ')) {
        oldRemaining -= 1;
        newRemaining -= 1;
      } else if (line === NO_NEWLINE_SENTINEL) {
        // Valid EOF no-newline metadata line inside a hunk.
      } else {
        throw invalidPatch('补丁正文包含无效的差异行。');
      }
      if (oldRemaining < 0 || newRemaining < 0) {
        throw invalidPatch('补丁 Hunk 正文行数超出头部声明。');
      }
      if (oldRemaining === 0 && newRemaining === 0) {
        inHunk = false;
      }
      continue;
    }

    if (line === '') {
      // Allow trailing blank lines after splitting on '\n'.
      continue;
    }
    if (line === NO_NEWLINE_SENTINEL && hunkCount > 0) {
      // Trailing EOF no-newline sentinel immediately following the last line of a hunk.
      continue;
    }
    if (line.startsWith('diff --git ')) {
      diffHeaderCount += 1;
      if (diffHeaderCount > 1 || hunkCount > 0) {
        throw invalidPatch('补丁仅允许包含单个文件的改动。');
      }
      const expectedDiffHeader = `diff --git a/${expectedPath} b/${expectedPath}`;
      if (line !== expectedDiffHeader) {
        throw invalidPatch('补丁 diff 头路径与目标文件不匹配。');
      }
      continue;
    }
    if (line.startsWith('--- ')) {
      if (hunkCount > 0) {
        throw invalidPatch('补丁仅允许包含单个文件的改动。');
      }
      oldPaths.push(normalizeHeaderPath(line.slice(4), 'a/'));
      continue;
    }
    if (line.startsWith('+++ ')) {
      if (hunkCount > 0) {
        throw invalidPatch('补丁仅允许包含单个文件的改动。');
      }
      newPaths.push(normalizeHeaderPath(line.slice(4), 'b/'));
      continue;
    }
    if (line.startsWith('@@ ')) {
      const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u.exec(line);
      if (!match) {
        throw invalidPatch('补丁 Hunk 头格式无效。');
      }
      hunkCount += 1;
      oldRemaining = match[2] !== undefined ? Number.parseInt(match[2], 10) : 1;
      newRemaining = match[4] !== undefined ? Number.parseInt(match[4], 10) : 1;
      inHunk = oldRemaining > 0 || newRemaining > 0;
      continue;
    }

    throw invalidPatch('补丁包含不允许的头部或元数据指令。');
  }

  if (inHunk || oldRemaining !== 0 || newRemaining !== 0) {
    throw invalidPatch('补丁 Hunk 正文行数与头部声明不匹配。');
  }
  if (oldPaths.length !== 1 || newPaths.length !== 1 || hunkCount < 1) {
    throw invalidPatch('补丁必须仅针对单个文件且至少包含一个 Hunk。');
  }
  const oldPath = oldPaths[0] ?? '';
  const newPath = newPaths[0] ?? '';
  const validOld = oldPath === '/dev/null' || oldPath === expectedPath;
  const validNew = newPath === '/dev/null' || newPath === expectedPath;
  if (!validOld || !validNew || (oldPath === '/dev/null' && newPath === '/dev/null')) {
    throw invalidPatch('补丁头路径与目标文件不匹配。');
  }
}

export async function applyGitHunk(
  git: LocalGit,
  req: GitHunkApplyRequest,
): Promise<{ updated: true }> {
  const parsed = gitHunkApplyRequest.parse(req);
  verifySingleFilePatch(parsed.patch, parsed.path);

  const normalizedPatch = parsed.patch.endsWith('\n') ? parsed.patch : parsed.patch + '\n';
  const args =
    parsed.action === 'stage'
      ? ['apply', '--cached', '--unidiff-zero', '-']
      : parsed.action === 'unstage'
        ? ['apply', '--cached', '--reverse', '--unidiff-zero', '-']
        : ['apply', '--reverse', '--unidiff-zero', '-'];

  await git.run(args, { input: Buffer.from(normalizedPatch, 'utf8') });
  return { updated: true as const };
}
