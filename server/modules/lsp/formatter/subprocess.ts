/**
 * @file 外部官方 CLI 格式化器（Oxfmt / Prettier / Biome / Ruff / gofmt / rustfmt / Taplo / shfmt）受控子进程执行与参数构造模块。
 * @implementation 经由 stdin/stdout 管道隔离执行，强制硬超时、stdout 字节上限与 AbortSignal SIGKILL 保护。
 * @updated 2026-12-28T10:52:00-08:00
 */
import { spawn } from 'node:child_process';
import type { ResolvedExtensionExecutable } from '#server/modules/editor-extensions/index.js';

export type SupportedFormatterId =
  | 'formatter.oxfmt'
  | 'formatter.prettier'
  | 'formatter.biome'
  | 'formatter.ruff'
  | 'formatter.gofmt'
  | 'formatter.rustfmt'
  | 'formatter.taplo'
  | 'formatter.shfmt';

export const DEFAULT_FORMAT_TIMEOUT_MS = 6_000;
export const MAX_STDOUT_BYTES = 4 * 1024 * 1024;

export async function runFormatterSubprocess(params: {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly stdin: string;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}): Promise<{ readonly ok: boolean; readonly stdout: string; readonly stderr?: string }> {
  if (params.signal?.aborted) {
    return { ok: false, stdout: '' };
  }

  return new Promise((resolvePromise) => {
    let settled = false;
    const chunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let totalBytes = 0;
    let totalStderrBytes = 0;
    const MAX_STDERR_BYTES = 4_096;

    const useWindowsBatchShell =
      process.platform === 'win32' && /\.(?:cmd|bat)$/iu.test(params.command);
    let spawnErrorMessage: string | undefined;

    const finish = (ok: boolean, stdout: string, fallbackError?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      params.signal?.removeEventListener('abort', onAbort);
      const capturedStderr =
        stderrChunks.length > 0 ? Buffer.concat(stderrChunks).toString('utf8') : undefined;
      const stderr = capturedStderr || spawnErrorMessage || fallbackError;
      resolvePromise(stderr ? { ok, stdout, stderr } : { ok, stdout });
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(params.command, [...params.args], {
        cwd: params.cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        ...(useWindowsBatchShell ? { shell: true } : {}),
      });
    } catch (error) {
      spawnErrorMessage = error instanceof Error ? error.message : String(error);
      resolvePromise({ ok: false, stdout: '', stderr: spawnErrorMessage });
      return;
    }

    const killChild = () => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore kill failures on already-exited process.
      }
    };

    const onAbort = () => {
      killChild();
      finish(false, '');
    };

    const timer = setTimeout(() => {
      killChild();
      finish(false, '', `formatter timed out after ${params.timeoutMs}ms`);
    }, params.timeoutMs);

    params.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout?.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_STDOUT_BYTES) {
        killChild();
        finish(false, '');
        return;
      }
      chunks.push(chunk);
    });

    // Drain stderr while retaining a bounded snippet for CLI compatibility diagnostics.
    child.stderr?.on('data', (chunk: Buffer) => {
      if (totalStderrBytes < MAX_STDERR_BYTES) {
        const remaining = MAX_STDERR_BYTES - totalStderrBytes;
        stderrChunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
        totalStderrBytes += Math.min(chunk.length, remaining);
      }
    });

    child.on('error', (error: Error) => {
      spawnErrorMessage = error.message || String(error);
      finish(false, '', spawnErrorMessage);
    });

    child.on('close', (code) => {
      if (code === 0) {
        finish(true, Buffer.concat(chunks).toString('utf8'));
      } else {
        finish(false, '');
      }
    });

    child.stdin?.on('error', () => undefined);
    child.stdin?.end(params.stdin, 'utf8');
  });
}

export function buildFormatterArgs(
  formatterId: SupportedFormatterId,
  resolved: ResolvedExtensionExecutable,
  absPath: string,
  options: { readonly tabSize?: number; readonly insertSpaces?: boolean },
): readonly string[] {
  switch (formatterId) {
    case 'formatter.biome': {
      const args = [...resolved.args, 'format', '--stdin-file-path', absPath];
      if (options.insertSpaces !== undefined) {
        args.push('--indent-style', options.insertSpaces ? 'space' : 'tab');
      }
      if (options.tabSize !== undefined) {
        args.push('--indent-width', String(options.tabSize));
      }
      return args;
    }
    case 'formatter.oxfmt':
      // Oxfmt respects local .oxfmtrc.json(c) / .editorconfig automatically with --stdin-filepath.
      return [...resolved.args, '--stdin-filepath', absPath];
    case 'formatter.prettier':
      // Prettier respects local .prettierrc / prettier.config.* automatically with --stdin-filepath.
      return [...resolved.args, '--stdin-filepath', absPath];
    case 'formatter.ruff':
      return [...resolved.args, 'format', '--stdin-filename', absPath, '-'];
    case 'formatter.gofmt':
      return [...resolved.args];
    case 'formatter.rustfmt':
      return [...resolved.args, '--emit', 'stdout'];
    case 'formatter.taplo':
      return [...resolved.args, 'fmt', '-'];
    case 'formatter.shfmt': {
      const args = [...resolved.args, '-filename', absPath];
      if (
        options.insertSpaces === true &&
        typeof options.tabSize === 'number' &&
        options.tabSize > 0
      ) {
        args.push('-i', String(Math.trunc(options.tabSize)));
      }
      args.push('-');
      return args;
    }
  }
}
