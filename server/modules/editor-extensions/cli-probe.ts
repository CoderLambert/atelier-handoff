/**
 * @file 系统 PATH 外部 CLI 可执行文件真探活与版本探测（识别未设版本的 mise/asdf/pyenv shim）。
 * @implementation 通过受硬超时与输出上限保护的子进程轻量探测（--version / gopls version / gofmt 空 stdin），区分真正可运行的二进制与失效 shim，并按成功 30s / 失败 5s 的短 TTL 缓存探活结果以支持用户修复后快速自愈。
 * @updated 2026-12-22T20:42:00-08:00
 */
import { spawn } from 'node:child_process';

export interface CliProbeResult {
  readonly ok: boolean;
  readonly version?: string;
  readonly error?: string;
}

const EMPTY_SHIM_PATTERNS: readonly RegExp[] = [
  /no version is set/iu,
  /not installed/iu,
  /command not found/iu,
  /mise:.*not found/iu,
  /asdf:.*not found/iu,
  /pyenv:.*not found/iu,
];

export function isKnownEmptyShimError(output: string): boolean {
  return EMPTY_SHIM_PATTERNS.some((pattern) => pattern.test(output));
}

export interface ProbeSystemCliOptions {
  readonly allowNonZeroIfNotShim?: boolean;
  readonly timeoutMs?: number;
  readonly bypassCache?: boolean;
  readonly platform?: NodeJS.Platform;
  readonly now?: () => number;
}

const DEFAULT_PROBE_TIMEOUT_MS = 1_500;
const OK_CACHE_TTL_MS = 30_000;
const FAIL_CACHE_TTL_MS = 5_000;
const MAX_OUTPUT_BYTES = 8_192;

interface CacheEntry {
  readonly result: CliProbeResult;
  readonly expiresAt: number;
}

const probeCache = new Map<string, CacheEntry>();
const inflightProbes = new Map<string, Promise<CliProbeResult>>();

export function getCliProbeArgs(binName: string): readonly string[] {
  const normalized = binName.toLowerCase();
  if (normalized === 'gofmt') {
    // gofmt has no --version flag; empty stdin exits 0 in ~5ms on a healthy binary,
    // while broken version-manager shims (mise/asdf) exit non-zero with an error message.
    return [];
  }
  if (normalized === 'gopls') {
    return ['version'];
  }
  return ['--version'];
}

export function extractCliVersion(output: string): string | undefined {
  const firstLine = output
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) return undefined;
  const match = /\bv?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\b/u.exec(firstLine);
  return match?.[1];
}

function extractFirstErrorLine(raw: string): string | undefined {
  const line = raw
    .split(/\r?\n/u)
    .map((entry) => entry.trim())
    .find((entry) => entry.length > 0);
  return line ? line.slice(0, 240) : undefined;
}

function runCliProbeProcess(
  command: string,
  args: readonly string[],
  timeoutMs: number,
  platform: NodeJS.Platform,
  allowNonZeroIfNotShim = false,
): Promise<CliProbeResult> {
  return new Promise((resolvePromise) => {
    let settled = false;
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let spawnErrorMessage: string | undefined;

    const useWindowsBatchShell = platform === 'win32' && /\.(?:cmd|bat)$/iu.test(command);

    const finish = (ok: boolean, fallbackError?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const stdout = stdoutChunks.length > 0 ? Buffer.concat(stdoutChunks).toString('utf8') : '';
      const stderr = stderrChunks.length > 0 ? Buffer.concat(stderrChunks).toString('utf8') : '';
      if (ok) {
        const version = extractCliVersion(stdout) ?? extractCliVersion(stderr);
        resolvePromise(version ? { ok: true, version } : { ok: true });
        return;
      }
      const combined = `${stderr}\n${stdout}`;
      if (allowNonZeroIfNotShim && !spawnErrorMessage && !isKnownEmptyShimError(combined)) {
        const version = extractCliVersion(stdout) ?? extractCliVersion(stderr);
        resolvePromise(version ? { ok: true, version } : { ok: true });
        return;
      }
      const error =
        extractFirstErrorLine(stderr) ??
        extractFirstErrorLine(stdout) ??
        spawnErrorMessage ??
        fallbackError ??
        'Executable failed health check.';
      resolvePromise({ ok: false, error });
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, [...args], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        ...(useWindowsBatchShell ? { shell: true } : {}),
      });
    } catch (error) {
      spawnErrorMessage = error instanceof Error ? error.message : String(error);
      resolvePromise({ ok: false, error: spawnErrorMessage });
      return;
    }

    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore kill failures on already-exited process.
      }
      finish(false, `Health check timed out after ${timeoutMs}ms.`);
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdoutBytes >= MAX_OUTPUT_BYTES) return;
      const remaining = MAX_OUTPUT_BYTES - stdoutBytes;
      stdoutChunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
      stdoutBytes += Math.min(chunk.length, remaining);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderrBytes >= MAX_OUTPUT_BYTES) return;
      const remaining = MAX_OUTPUT_BYTES - stderrBytes;
      stderrChunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
      stderrBytes += Math.min(chunk.length, remaining);
    });

    child.on('error', (error: Error) => {
      spawnErrorMessage = error.message || String(error);
      finish(false, spawnErrorMessage);
    });

    child.on('close', (code) => {
      finish(code === 0, `Exited with status ${code ?? 'unknown'}.`);
    });

    child.stdin?.on('error', () => undefined);
    child.stdin?.end('');
  });
}

export async function probeSystemCliHealth(
  command: string,
  binName: string,
  options?: ProbeSystemCliOptions,
): Promise<CliProbeResult> {
  const nowFn = options?.now ?? Date.now;
  const now = nowFn();
  const key = `${command}\0${binName}`;

  if (!options?.bypassCache) {
    const cached = probeCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.result;
    }
    const inflight = inflightProbes.get(key);
    if (inflight) {
      return inflight;
    }
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const platform = options?.platform ?? process.platform;
  const args = getCliProbeArgs(binName);

  const pending = runCliProbeProcess(
    command,
    args,
    timeoutMs,
    platform,
    options?.allowNonZeroIfNotShim === true,
  )
    .then((result) => {
      const ttl = result.ok ? OK_CACHE_TTL_MS : FAIL_CACHE_TTL_MS;
      probeCache.set(key, { result, expiresAt: nowFn() + ttl });
      return result;
    })
    .finally(() => {
      if (inflightProbes.get(key) === pending) {
        inflightProbes.delete(key);
      }
    });

  inflightProbes.set(key, pending);
  return pending;
}

export function clearCliProbeCache(): void {
  probeCache.clear();
  inflightProbes.clear();
}
