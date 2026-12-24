/**
 * @file 创建人工终端的本机 PTY 进程。
 * @implementation 跨平台探测可用 shell、剔除运行时私有环境、兜底修复 macOS spawn-helper 权限，并封装 node-pty（含 Windows ConPTY）的读写与退出。
 * @updated 2026-12-23T21:55:00-08:00
 */
import { chmodSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '#shared/errors.js';
import { killProcessTree } from '#server/infra/platform/process.js';
import { resolveInteractiveShell } from '#server/infra/platform/shell.js';

export interface TerminalProcessExit {
  exitCode: number;
  signal: number | null;
}
export interface TerminalProcess {
  readonly pid: number;
  write(data: string | Buffer): void;
  resize(cols: number, rows: number): void;
  pause(): void;
  resume(): void;
  kill(signal: NodeJS.Signals): void;
  dispose(): void;
}
export interface TerminalSpawnOptions {
  cwd: string;
  cols: number;
  rows: number;
  onData(data: string): void;
  onExit(exit: TerminalProcessExit): void;
}
export type TerminalSpawner = (options: TerminalSpawnOptions) => TerminalProcess;
export interface TerminalProcessProvider {
  readonly shellName: string;
  prepare(): Promise<TerminalSpawner>;
}

const BLOCKED_ENV_KEYS = new Set([
  'SHUNT_CHATGPT_PLAN_ACCOUNTS_DIR',
  'NODE_OPTIONS',
  'NODE_PATH',
  'NODE_CHANNEL_FD',
  'NODE_CHANNEL_SERIALIZATION_MODE',
  'ELECTRON_RUN_AS_NODE',
  'ELECTRON_ENABLE_LOGGING',
  'ELECTRON_NO_ATTACH_CONSOLE',
]);

export function terminalEnvironment(
  source: NodeJS.ProcessEnv,
  runtimeBin?: string,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  const env: Record<string, string> = {};
  const pathDelimiter = platform === 'win32' ? ';' : ':';
  const winPathParts: string[] = [];

  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || key.startsWith('ATELIER_') || BLOCKED_ENV_KEYS.has(key)) continue;
    if (platform === 'win32' && key.toLowerCase() === 'path') {
      const segments = value.split(pathDelimiter);
      const trimmed =
        runtimeBin &&
        segments[0] !== undefined &&
        segments[0].toLowerCase() === runtimeBin.toLowerCase()
          ? segments.slice(1)
          : segments;
      for (const part of trimmed) {
        if (!part) continue;
        if (!winPathParts.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
          winPathParts.push(part);
        }
      }
      continue;
    }
    env[key] = value;
  }

  if (platform === 'win32') {
    if (winPathParts.length > 0) env.Path = winPathParts.join(pathDelimiter);
  } else if (runtimeBin && env.PATH?.split(pathDelimiter)[0] === runtimeBin) {
    env.PATH = env.PATH.split(pathDelimiter).slice(1).join(pathDelimiter);
  }

  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';
  env.TERM_PROGRAM = 'atelier';
  if (platform !== 'win32') {
    env.LANG ??= platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8';
  }
  return env;
}

let macosSpawnHelperChecked = false;

function ensureMacosSpawnHelperExecutable(): void {
  if (macosSpawnHelperChecked || process.platform !== 'darwin') return;
  macosSpawnHelperChecked = true;
  try {
    const require = createRequire(import.meta.url);
    const pkgDir = dirname(require.resolve('node-pty/package.json'));
    const helper = join(pkgDir, 'prebuilds', `darwin-${process.arch}`, 'spawn-helper');
    const info = statSync(helper);
    if (info.isFile() && (info.mode & 0o111) === 0) {
      chmodSync(helper, 0o755);
    }
  } catch {
    // Ignore when prebuild path differs or bundle is read-only.
  }
}

export function createTerminalProcessProvider(
  options: { shell?: string; environment?: NodeJS.ProcessEnv } = {},
): TerminalProcessProvider {
  const resolved = resolveInteractiveShell({
    preferredShell: options.shell,
    env: options.environment ?? process.env,
  });
  if (!resolved) throw new AppError('TERMINAL_UNAVAILABLE', '找不到可执行的本机 shell。', 403);
  const runtimeBin = join(fileURLToPath(new URL('../../../', import.meta.url)), 'bin');
  const env = terminalEnvironment(
    options.environment ?? process.env,
    dirname(process.execPath) === runtimeBin ? runtimeBin : undefined,
  );
  const spawnArgs = options.shell ? [] : [...resolved.args];
  let prepared: Promise<TerminalSpawner> | undefined;
  return {
    shellName: basename(resolved.shell),
    prepare: () =>
      (prepared ??= import('node-pty').then(({ spawn }) => {
        ensureMacosSpawnHelperExecutable();
        return (input) => {
          const isWin = process.platform === 'win32';
          const pty = spawn(resolved.shell, spawnArgs, {
            cwd: input.cwd,
            cols: input.cols,
            rows: input.rows,
            name: 'xterm-256color',
            env,
            encoding: 'utf8',
            handleFlowControl: false,
            ...(isWin ? { useConpty: true, conptyInheritCursor: false } : {}),
          });
          const output = pty.onData(input.onData);
          const exit = pty.onExit((value) =>
            input.onExit({
              exitCode: value.exitCode,
              signal: value.signal && value.signal > 0 ? value.signal : null,
            }),
          );
          return {
            pid: pty.pid,
            write: (data) => pty.write(data),
            resize: (cols, rows) => pty.resize(cols, rows),
            pause: () => {
              pty.pause();
            },
            resume: () => {
              pty.resume();
            },
            kill: (signal) => {
              if (isWin) {
                pty.kill();
                if (signal === 'SIGKILL') killProcessTree(pty.pid, 'SIGKILL');
              } else {
                pty.kill(signal);
              }
            },
            dispose: () => {
              output.dispose();
              exit.dispose();
            },
          };
        };
      })),
  };
}
