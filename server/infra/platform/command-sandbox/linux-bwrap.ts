/**
 * @file 实现基于 bubblewrap 的 Linux 受控命令沙盒后端。
 * @implementation 完整保留原有 --unshare-all、--clearenv、系统只读挂载、工作区绑定与敏感凭据 /dev/null 或 tmpfs 遮蔽策略。
 * @updated 2026-12-04T19:45:00+08:00
 */
import { spawnSync } from 'node:child_process';
import { lstatSync, readlinkSync } from 'node:fs';
import { AppError } from '#shared/errors.js';
import {
  executeSandboxedProcess,
  type CommandSandboxProvider,
  type CommandSandboxRequest,
  type CommandSandboxResult,
  type MaskedPath,
  type SandboxCapabilities,
} from './types.js';

function systemMountArgs(): string[] {
  const args = ['--ro-bind', '/usr', '/usr'];
  for (const dir of ['/bin', '/lib', '/lib64']) {
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (!stat) continue;
    if (stat.isSymbolicLink()) args.push('--symlink', readlinkSync(dir), dir);
    else if (stat.isDirectory()) args.push('--ro-bind', dir, dir);
  }
  return args;
}

function buildSensitiveMountArgs(maskedPaths: readonly MaskedPath[]): string[] {
  const args: string[] = [];
  for (const entry of maskedPaths) {
    if (entry.kind === 'directory') {
      args.push('--tmpfs', `/workspace/${entry.relativePath}`);
    } else {
      args.push('--ro-bind', '/dev/null', `/workspace/${entry.relativePath}`);
    }
  }
  return args;
}

let cachedAvailable: boolean | undefined;

function probeLinuxBwrap(): boolean {
  if (cachedAvailable !== undefined) return cachedAvailable;
  if (process.platform !== 'linux') return (cachedAvailable = false);
  const probe = spawnSync(
    'bwrap',
    ['--unshare-all', ...systemMountArgs(), '--proc', '/proc', '--dev', '/dev', '/usr/bin/true'],
    { timeout: 3000, stdio: 'ignore' },
  );
  return (cachedAvailable = probe.status === 0);
}

export const linuxBwrapSandbox: CommandSandboxProvider = {
  backend: 'linux-bwrap',

  capabilities(): SandboxCapabilities {
    const available = probeLinuxBwrap();
    return {
      backend: 'linux-bwrap',
      available,
      networkIsolation: available,
      filesystemReadIsolation: available,
      filesystemWriteIsolation: available,
      reason: available
        ? undefined
        : '此机器未启用可用的 bubblewrap 命令隔离，首版不会退回无限制 shell。',
    };
  },

  resetCache(): void {
    cachedAvailable = undefined;
  },

  async runCommand(request: CommandSandboxRequest): Promise<CommandSandboxResult> {
    if (!probeLinuxBwrap()) {
      throw new AppError(
        'COMMANDS_UNAVAILABLE',
        '此机器未启用可用的 bubblewrap 命令隔离，首版不会退回无限制 shell。',
        409,
      );
    }
    const args = [
      '--die-with-parent',
      '--new-session',
      '--unshare-all',
      '--clearenv',
      ...systemMountArgs(),
      '--proc',
      '/proc',
      '--dev',
      '/dev',
      '--tmpfs',
      '/tmp',
      '--tmpfs',
      '/home',
      '--bind',
      request.root,
      '/workspace',
      '--ro-bind',
      request.nodeRootDir,
      '/opt/node',
      '--setenv',
      'PATH',
      '/opt/node/bin:/usr/bin:/bin',
      '--setenv',
      'LANG',
      'C.UTF-8',
      '--chdir',
      '/workspace',
      ...buildSensitiveMountArgs(request.maskedPaths),
      '/bin/sh',
      '-c',
      request.command,
    ];
    return executeSandboxedProcess({
      executable: 'bwrap',
      args,
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
      timeoutMs: request.timeoutMs,
      maxOutputBytes: request.maxOutputBytes,
      signal: request.signal,
      beforeSpawn: request.beforeSpawn,
    });
  },
};
