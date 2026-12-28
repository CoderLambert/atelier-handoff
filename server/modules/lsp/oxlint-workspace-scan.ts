/**
 * @file Oxlint 全仓按需扫描执行器与 JSON 输出解析器。
 * @implementation 按 L3 工作区 -> L1 托管安装 -> 宿主内置 -> PATH 顺序解析 oxlint 二进制，以非 shell 子进程运行 `oxlint --format json`，并将诊断规范化为工作区相对路径与 `oxlint-workspace` 分桶条目。
 * @updated 2026-12-28T14:44:00-08:00
 */
import { spawn } from 'node:child_process';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { AppError } from '#shared/errors.js';
import type { LspDiagnostic, LspSeverity } from '#shared/lsp/index.js';
import { isPathInside } from '#server/infra/platform/path.js';
import { resolveManagedPackage, resolveWorkspaceNodePackage } from '../editor-extensions/index.js';
import { OXLINT_WORKSPACE_BUCKET_ID } from './aggregation.js';
import { buildOxlintWorkspaceOptions } from './hooks/oxlint.js';
import { executableExists, findExecutableInDirs } from './probe-helpers.js';
import { resolveToolchainProbeDirs } from './toolchain-paths.js';

const OXLINT_SCAN_TIMEOUT_MS = 60_000;
const OXLINT_KILL_GRACE_MS = 3_000;
const MAX_OXLINT_STDOUT_BYTES = 16 * 1024 * 1024;
const MAX_OXLINT_STDERR_BYTES = 256 * 1024;

interface RawOxlintSpan {
  readonly offset?: number;
  readonly length?: number;
  readonly line?: number;
  readonly column?: number;
}

interface RawOxlintLabel {
  readonly label?: string;
  readonly span?: RawOxlintSpan;
}

interface RawOxlintDiagnostic {
  readonly message?: unknown;
  readonly code?: unknown;
  readonly severity?: unknown;
  readonly filename?: unknown;
  readonly labels?: unknown;
}

export interface ParsedOxlintScanResult {
  readonly totalFiles: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly diagnostics: readonly LspDiagnostic[];
  readonly byPath: ReadonlyMap<string, readonly LspDiagnostic[]>;
}

function mapOxlintSeverity(raw: unknown): LspSeverity {
  if (raw === 'error') return 'error';
  if (raw === 'warning') return 'warning';
  if (raw === 'hint') return 'hint';
  return 'info';
}

function normalizeDiagnosticPath(rawFilename: string, projectRoot: string): string | null {
  const trimmed = rawFilename.trim();
  if (!trimmed) return null;
  const resolved = isAbsolute(trimmed) ? resolve(trimmed) : resolve(projectRoot, trimmed);
  if (!isPathInside(projectRoot, resolved)) return null;
  const rel = relative(projectRoot, resolved).replace(/\\/gu, '/');
  if (!rel || rel.startsWith('../') || rel === '..') return null;
  return rel;
}

function extractSpanPosition(rawLabels: unknown): {
  readonly line: number;
  readonly column: number;
  readonly endLine: number;
  readonly endColumn: number;
} {
  if (Array.isArray(rawLabels) && rawLabels.length > 0) {
    const first = rawLabels[0] as RawOxlintLabel | undefined;
    const span = first?.span;
    if (span && typeof span.line === 'number' && typeof span.column === 'number') {
      const line = Math.max(1, Math.trunc(span.line));
      const column = Math.max(1, Math.trunc(span.column));
      const len = typeof span.length === 'number' && span.length > 0 ? Math.trunc(span.length) : 1;
      return {
        line,
        column,
        endLine: line,
        endColumn: column + Math.max(1, len),
      };
    }
  }
  return { line: 1, column: 1, endLine: 1, endColumn: 2 };
}

