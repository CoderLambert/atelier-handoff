/**
 * @file 跨平台桌面 GUI 最小化 PATH 兜底工具链目录列表（零业务模块依赖）。
 * @implementation 位于 server/infra/platform 层，供 server/modules/lsp/toolchain-paths.ts 与 server/modules/editor-extensions/resolver.ts 共同消费，彻底避免模块间循环依赖。
 * @updated 2026-12-22T20:40:00-08:00
 */
import { homedir } from 'node:os';
import { join } from 'node:path';

function pushUnique(target: string[], seen: Set<string>, dir: string | undefined): void {
  if (!dir || seen.has(dir)) return;
  seen.add(dir);
  target.push(dir);
}

export function appendDesktopToolchainDirs(
  target: string[],
  seen: Set<string>,
  options: {
    readonly homeDir?: string;
    readonly platform?: NodeJS.Platform;
    readonly includeSystemDefaultDirs?: boolean;
  },
): void {
  const home = options.homeDir ?? homedir();
  const platform = options.platform ?? process.platform;
  const includeSystemDefaultDirs = options.includeSystemDefaultDirs ?? true;

  if (home) {
    pushUnique(target, seen, join(home, '.local', 'bin'));
    pushUnique(target, seen, join(home, '.cargo', 'bin'));
    pushUnique(target, seen, join(home, 'go', 'bin'));
    pushUnique(target, seen, join(home, '.volta', 'bin'));
    pushUnique(target, seen, join(home, '.pub-cache', 'bin'));
    if (platform !== 'win32') {
      pushUnique(target, seen, join(home, '.local', 'share', 'mise', 'shims'));
      pushUnique(target, seen, join(home, '.asdf', 'shims'));
      pushUnique(target, seen, join(home, '.nix-profile', 'bin'));
      pushUnique(target, seen, join(home, '.opam', 'default', 'bin'));
      pushUnique(target, seen, join(home, '.ghcup', 'bin'));
      pushUnique(target, seen, join(home, '.rbenv', 'shims'));
    }
  }

  if (!includeSystemDefaultDirs) return;

  if (platform === 'darwin') {
    pushUnique(target, seen, '/opt/homebrew/bin');
    pushUnique(target, seen, '/usr/local/bin');
    pushUnique(target, seen, '/nix/var/nix/profiles/default/bin');
  } else if (platform === 'linux') {
    pushUnique(target, seen, '/usr/local/bin');
    pushUnique(target, seen, '/nix/var/nix/profiles/default/bin');
  }
}

export function resolveSystemPathToolchainDirs(options?: {
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
  readonly platform?: NodeJS.Platform;
  readonly includeSystemDefaultDirs?: boolean;
}): string[] {
  const env = options?.env ?? process.env;
  const platform = options?.platform ?? process.platform;
  const sep = platform === 'win32' ? ';' : ':';
  const raw = env.PATH ?? env.Path ?? '';
  const dirs: string[] = [];
  const seen = new Set<string>();
  for (const dir of raw.split(sep).filter(Boolean)) {
    pushUnique(dirs, seen, dir);
  }
  appendDesktopToolchainDirs(dirs, seen, {
    ...(options?.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
    platform,
    includeSystemDefaultDirs: options?.includeSystemDefaultDirs ?? options?.env === undefined,
  });
  return dirs;
}

export interface SafeSpawnSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly windowsVerbatimArguments?: boolean;
}

const WIN_CMD_META = /[&|<>^%!()]/gu;

function quoteWindowsCmdArg(arg: string): string {
  const escaped = arg.replace(/"/gu, '""').replace(WIN_CMD_META, '^$&');
  return `"${escaped}"`;
}

export function buildSafeSpawnCommand(
  command: string,
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
  comSpec: string = process.env.ComSpec || 'cmd.exe',
): SafeSpawnSpec {
  const isWinBatch = platform === 'win32' && /\.(?:cmd|bat)$/iu.test(command);
  if (!isWinBatch) {
    return { command, args: [...args] };
  }
  const quotedLine = [quoteWindowsCmdArg(command), ...args.map(quoteWindowsCmdArg)].join(' ');
  return {
    command: comSpec,
    args: ['/d', '/s', '/c', `"${quotedLine}"`],
    windowsVerbatimArguments: true,
  };
}
