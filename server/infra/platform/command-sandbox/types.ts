/**
 * @file 定义跨平台受控命令沙盒抽象契约、敏感路径扫描与公共进程输出截断执行器。
 * @implementation 为 Linux bubblewrap、macOS Seatbelt 与 Windows 不可用后端提供统一接口及 64 KiB UTF-8 安全输出控制。
 * @updated 2026-12-04T19:45:00+08:00
 */
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import { isSensitiveCredentialName } from '#server/infra/attachments/files.js';
import type { SandboxBackendKind } from '../capabilities.js';
import { killProcessTree, spawnDetachedOption } from '../process.js';

export const DEFAULT_COMMAND_MAX_OUTPUT_BYTES = 64 * 1024;
export const DEFAULT_COMMAND_TIMEOUT_MS = 60_000;
const MAX_MASK_DEPTH = 8;
const MAX_MASK_ENTRIES = 512;
const SKIP_SCAN_DIRS = new Set(['node_modules', 'dist', '.cache']);

export interface MaskedPath {
  readonly relativePath: string;
  readonly absolutePath: string;
  readonly kind: 'file' | 'directory';
}

export interface SandboxCapabilities {
  readonly backend: SandboxBackendKind;
  readonly available: boolean;
  readonly networkIsolation: boolean;
  readonly filesystemReadIsolation: boolean;
  readonly filesystemWriteIsolation: boolean;
  readonly reason?: string;
}

export interface CommandSandboxRequest {
  readonly root: string;
  readonly command: string;
  readonly nodeRootDir: string;
  readonly maskedPaths: readonly MaskedPath[];
  readonly timeoutMs: number;
  readonly maxOutputBytes: number;
  readonly signal: AbortSignal;
  readonly beforeSpawn?: () => void;
}

export interface CommandSandboxResult {
  readonly output: string;
  readonly code: number | null;
  readonly truncated: boolean;
}

export interface CommandSandboxProvider {
  readonly backend: SandboxBackendKind;
  capabilities(): SandboxCapabilities;
  resetCache(): void;
  runCommand(request: CommandSandboxRequest): Promise<CommandSandboxResult>;
}

export function collectSensitivePaths(root: string): MaskedPath[] {
  const results: MaskedPath[] = [];
  const walk = (dir: string, prefix: string, depth: number) => {
    if (depth > MAX_MASK_DEPTH || results.length >= MAX_MASK_ENTRIES) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= MAX_MASK_ENTRIES) return;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const abs = join(dir, entry.name);
      if (isSensitiveCredentialName(entry.name)) {
        if (entry.isDirectory()) {
          results.push({ relativePath: rel, absolutePath: abs, kind: 'directory' });
        } else if (entry.isFile()) {
          results.push({ relativePath: rel, absolutePath: abs, kind: 'file' });
        }
        continue;
      }
      if (entry.isDirectory() && !SKIP_SCAN_DIRS.has(entry.name)) {
        walk(abs, rel, depth + 1);
      }
    }
  };
  walk(root, '', 0);
  return results;
}

export function trimIncompleteUtf8Tail(buf: Buffer): Buffer {
  let i = buf.length - 1;
  let continuations = 0;
  while (i >= 0 && continuations < 3) {
    const byte = buf[i];
    if (byte === undefined || (byte & 0xc0) !== 0x80) break;
    continuations++;
    i--;
  }
  if (i < 0) return buf;
  const lead = buf[i];
  if (lead === undefined) return buf;
  let expected = 1;
  if ((lead & 0xe0) === 0xc0) expected = 2;
  else if ((lead & 0xf0) === 0xe0) expected = 3;
  else if ((lead & 0xf8) === 0xf0) expected = 4;
  return continuations + 1 < expected ? buf.subarray(0, i) : buf;
}

export function executeSandboxedProcess(options: {
  executable: string;
  args: readonly string[];
  cwd?: string;
  env: Record<string, string>;
  timeoutMs: number;
  maxOutputBytes: number;
  signal: AbortSignal;
  beforeSpawn?: () => void;
}): Promise<CommandSandboxResult> {
  options.signal.throwIfAborted();
  options.beforeSpawn?.();

  return new Promise((resolve, reject) => {
    const child = spawn(options.executable, options.args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      ...spawnDetachedOption(),
    });
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let truncated = false;
    let killed = false;

    const append = (chunk: Buffer) => {
      if (totalBytes >= options.maxOutputBytes) {
        truncated = true;
        return;
      }
      const remaining = options.maxOutputBytes - totalBytes;
      if (chunk.length > remaining) {
        truncated = true;
        chunks.push(chunk.subarray(0, remaining));
        totalBytes = options.maxOutputBytes;
      } else {
        chunks.push(chunk);
        totalBytes += chunk.length;
      }
    };

    child.stdout.on('data', append);
    child.stderr.on('data', append);

    let force: ReturnType<typeof setTimeout> | undefined;
    const kill = () => {
      killed = true;
      killProcessTree(child.pid, 'SIGTERM');
      force = setTimeout(() => {
        killProcessTree(child.pid, 'SIGKILL');
      }, 1000);
    };

    const timer = setTimeout(kill, options.timeoutMs);
    options.signal.addEventListener('abort', kill, { once: true });
    if (options.signal.aborted) kill();

    child.once('error', (error) => {
      clearTimeout(timer);
      clearTimeout(force);
      options.signal.removeEventListener('abort', kill);
      reject(error);
    });

    child.once('close', (code) => {
      clearTimeout(timer);
      clearTimeout(force);
      options.signal.removeEventListener('abort', kill);
      if (options.signal.aborted) {
        reject(new AppError('RUN_STOPPED', '命令已随运行停止。', 409));
        return;
      }
      const raw = Buffer.concat(chunks);
      const output = new TextDecoder('utf-8', { fatal: false }).decode(
        truncated ? trimIncompleteUtf8Tail(raw) : raw,
      );
      resolve({
        output:
          output +
          (truncated ? '\n[输出超过 64 KiB，已截断]' : '') +
          (killed ? '\n[命令超过 60 秒已终止]' : ''),
        code,
        truncated,
      });
    });
  });
}