export function parseOxlintJsonOutput(
  rawStdout: string,
  projectRoot: string,
): ParsedOxlintScanResult {
  const trimmed = rawStdout.trim();
  if (!trimmed) {
    return { totalFiles: 0, errorCount: 0, warningCount: 0, diagnostics: [], byPath: new Map() };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    throw new AppError(
      'OXLINT_PARSE_ERROR',
      `无法解析 Oxlint JSON 扫描输出：${err instanceof Error ? err.message : String(err)}`,
      502,
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new AppError('OXLINT_PARSE_ERROR', 'Oxlint JSON 输出结构无效。', 502);
  }

  const record = parsed as Record<string, unknown>;
  const rawList = Array.isArray(record.diagnostics)
    ? (record.diagnostics as RawOxlintDiagnostic[])
    : [];
  const byPath = new Map<string, LspDiagnostic[]>();
  const diagnostics: LspDiagnostic[] = [];
  let errorCount = 0;
  let warningCount = 0;

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const filename = typeof item.filename === 'string' ? item.filename : '';
    const relPath = normalizeDiagnosticPath(filename, projectRoot);
    if (!relPath) continue;
    const message = typeof item.message === 'string' ? item.message.trim() : '';
    if (!message) continue;
    const severity = mapOxlintSeverity(item.severity);
    const code = typeof item.code === 'string' && item.code.trim() ? item.code.trim() : undefined;
    const pos = extractSpanPosition(item.labels);

    const diag: LspDiagnostic = {
      path: relPath,
      line: pos.line,
      column: pos.column,
      endLine: pos.endLine,
      endColumn: pos.endColumn,
      severity,
      ...(code ? { code } : {}),
      source: 'oxc',
      serverId: OXLINT_WORKSPACE_BUCKET_ID,
      message,
    };
    diagnostics.push(diag);
    const list = byPath.get(relPath) ?? [];
    list.push(diag);
    byPath.set(relPath, list);
    if (severity === 'error') errorCount += 1;
    else if (severity === 'warning') warningCount += 1;
  }

  const reportedFiles =
    typeof record.number_of_files === 'number' && Number.isFinite(record.number_of_files)
      ? Math.max(0, Math.trunc(record.number_of_files))
      : byPath.size;

  return {
    totalFiles: reportedFiles,
    errorCount,
    warningCount,
    diagnostics,
    byPath,
  };
}

export interface ResolveOxlintBinaryOptions {
  readonly projectRoot: string;
  readonly dataDir?: string;
}

export async function resolveOxlintBinary(
  options: ResolveOxlintBinaryOptions,
): Promise<{ readonly command: string; readonly prefixArgs: readonly string[] } | null> {
  const { projectRoot, dataDir } = options;
  const platform = process.platform;

  const workspacePkg = await resolveWorkspaceNodePackage([projectRoot], projectRoot, {
    packageName: 'oxlint',
    binName: 'oxlint',
    defaultEntryRelativePath: 'bin/oxlint',
  });
  if (workspacePkg) {
    return { command: workspacePkg.command, prefixArgs: workspacePkg.args };
  }

  if (dataDir) {
    const managedPkg = await resolveManagedPackage(dataDir, 'lsp.oxlint');
    if (managedPkg) {
      return { command: managedPkg.command, prefixArgs: managedPkg.args };
    }
  }

  const hostBin = join(
    process.cwd(),
    'node_modules',
    '.bin',
    platform === 'win32' ? 'oxlint.cmd' : 'oxlint',
  );
  if (await executableExists(hostBin, platform)) {
    return { command: hostBin, prefixArgs: [] };
  }

  const probeDirs = resolveToolchainProbeDirs({ strategy: 'node', root: projectRoot, projectRoot });
  const systemBin = await findExecutableInDirs('oxlint', probeDirs, platform);
  if (systemBin) {
    return { command: systemBin, prefixArgs: [] };
  }

  return null;
}

export interface RunOxlintWorkspaceScanOptions {
  readonly projectRoot: string;
  readonly dataDir?: string;
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly maxStdoutBytes?: number;
}

