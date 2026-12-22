/**
 * @file 跨平台 LSP 工具链可执行目录探测聚合器（兼容桌面 GUI 最小化 PATH）。
 * @implementation 按语言工具链策略（python/go/rust/jvm/c-cpp/node/system）有序拼接虚拟环境、用户工具目录与系统默认路径并去重。
 * @updated 2026-12-22T03:58:00-08:00
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { LspProbeStrategy } from '#shared/editor-extensions/index.js';
import { getPathDirs, getPythonProbeDirs, type LspProbeEnv } from './probe-helpers.js';

function pushUnique(target: string[], seen: Set<string>, dir: string | undefined): void {
  if (!dir) return;
  if (seen.has(dir)) return;
  seen.add(dir);
  target.push(dir);
}

function appendDesktopGuiDirs(
  target: string[],
  seen: Set<string>,
  home: string,
  platform: NodeJS.Platform,
  includeSystemDefaultDirs: boolean,
): void {
  if (home) {
    pushUnique(target, seen, join(home, '.local', 'bin'));
    if (platform !== 'win32') {
      pushUnique(target, seen, join(home, '.local', 'share', 'mise', 'shims'));
    }
    pushUnique(target, seen, join(home, '.volta', 'bin'));
  }

  if (!includeSystemDefaultDirs) return;

  if (platform === 'darwin') {
    pushUnique(target, seen, '/opt/homebrew/bin');
    pushUnique(target, seen, '/usr/local/bin');
  } else if (platform === 'linux') {
    pushUnique(target, seen, '/usr/local/bin');
  }
}

export function resolveToolchainProbeDirs(options: {
  readonly strategy: LspProbeStrategy;
  readonly root: string;
  readonly projectRoot: string;
  readonly probe?: LspProbeEnv;
}): string[] {
  const { strategy, root, projectRoot, probe } = options;
  const env = probe?.env ?? process.env;
  const home = probe?.homeDir ?? homedir();
  const platform = probe?.platform ?? process.platform;
  const sep = platform === 'win32' ? ';' : ':';
  const includeSystemDefaultDirs = probe?.includeSystemDefaultDirs ?? probe?.env === undefined;

  const dirs: string[] = [];
  const seen = new Set<string>();

  if (strategy === 'python') {
    for (const dir of getPythonProbeDirs(root, projectRoot, probe)) {
      pushUnique(dirs, seen, dir);
    }
    appendDesktopGuiDirs(dirs, seen, home, platform, includeSystemDefaultDirs);
    return dirs;
  }

  if (strategy === 'jvm' && env.JDTLS_HOME) {
    pushUnique(dirs, seen, join(env.JDTLS_HOME, 'bin'));
  }

  for (const dir of getPathDirs(probe)) {
    pushUnique(dirs, seen, dir);
  }

  if (strategy === 'go') {
    const rawGoPath = env.GOPATH ?? '';
    for (const entry of rawGoPath.split(sep).filter(Boolean)) {
      pushUnique(dirs, seen, join(entry, 'bin'));
    }
    if (home) {
      pushUnique(dirs, seen, join(home, 'go', 'bin'));
    }
  } else if (strategy === 'rust') {
    if (home) {
      pushUnique(dirs, seen, join(home, '.cargo', 'bin'));
    }
  } else if (strategy === 'c-cpp' && platform === 'darwin' && includeSystemDefaultDirs) {
    pushUnique(dirs, seen, '/opt/homebrew/opt/llvm/bin');
    pushUnique(dirs, seen, '/usr/local/opt/llvm/bin');
  }

  appendDesktopGuiDirs(dirs, seen, home, platform, includeSystemDefaultDirs);
  return dirs;
}
