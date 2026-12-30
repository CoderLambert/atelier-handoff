/**
 * @file 异步采集 Git 变更文件列表，供受影响 E2E 测试筛选器使用。
 * @implementation 使用异步 execFile('git') 配合 --no-renames -z 完整保留新增、修改、删除与重命名双端路径；本地模式叠加暂存区、工作区与未跟踪文件，基线或 merge-base 不可达时显式返回降级全量信号。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const MAX_GIT_BUFFER_BYTES = 16 * 1024 * 1024;

export interface CollectChangedFilesOptions {
  readonly repoRoot: string;
  readonly baseRef: string;
  readonly ci: boolean;
}

export interface CollectChangedFilesResult {
  readonly baseRef: string;
  readonly changedFiles: readonly string[];
  readonly degradedToAll: boolean;
  readonly reason?: string;
}

function normalizePosixPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

function parseNullDelimitedPaths(stdout: string): string[] {
  if (!stdout) {
    return [];
  }
  return stdout
    .split('\0')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map(normalizePosixPath);
}

async function runGit(repoRoot: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', [...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: MAX_GIT_BUFFER_BYTES,
    windowsHide: true,
  });
  return stdout;
}

async function canResolveMergeBase(repoRoot: string, baseRef: string): Promise<boolean> {
  try {
    await runGit(repoRoot, ['rev-parse', '--verify', '--quiet', `${baseRef}^{commit}`]);
    await runGit(repoRoot, ['merge-base', baseRef, 'HEAD']);
    return true;
  } catch {
    return false;
  }
}

export async function collectChangedFiles(
  options: CollectChangedFilesOptions,
): Promise<CollectChangedFilesResult> {
  const { repoRoot, baseRef, ci } = options;

  const hasMergeBase = await canResolveMergeBase(repoRoot, baseRef);
  if (!hasMergeBase) {
    return {
      baseRef,
      changedFiles: [],
      degradedToAll: true,
      reason: `Base ref "${baseRef}" or its merge-base with HEAD is unreachable; degrading to full suite.`,
    };
  }

  const changedSet = new Set<string>();
  const committedDiff = await runGit(repoRoot, [
    'diff',
    '--name-only',
    '--no-renames',
    '-z',
    `${baseRef}...HEAD`,
  ]);
  for (const file of parseNullDelimitedPaths(committedDiff)) {
    changedSet.add(file);
  }

  if (!ci) {
    const [stagedDiff, unstagedDiff, untracked] = await Promise.all([
      runGit(repoRoot, ['diff', '--name-only', '--no-renames', '-z', '--cached']),
      runGit(repoRoot, ['diff', '--name-only', '--no-renames', '-z']),
      runGit(repoRoot, ['ls-files', '--others', '--exclude-standard', '-z']),
    ]);
    for (const file of [
      ...parseNullDelimitedPaths(stagedDiff),
      ...parseNullDelimitedPaths(unstagedDiff),
      ...parseNullDelimitedPaths(untracked),
    ]) {
      changedSet.add(file);
    }
  }

  return {
    baseRef,
    changedFiles: [...changedSet].sort(),
    degradedToAll: false,
  };
}
