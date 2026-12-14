/**
 * @file 提供跨平台进程组启动选项、存活检测与进程树终止原语。
 * @implementation POSIX 使用负数 PID 进程组信号并回退单进程，Windows 关闭 detached 防弹窗并调用 taskkill /T 清理后代进程树。
 * @updated 2026-12-04T19:40:00+08:00
 */
import { spawn } from 'node:child_process';
import { isErrnoException } from '#shared/errors.js';

export type ProcessSignal = 'SIGHUP' | 'SIGTERM' | 'SIGKILL';

export interface SpawnDetachedOptions {
  readonly detached: boolean;
  readonly windowsHide: boolean;
}

export function spawnDetachedOption(
  platform: NodeJS.Platform = process.platform,
): SpawnDetachedOptions {
  return {
    detached: platform !== 'win32',
    windowsHide: true,
  };
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = isErrnoException(error) ? error.code : undefined;
    return code === 'EPERM';
  }
}

function killPosixProcessTree(pid: number, signal: ProcessSignal): void {
  try {
    process.kill(-pid, signal);
    return;
  } catch {
    // Process may not be a process-group leader; fall back to direct PID signal.
  }
  try {
    process.kill(pid, signal);
  } catch {
    // Process already exited.
  }
}

export function buildWindowsTaskkillArgs(pid: number, signal: ProcessSignal): string[] {
  const args = ['/PID', String(pid), '/T'];
  if (signal === 'SIGKILL') args.push('/F');
  return args;
}

function killWindowsProcessTree(pid: number, signal: ProcessSignal, timeoutMs: number): void {
  try {
    const child = spawn('taskkill', buildWindowsTaskkillArgs(pid, signal), {
      stdio: 'ignore',
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // Ignore cleanup errors.
      }
    }, timeoutMs);
    timer.unref();
    child.once('exit', () => clearTimeout(timer));
    child.once('error', () => {
      clearTimeout(timer);
      try {
        process.kill(pid);
      } catch {
        // Process already exited.
      }
    });
    child.unref();
  } catch {
    try {
      process.kill(pid);
    } catch {
      // Process already exited.
    }
  }
}

export function killProcessTree(
  pid: number | undefined,
  signal: ProcessSignal = 'SIGTERM',
  options?: { platform?: NodeJS.Platform; timeoutMs?: number },
): void {
  if (!pid || !Number.isInteger(pid) || pid <= 0) return;
  const platform = options?.platform ?? process.platform;
  if (platform === 'win32') {
    killWindowsProcessTree(pid, signal, options?.timeoutMs ?? 3000);
    return;
  }
  killPosixProcessTree(pid, signal);
}

export async function killProcessTreeAsync(
  pid: number | undefined,
  signal: ProcessSignal = 'SIGTERM',
  options?: { platform?: NodeJS.Platform; timeoutMs?: number },
): Promise<void> {
  if (!pid || !Number.isInteger(pid) || pid <= 0) return;
  const platform = options?.platform ?? process.platform;
  if (platform !== 'win32') {
    killPosixProcessTree(pid, signal);
    return;
  }
  const timeoutMs = options?.timeoutMs ?? 3000;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    try {
      const child = spawn('taskkill', buildWindowsTaskkillArgs(pid, signal), {
        stdio: 'ignore',
        windowsHide: true,
      });
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // Ignore cleanup errors.
        }
        done();
      }, timeoutMs);
      child.once('exit', () => {
        clearTimeout(timer);
        done();
      });
      child.once('error', () => {
        clearTimeout(timer);
        try {
          process.kill(pid);
        } catch {
          // Process already exited.
        }
        done();
      });
    } catch {
      try {
        process.kill(pid);
      } catch {
        // Process already exited.
      }
      done();
    }
  });
}
