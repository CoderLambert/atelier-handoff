/**
 * @file 实现基于 /usr/bin/sandbox-exec (Seatbelt SBPL) 的 macOS 受控命令沙盒后端。
 * @implementation 默认拒绝全部文件写与网络访问，通过 -D 参数注入规范化路径，并在规则末尾按最后匹配优先遮蔽敏感凭据与 Git 元数据。
 * @updated 2026-12-04T19:45:00+08:00
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import { canonicalPath } from '../path.js';
import {
  executeSandboxedProcess,
  type CommandSandboxProvider,
  type CommandSandboxRequest,
  type CommandSandboxResult,
  type MaskedPath,
  type SandboxCapabilities,
} from './types.js';

const SANDBOX_EXEC_PATH = '/usr/bin/sandbox-exec';
const DEFAULT_MACOS_EXTRA_READ_DIRS = ['/opt/homebrew', '/usr/local'] as const;

export interface SeatbeltProfileInput {
  readonly workspaceRoot: string;
  readonly tempDir: string;
  readonly nodeRootDir: string;
  readonly extraReadDirs?: readonly string[];
  readonly maskedPaths: readonly MaskedPath[];
  readonly brokerSocketPath?: string;
}

export interface SeatbeltProfileOutput {
  readonly profile: string;
  readonly params: Readonly<Record<string, string>>;
}

export function escapeSeatbeltLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function buildSeatbeltProfile(input: SeatbeltProfileInput): SeatbeltProfileOutput {
  const params: Record<string, string> = {
    WORKSPACE: input.workspaceRoot,
    TMPDIR: input.tempDir,
    NODE_ROOT: input.nodeRootDir,
  };
  if (input.brokerSocketPath) {
    params.BROKER_SOCK = input.brokerSocketPath;
  }

  const lines: string[] = [
    '(version 1)',
    '(deny default)',
    '(deny network*)',
    '(allow process-fork process-exec)',
    '(allow signal (target self))',
    '(allow sysctl-read)',
    '(allow mach-lookup)',
    '(allow file-read-metadata)',
    '(allow file-read* (subpath "/usr"))',
    '(allow file-read* (subpath "/bin"))',
    '(allow file-read* (subpath "/sbin"))',
    '(allow file-read* (subpath "/System"))',
    '(allow file-read* (subpath "/Library/Frameworks"))',
    '(allow file-read* (subpath "/private/etc"))',
    '(allow file-read* (literal "/dev/null"))',
    '(allow file-read* (literal "/dev/urandom"))',
    '(allow file-read* (literal "/dev/random"))',
    '(allow file-write* (literal "/dev/null"))',
    '(allow file-read* (subpath (param "NODE_ROOT")))',
  ];

  for (const dir of input.extraReadDirs ?? []) {
    lines.push(`(allow file-read* (subpath "${escapeSeatbeltLiteral(dir)}"))`);
  }

  lines.push(
    '(allow file-read* file-write* (subpath (param "WORKSPACE")))',
    '(allow file-read* file-write* (subpath (param "TMPDIR")))',
  );

  if (input.brokerSocketPath) {
    lines.push(
      '(allow network-outbound (remote unix-socket (path-literal (param "BROKER_SOCK"))))',
    );
  }

  // Seatbelt evaluates rules with last-match-wins precedence, so trailing denies override WORKSPACE allows.
  for (const masked of input.maskedPaths) {
    const escaped = escapeSeatbeltLiteral(masked.absolutePath);
    if (masked.kind === 'directory') {
      lines.push(`(deny file-read* file-write* (subpath "${escaped}"))`);
    } else {
      lines.push(`(deny file-read* file-write* (literal "${escaped}"))`);
    }
  }

  return {
    profile: lines.join('\n'),
    params,
  };
}

export function buildSeatbeltArgs(profileOutput: SeatbeltProfileOutput, command: string): string[] {
  const args: string[] = ['-p', profileOutput.profile];
  for (const [key, value] of Object.entries(profileOutput.params)) {
    args.push('-D', `${key}=${value}`);
  }
  args.push('/bin/sh', '-c', command);
  return args;
}

let cachedAvailable: boolean | undefined;

function probeMacosSeatbelt(): boolean {
  if (cachedAvailable !== undefined) return cachedAvailable;
  if (process.platform !== 'darwin') return (cachedAvailable = false);
  const probe = spawnSync(
    SANDBOX_EXEC_PATH,
    ['-p', '(version 1)(allow default)', '/usr/bin/true'],
    { timeout: 3000, stdio: 'ignore' },
  );
  return (cachedAvailable = probe.status === 0);
}

export const macosSeatbeltSandbox: CommandSandboxProvider = {
  backend: 'macos-seatbelt',

  capabilities(): SandboxCapabilities {
    const available = probeMacosSeatbelt();
    return {
      backend: 'macos-seatbelt',
      available,
      networkIsolation: available,
      filesystemReadIsolation: available,
      filesystemWriteIsolation: available,
      reason: available
        ? undefined
        : '此 macOS 机器未启用可用的 sandbox-exec (Seatbelt) 命令隔离，不会退回无限制 shell。',
    };
  },

  resetCache(): void {
    cachedAvailable = undefined;
  },

  async runCommand(request: CommandSandboxRequest): Promise<CommandSandboxResult> {
    if (!probeMacosSeatbelt()) {
      throw new AppError(
        'COMMANDS_UNAVAILABLE',
        '此 macOS 机器未启用可用的 sandbox-exec (Seatbelt) 命令隔离，不会退回无限制 shell。',
        409,
      );
    }

    const workspaceRoot = canonicalPath(request.root, 'darwin');
    const nodeRootDir = canonicalPath(request.nodeRootDir, 'darwin');
    const sandboxTmpDir = canonicalPath(mkdtempSync(join(tmpdir(), 'atelier-sb-')), 'darwin');
    const extraReadDirs = DEFAULT_MACOS_EXTRA_READ_DIRS.filter((dir) => existsSync(dir)).map(
      (dir) => canonicalPath(dir, 'darwin'),
    );
    const canonicalMasked: MaskedPath[] = request.maskedPaths.map((entry) => ({
      ...entry,
      absolutePath: canonicalPath(entry.absolutePath, 'darwin'),
    }));

    const profileOutput = buildSeatbeltProfile({
      workspaceRoot,
      tempDir: sandboxTmpDir,
      nodeRootDir,
      extraReadDirs,
      maskedPaths: canonicalMasked,
    });
    const args = buildSeatbeltArgs(profileOutput, request.command);
    const pathParts = [join(nodeRootDir, 'bin'), '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
    for (const dir of extraReadDirs) {
      pathParts.push(join(dir, 'bin'));
    }

    try {
      return await executeSandboxedProcess({
        executable: SANDBOX_EXEC_PATH,
        args,
        cwd: workspaceRoot,
        env: {
          PATH: pathParts.join(':'),
          TMPDIR: sandboxTmpDir,
          HOME: sandboxTmpDir,
          LANG: 'C.UTF-8',
        },
        timeoutMs: request.timeoutMs,
        maxOutputBytes: request.maxOutputBytes,
        signal: request.signal,
        beforeSpawn: request.beforeSpawn,
      });
    } finally {
      try {
        rmSync(sandboxTmpDir, { recursive: true, force: true });
      } catch {
        // Ignore temporary sandbox directory cleanup errors.
      }
    }
  },
};
