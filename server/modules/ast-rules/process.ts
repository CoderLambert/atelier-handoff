/**
 * @file 提供统一的 ast-grep 子进程执行器，收敛超时强杀升级、输出字节上限、AbortSignal 取消与 windowsHide 约束。
 * @implementation 强制 windowsHide: true，使用显式 closed 标记驱动 SIGTERM 到宽限期 SIGKILL 升级，持续排空超限 stderr 防止管道死锁，并透传二进制启动错误。
 * @updated 2026-12-28T03:13:00-08:00
 */
import { spawn } from 'node:child_process';
import { AppError } from '#shared/errors.js';

export const DEFAULT_AST_GREP_MAX_STDOUT_BYTES = 8 * 1024 * 1024;
export const DEFAULT_AST_GREP_MAX_STDERR_BYTES = 64 * 1024;
export const DEFAULT_AST_GREP_KILL_GRACE_MS = 1_500;

export interface ExecAstGrepProcessOptions {
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly stdin?: string;
  readonly signal?: AbortSignal;
  readonly maxStdoutBytes?: number;
  readonly maxStderrBytes?: number;
  readonly killOnStdoutLimit?: boolean;
  readonly killGraceMs?: number;
  readonly abortMessage?: string;
}

export interface ExecAstGrepProcessResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly timedOut: boolean;
  readonly stdoutTruncated: boolean;
  readonly stderrTruncated: boolean;
}

export function execAstGrepProcess(
  binaryPath: string,
  args: readonly string[],
  options: ExecAstGrepProcessOptions,
): Promise<ExecAstGrepProcessResult> {
  const abortMessage = options.abortMessage ?? 'ast-grep process was aborted.';
  const maxStdoutBytes = Math.max(0, options.maxStdoutBytes ?? DEFAULT_AST_GREP_MAX_STDOUT_BYTES);
  const maxStderrBytes = Math.max(0, options.maxStderrBytes ?? DEFAULT_AST_GREP_MAX_STDERR_BYTES);
  const killGraceMs = Math.max(0, options.killGraceMs ?? DEFAULT_AST_GREP_KILL_GRACE_MS);

  return new Promise((resolvePromise, rejectPromise) => {
    if (options.signal?.aborted) {
      rejectPromise(new AppError('ABORTED', abortMessage, 499));
      return;
    }

    const child = spawn(binaryPath, [...args], {
      cwd: options.cwd,
      stdio: [options.stdin !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let timedOut = false;
    let settled = false;
    let closed = false;
    let terminating = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;

    const clearKillTimer = () => {
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = null;
      }
    };

    const terminateChild = () => {
      if (closed || terminating) return;
      terminating = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // Child may have already exited.
      }
      killTimer = setTimeout(() => {
        killTimer = null;
        if (closed) return;
        try {
          child.kill('SIGKILL');
        } catch {
          // Child already exited.
        }
      }, killGraceMs);
      killTimer.unref?.();
    };

    const cleanupWaiters = () => {
      clearTimeout(timeoutTimer);
      options.signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanupWaiters();
      terminateChild();
      rejectPromise(new AppError('ABORTED', abortMessage, 499));
    };

    const timeoutTimer = setTimeout(() => {
      if (settled || closed) return;
      timedOut = true;
      terminateChild();
    }, options.timeoutMs);

    options.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdoutBytes >= maxStdoutBytes) {
        if (!stdoutTruncated) {
          stdoutTruncated = true;
          if (options.killOnStdoutLimit) {
            terminateChild();
          }
        }
        return;
      }
      const remaining = maxStdoutBytes - stdoutBytes;
      if (chunk.length > remaining) {
        stdoutTruncated = true;
        if (remaining > 0) {
          stdoutChunks.push(chunk.subarray(0, remaining));
          stdoutBytes += remaining;
        }
        if (options.killOnStdoutLimit) {
          terminateChild();
        }
        return;
      }
      stdoutBytes += chunk.length;
      stdoutChunks.push(chunk);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderrBytes >= maxStderrBytes) {
        stderrTruncated = true;
        return;
      }
      const remaining = maxStderrBytes - stderrBytes;
      if (chunk.length > remaining) {
        stderrTruncated = true;
        if (remaining > 0) {
          stderrChunks.push(chunk.subarray(0, remaining));
          stderrBytes += remaining;
        }
        return;
      }
      stderrBytes += chunk.length;
      stderrChunks.push(chunk);
    });

    child.on('exit', () => {
      closed = true;
      clearKillTimer();
    });

    child.on('error', (error: unknown) => {
      closed = true;
      clearKillTimer();
      if (settled) return;
      settled = true;
      cleanupWaiters();
      rejectPromise(error);
    });

    child.on('close', (code, exitSignal) => {
      closed = true;
      clearKillTimer();
      if (settled) return;
      settled = true;
      cleanupWaiters();
      resolvePromise({
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        exitCode: code,
        signal: exitSignal,
        timedOut,
        stdoutTruncated,
        stderrTruncated,
      });
    });

    if (options.stdin !== undefined && child.stdin) {
      child.stdin.on('error', () => {
        // Ignore EPIPE when child exits before consuming all stdin.
      });
      child.stdin.end(options.stdin, 'utf8');
    }
  });
}
