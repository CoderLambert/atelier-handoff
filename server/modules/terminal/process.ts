/**
 * @file 创建人工终端的本机 PTY 进程。
 * @implementation 跨平台探测可用 shell、剔除运行时与宿主终端复用器及 npm_config_* 环境变量、为插件 PTY 提供严格环境变量白名单、兜底修复 macOS spawn-helper 权限，并封装 node-pty（含 Windows ConPTY）的读写与退出。
 * @updated 2026-12-29T12:15:00+08:00
 */
import { chmodSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '#shared/errors.js';
import { isInheritedNpmConfigEnvKey } from '#shared/security/npm-env.js';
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
export interface TerminalProcessLaunchOverride {
  readonly shell: string;
  readonly args?: readonly string[];
}
export type TerminalSpawner = (options: TerminalSpawnOptions) => TerminalProcess;
export interface TerminalProcessProvider {
  readonly shellName: string;
  prepare(override?: TerminalProcessLaunchOverride): Promise<TerminalSpawner>;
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
  'TMUX',
  'TMUX_PANE',
  'TMUX_PLUGIN_MANAGER_PATH',
  'STY',
  'TERM_PROGRAM_VERSION',
]);

const BLOCKED_ENV_PREFIXES = ['ATELIER_', 'HERDR', 'ZELLIJ'] as const;

const PLUGIN_ALLOWED_POSIX_ENV_KEYS = new Set([
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'TERM',
  'COLORTERM',
  'LANG',
  'TMPDIR',
  'TMP',
  'TEMP',
  'TZ',
  'XDG_CONFIG_HOME',
  'XDG_CACHE_HOME',
  'XDG_DATA_HOME',
  'XDG_RUNTIME_DIR',
]);

const PLUGIN_ALLOWED_WIN32_ENV_KEYS = new Set([
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'PATHEXT',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMDATA',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'COMMONPROGRAMFILES',
  'OS',
  'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE',
  'USERNAME',
  'TEMP',
  'TMP',
  'LANG',
  'TZ',
]);

function isBlockedEnvKey(key: string): boolean {
  if (BLOCKED_ENV_KEYS.has(key)) return true;
  if (isInheritedNpmConfigEnvKey(key)) return true;
  return BLOCKED_ENV_PREFIXES.some((prefix) => key.startsWith(prefix));
}

const PLUGIN_ALLOWED_LOCALE_ENV_KEYS = new Set([
  'LC_ALL',
  'LC_CTYPE',
  'LC_COLLATE',
  'LC_MESSAGES',
  'LC_MONETARY',
  'LC_NUMERIC',
  'LC_TIME',
  'LC_PAPER',
  'LC_NAME',
  'LC_ADDRESS',
  'LC_TELEPHONE',
  'LC_MEASUREMENT',
  'LC_IDENTIFICATION',
]);

function isPluginAllowedEnvKey(key: string, platform: NodeJS.Platform): boolean {
  if (platform === 'win32') {
    const upper = key.toUpperCase();
    return PLUGIN_ALLOWED_LOCALE_ENV_KEYS.has(upper) || PLUGIN_ALLOWED_WIN32_ENV_KEYS.has(upper);
  }
  return PLUGIN_ALLOWED_LOCALE_ENV_KEYS.has(key) || PLUGIN_ALLOWED_POSIX_ENV_KEYS.has(key);
}

function buildFilteredTerminalEnvironment(
  source: NodeJS.ProcessEnv,
  shouldIncludeKey: (key: string) => boolean,
  runtimeBin?: string,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  const env: Record<string, string> = {};
  const pathDelimiter = platform === 'win32' ? ';' : ':';
  const winPathParts: string[] = [];

  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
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
    if (!shouldIncludeKey(key)) continue;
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

export function terminalEnvironment(
  source: NodeJS.ProcessEnv,
  runtimeBin?: string,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  return buildFilteredTerminalEnvironment(
    source,
    (key) => !isBlockedEnvKey(key),
    runtimeBin,
    platform,
  );
}

export function pluginTerminalEnvironment(
  source: NodeJS.ProcessEnv,
  runtimeBin?: string,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  return buildFilteredTerminalEnvironment(
    source,
    (key) => isPluginAllowedEnvKey(key, platform),
    runtimeBin,
    platform,
  );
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
  options: {
    shell?: string;
    environment?: NodeJS.ProcessEnv;
    envMode?: 'default' | 'plugin';
  } = {},
): TerminalProcessProvider {
  const rawEnv = options.environment ?? process.env;
  const resolved = resolveInteractiveShell({
    preferredShell: options.shell,
    env: rawEnv,
  });
  if (!resolved) throw new AppError('TERMINAL_UNAVAILABLE', '找不到可执行的本机 shell。', 403);
  const runtimeBin = join(fileURLToPath(new URL('../../../', import.meta.url)), 'bin');
  const buildEnv = options.envMode === 'plugin' ? pluginTerminalEnvironment : terminalEnvironment;
  const env = buildEnv(rawEnv, dirname(process.execPath) === runtimeBin ? runtimeBin : undefined);
  const defaultArgs = options.shell ? [] : [...resolved.args];
  let ptyModule: Promise<typeof import('node-pty')> | undefined;

  const loadPty = () =>
    (ptyModule ??= import('node-pty').then((mod) => {
      ensureMacosSpawnHelperExecutable();
      return mod;
    }));

  const buildSpawner =
    (
      spawn: (typeof import('node-pty'))['spawn'],
      shell: string,
      args: readonly string[],
    ): TerminalSpawner =>
    (input) => {
      const isWin = process.platform === 'win32';
      const pty = spawn(shell, [...args], {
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

  return {
    shellName: basename(resolved.shell),
    prepare: (override) =>
      loadPty().then(({ spawn }) =>
        buildSpawner(spawn, override?.shell ?? resolved.shell, override?.args ?? defaultArgs),
      ),
  };
}
