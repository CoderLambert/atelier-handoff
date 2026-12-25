/**
 * @file 提供无 AI 介入的本地 Bash 脚本执行器与环境隔离扩展接口。
 * @implementation 支持跨平台 Bash 探测（含 Windows Git Bash）、项目内相对目录校验、跨平台进程树超时强杀、64KB 输出截断与规范化输出哈希计算。
 * @updated 2026-12-04T20:05:00+08:00
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { AppError } from '#shared/errors.js';
import {
  SCHEDULE_SCRIPT_DEFAULT_TIMEOUT_MS,
  SCHEDULE_SCRIPT_MAX_OUTPUT_BYTES,
  type ScheduleScriptEnvPolicy,
} from '#shared/schedules.js';
import { canonicalPath, isPathInside } from '#server/infra/platform/path.js';
import { killProcessTree, spawnDetachedOption } from '#server/infra/platform/process.js';
import { resolveBashExecutable } from '#server/infra/platform/shell.js';

export interface ScriptExecutionProfile {
  policy: ScheduleScriptEnvPolicy;
  shell: string;
  shellArgs: readonly string[];
  buildEnv(baseEnv: NodeJS.ProcessEnv, extra?: Record<string, string>): NodeJS.ProcessEnv;
  /** 预留给后续敏感操作拦截与权限校验钩子 */
  assertAllowed?(script: string, cwd: string): void;
}

export function resolveScriptExecutionProfile(
  policy: ScheduleScriptEnvPolicy = 'host_inherit',
): ScriptExecutionProfile {
  const shell = resolveBashExecutable();
  if (!shell) {
    throw new AppError(
      'SCRIPT_SHELL_UNAVAILABLE',
      '当前系统未找到可用的 Bash 可执行文件（Windows 请安装 Git for Windows 并确保 bash.exe 可用）。',
      409,
    );
  }
  const lower = shell.toLowerCase();
  const shellArgs = lower.endsWith('bash') || lower.endsWith('bash.exe') ? ['-lc'] : ['-c'];
  return {
    policy,
    shell,
    shellArgs,
    buildEnv(baseEnv, extra) {
      return {
        ...baseEnv,
        ...(extra ?? {}),
      };
    },
  };
}

export function resolveScriptCwd(projectRoot: string, relativeCwd: string | null): string {
  const root = resolve(projectRoot);
  if (!relativeCwd || !relativeCwd.trim()) return root;
  const trimmed = relativeCwd.trim();
  if (isAbsolute(trimmed)) {
    throw new AppError('INVALID_INPUT', '脚本工作目录必须为相对项目根目录的路径。', 400);
  }
  const target = resolve(root, trimmed);
  if (!isPathInside(root, target)) {
    throw new AppError('INVALID_INPUT', '脚本工作目录不能越界超出项目根目录。', 400);
  }
  if (existsSync(target)) {
    const canonicalRoot = canonicalPath(root);
    const canonicalTarget = canonicalPath(target);
    if (!isPathInside(canonicalRoot, canonicalTarget)) {
      throw new AppError('INVALID_INPUT', '脚本工作目录不能通过符号链接越界超出项目根目录。', 400);
    }
    return canonicalTarget;
  }
  return target;
}

export function computeScriptOutputHash(stdout: string): string {
  const normalized = stdout.replace(/\r\n/g, '\n').trim();
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export interface ScriptRunInput {
  script: string;
  projectRoot: string;
  scriptCwd?: string | null;
  envPolicy?: ScheduleScriptEnvPolicy;
  timeoutMs?: number | null;
  maxOutputBytes?: number;
  input?: string;
  signal?: AbortSignal;
}

export interface ScriptRunResult {
  exitCode: number | null;
  durationMs: number;
  stdout: string;
  stderr: string;
  outputTruncated: boolean;
  timedOut: boolean;
  error: string | null;
}

function appendBounded(
  chunks: Buffer[],
  currentBytes: number,
  chunk: Buffer,
  limit: number,
): { bytes: number; truncated: boolean } {
  if (currentBytes >= limit) {
    return { bytes: currentBytes, truncated: true };
  }
  const remaining = limit - currentBytes;
  if (chunk.length <= remaining) {
    chunks.push(chunk);
    return { bytes: currentBytes + chunk.length, truncated: false };
  }
  chunks.push(chunk.subarray(0, remaining));
  return { bytes: limit, truncated: true };
}

export async function runScheduledScript(options: ScriptRunInput): Promise<ScriptRunResult> {
  const startedAt = Date.now();
  const maxOutputBytes = options.maxOutputBytes ?? SCHEDULE_SCRIPT_MAX_OUTPUT_BYTES;
  const timeoutMs = options.timeoutMs ?? SCHEDULE_SCRIPT_DEFAULT_TIMEOUT_MS;
  const cwd = resolveScriptCwd(options.projectRoot, options.scriptCwd ?? null);
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
    return {
      exitCode: null,
      durationMs: Date.now() - startedAt,
      stdout: '',
      stderr: '',
      outputTruncated: false,
      timedOut: false,
      error: `脚本工作目录不存在：${cwd}`,
    };
  }

  const profile = resolveScriptExecutionProfile(options.envPolicy ?? 'host_inherit');
  profile.assertAllowed?.(options.script, cwd);

  const env = profile.buildEnv(
    process.env,
    options.input ? { ATELIER_SCHEDULE_INPUT: options.input } : undefined,
  );

  return new Promise<ScriptRunResult>((resolvePromise) => {
    const child = spawn(profile.shell, [...profile.shellArgs, options.script], {
      cwd,
      env,
      ...spawnDetachedOption(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let outputTruncated = false;
    let timedOut = false;
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;

    const killTree = () => {
      killProcessTree(child.pid, 'SIGTERM');
      killTimer = setTimeout(() => {
        killProcessTree(child.pid, 'SIGKILL');
      }, 3_000);
      killTimer.unref?.();
    };

    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      killTree();
    }, timeoutMs);
    timeoutTimer.unref?.();

    const onAbort = () => {
      killTree();
    };
    if (options.signal) {
      if (options.signal.aborted) {
        onAbort();
      } else {
        options.signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    const cleanup = () => {
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      options.signal?.removeEventListener('abort', onAbort);
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      const next = appendBounded(stdoutChunks, stdoutBytes, chunk, maxOutputBytes);
      stdoutBytes = next.bytes;
      if (next.truncated) outputTruncated = true;
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const next = appendBounded(stderrChunks, stderrBytes, chunk, maxOutputBytes);
      stderrBytes = next.bytes;
      if (next.truncated) outputTruncated = true;
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolvePromise({
        exitCode: null,
        durationMs: Date.now() - startedAt,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        outputTruncated,
        timedOut,
        error: err.message || '启动脚本子进程失败。',
      });
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      cleanup();
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');
      let error: string | null = null;
      if (timedOut) {
        error = `脚本执行超时（超过 ${Math.round(timeoutMs / 1000)} 秒），已强制终止。`;
      } else if (options.signal?.aborted) {
        error = '脚本执行因服务关闭或外部中止而被中断。';
      } else if (code !== 0) {
        const stderrHead = stderr.trim().split(/\r?\n/u)[0]?.slice(0, 240);
        error = stderrHead
          ? `脚本退出码 ${code ?? signal ?? 'unknown'}：${stderrHead}`
          : `脚本退出码 ${code ?? signal ?? 'unknown'}。`;
      }
      resolvePromise({
        exitCode: code,
        durationMs: Date.now() - startedAt,
        stdout,
        stderr,
        outputTruncated,
        timedOut,
        error,
      });
    });
  });
}