export async function runOxlintWorkspaceScan(
  options: RunOxlintWorkspaceScanOptions,
): Promise<ParsedOxlintScanResult & { readonly durationMs: number }> {
  const { projectRoot, dataDir, settings, signal } = options;
  const timeoutMs = options.timeoutMs ?? OXLINT_SCAN_TIMEOUT_MS;
  const maxStdoutBytes = options.maxStdoutBytes ?? MAX_OXLINT_STDOUT_BYTES;
  signal?.throwIfAborted();

  const binary = await resolveOxlintBinary({ projectRoot, dataDir });
  if (!binary) {
    throw new AppError(
      'OXLINT_UNAVAILABLE',
      '未检测到可用的 Oxlint 二进制，请先在扩展面板安装 Oxlint 或在项目依赖中安装 oxlint。',
      503,
    );
  }

  const wsOpts = buildOxlintWorkspaceOptions(settings, projectRoot);
  const args: string[] = [...binary.prefixArgs, '--format', 'json'];
  if (wsOpts.configPath) {
    args.push('-c', wsOpts.configPath);
  }
  if (wsOpts.typeAware) {
    args.push('--type-aware');
  }

  const startedAt = Date.now();
  const stdout = await new Promise<string>((resolvePromise, rejectPromise) => {
    const child = spawn(binary.command, args, {
      cwd: projectRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const stdoutChunks: Buffer[] = [];
    let stdoutBytes = 0;
    const stderrChunks: Buffer[] = [];
    let stderrBytes = 0;
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;

    const clearKillTimer = () => {
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = null;
      }
    };

    const terminateChild = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore kill error on already exited process.
      }
      if (!killTimer) {
        killTimer = setTimeout(() => {
          killTimer = null;
          try {
            child.kill('SIGKILL');
          } catch {
            // Ignore kill error on already exited process.
          }
        }, OXLINT_KILL_GRACE_MS);
        killTimer.unref?.();
      }
    };

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      rejectPromise(err);
    };

    const onAbort = () => {
      terminateChild();
      fail(new AppError('ABORTED', 'Oxlint 全仓扫描已取消。', 499));
    };

    const timer = setTimeout(() => {
      terminateChild();
      fail(new AppError('TIMEOUT', 'Oxlint 全仓扫描超时。', 504));
    }, timeoutMs);
    timer.unref?.();

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout?.on('data', (chunk: Buffer) => {
      if (settled) return;
      stdoutBytes += chunk.length;
      if (stdoutBytes > maxStdoutBytes) {
        terminateChild();
        fail(
          new AppError(
            'OXLINT_OUTPUT_TOO_LARGE',
            `Oxlint 全仓扫描输出超过上限（${Math.round(maxStdoutBytes / (1024 * 1024)) || 1} MiB），请缩小扫描范围或在 .oxlintrc.json 中忽略生成目录。`,
            413,
          ),
        );
        return;
      }
      stdoutChunks.push(chunk);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderrBytes += chunk.length;
      if (stderrBytes <= MAX_OXLINT_STDERR_BYTES) {
        stderrChunks.push(chunk);
      }
    });

    child.on('error', (err) => {
      clearKillTimer();
      fail(new AppError('OXLINT_EXEC_ERROR', `启动 Oxlint 全仓扫描失败：${err.message}`, 500));
    });

    child.on('close', (code) => {
      clearKillTimer();
      if (settled) return;
      settled = true;
      cleanup();
      const rawOut = Buffer.concat(stdoutChunks).toString('utf8');
      const rawErr = Buffer.concat(stderrChunks).toString('utf8').trim();
      if (!rawOut.trim() && code !== 0) {
        rejectPromise(
          new AppError(
            'OXLINT_EXEC_ERROR',
            rawErr || `Oxlint 扫描异常退出（exit code ${code ?? 'unknown'}）。`,
            500,
          ),
        );
        return;
      }
      resolvePromise(rawOut);
    });
  });

  const parsed = parseOxlintJsonOutput(stdout, projectRoot);
  return {
    ...parsed,
    durationMs: Math.max(0, Date.now() - startedAt),
  };
}
