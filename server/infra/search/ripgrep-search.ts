/**
 * @file 宿主侧 Ripgrep（`rg --json` / `rg --files`）流式搜索与文件索引执行器。
 * @implementation 使用 `StringDecoder` 安全流式解码多字节 UTF-8，实施超时与输出字节上限保护，并在未安装 `rg` 时静默返回 `null` 供调用方回退至 JS 遍历器。
 * @updated 2026-12-26T07:30:00-06:00
 */
import { spawn } from 'node:child_process';
import { relative, resolve, sep } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import {
  buildRipgrepArgs,
  DEFAULT_EXCLUDED_GLOBS,
  isMultilineRipgrepQuery,
  parseRipgrepJsonLine,
  utf8ByteOffsetToCharIndex,
} from './ripgrep-protocol.js';
import type {
  RipgrepListFilesParams,
  RipgrepListFilesResult,
  RipgrepSearchMatch,
  RipgrepSearchOptions,
  RipgrepSearchParams,
  RipgrepSearchResult,
} from './types.js';

export {
  buildRipgrepArgs,
  isMultilineRipgrepQuery,
  parseRipgrepJsonLine,
  utf8ByteOffsetToCharIndex,
  type RipgrepListFilesParams,
  type RipgrepListFilesResult,
  type RipgrepSearchMatch,
  type RipgrepSearchOptions,
  type RipgrepSearchParams,
  type RipgrepSearchResult,
};

const DEFAULT_MAX_MATCHES = 100;
const HARD_MAX_MATCHES = 200;
const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_STDOUT_BYTES = 8 * 1024 * 1024;

export async function runRipgrepSearch(
  params: RipgrepSearchParams,
): Promise<RipgrepSearchResult | null> {
  const query = params.query.trim();
  if (!query) {
    return {
      query: '',
      matches: [],
      scannedFiles: 0,
      truncated: false,
      truncatedReason: null,
      engine: 'ripgrep',
    };
  }

  const maxMatches = Math.max(
    1,
    Math.min(HARD_MAX_MATCHES, Number(params.maxMatches) || DEFAULT_MAX_MATCHES),
  );
  const timeoutMs = Math.max(500, params.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const rgCommand = params.rgCommand ?? 'rg';
  const args = buildRipgrepArgs({
    query,
    caseSensitive: params.caseSensitive,
    regex: params.regex,
    wholeWord: params.wholeWord,
    include: params.include,
    exclude: params.exclude,
  });

  return new Promise((resolvePromise) => {
    let settled = false;
    let totalBytes = 0;
    let remainder = '';
    let truncated = false;
    let truncatedReason: string | null = null;
    let summarySearches: number | undefined;
    const decoder = new StringDecoder('utf8');
    const matches: RipgrepSearchMatch[] = [];
    const matchedFiles = new Set<string>();

    const child = spawn(rgCommand, args, {
      cwd: params.projectRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const killChild = () => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore kill failures on already-exited process.
      }
    };

    const currentScannedFiles = () => summarySearches ?? matchedFiles.size;

    const finish = (result: RipgrepSearchResult | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise(result);
    };

    const timer = setTimeout(() => {
      truncated = true;
      truncatedReason = 'timeout';
      killChild();
      finish({
        query,
        matches,
        scannedFiles: currentScannedFiles(),
        truncated,
        truncatedReason,
        engine: 'ripgrep',
      });
    }, timeoutMs);

    const processLine = (line: string) => {
      const parsed = parseRipgrepJsonLine(line, params.projectRoot, params.isPathAllowed);
      if (!parsed) return;
      if (parsed.summarySearches !== undefined) {
        summarySearches = parsed.summarySearches;
        return;
      }
      if (matches.length >= maxMatches) return;
      if (parsed.path) matchedFiles.add(parsed.path);
      for (const hit of parsed.matches) {
        matches.push(hit);
        if (matches.length >= maxMatches) {
          truncated = true;
          truncatedReason = 'maxMatches';
          killChild();
          break;
        }
      }
    };

    child.stdout.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_STDOUT_BYTES) {
        truncated = true;
        truncatedReason = 'maxMatches';
        killChild();
        finish({
          query,
          matches,
          scannedFiles: currentScannedFiles(),
          truncated,
          truncatedReason,
          engine: 'ripgrep',
        });
        return;
      }
      const text = remainder + decoder.write(chunk);
      const lines = text.split('\n');
      remainder = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
        if (matches.length >= maxMatches) break;
      }
    });

    // Drain stderr so child never stalls on pipe buffer.
    child.stderr.on('data', () => undefined);

    child.on('error', () => {
      // Binary not installed (ENOENT) or cannot spawn -> let caller fall back to JS walker.
      finish(null);
    });

    child.on('close', (code) => {
      if (settled) return;
      const tail = remainder + decoder.end();
      if (tail.trim()) {
        for (const line of tail.split('\n')) {
          processLine(line);
        }
      }
      // ripgrep exit codes: 0 = matches found, 1 = no matches, 2 = error (e.g. invalid regex / I/O).
      if (truncated || code === 0 || code === 1) {
        finish({
          query,
          matches,
          scannedFiles: currentScannedFiles(),
          truncated,
          truncatedReason,
          engine: 'ripgrep',
        });
        return;
      }
      finish(null);
    });
  });
}

const DEFAULT_MAX_LIST_FILES = 5_000;
const HARD_MAX_LIST_FILES = 20_000;

export function runRipgrepListFiles(
  params: RipgrepListFilesParams,
): Promise<RipgrepListFilesResult | null> {
  const maxFiles = Math.max(
    1,
    Math.min(HARD_MAX_LIST_FILES, Math.floor(params.maxFiles ?? DEFAULT_MAX_LIST_FILES)),
  );
  const timeoutMs = Math.max(500, params.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const rgCommand = params.rgCommand ?? 'rg';
  const args = ['--files', '--hidden', '--no-messages'];
  for (const glob of DEFAULT_EXCLUDED_GLOBS) {
    args.push(`--glob=${glob}`);
  }
  args.push('--', '.');

  return new Promise((resolvePromise) => {
    let settled = false;
    let totalBytes = 0;
    let truncated = false;
    let remainder = '';
    const files: string[] = [];
    const decoder = new StringDecoder('utf8');

    const child = spawn(rgCommand, args, {
      cwd: params.projectRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const killChild = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore already-exited child.
      }
    };

    const finish = (result: RipgrepListFilesResult | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise(result);
    };

    const timer = setTimeout(() => {
      truncated = true;
      killChild();
      finish({ files, truncated: true, engine: 'ripgrep' });
    }, timeoutMs);
    timer.unref?.();

    const processLine = (rawLine: string) => {
      const trimmed = rawLine.replace(/\r$/u, '').trim();
      if (!trimmed) return;
      const absPath = resolve(params.projectRoot, trimmed);
      const relPosix = relative(params.projectRoot, absPath).split(sep).join('/');
      if (!relPosix || relPosix.startsWith('../') || relPosix === '..') return;
      if (params.isPathAllowed && !params.isPathAllowed(relPosix)) return;
      if (files.length >= maxFiles) {
        truncated = true;
        killChild();
        return;
      }
      files.push(relPosix);
    };

    child.stdout.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_STDOUT_BYTES) {
        truncated = true;
        killChild();
        finish({ files, truncated: true, engine: 'ripgrep' });
        return;
      }
      const text = remainder + decoder.write(chunk);
      const lines = text.split('\n');
      remainder = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
        if (truncated) break;
      }
    });

    child.stderr.on('data', () => undefined);

    child.on('error', () => {
      finish(null);
    });

    child.on('close', (code) => {
      if (settled) return;
      const tail = remainder + decoder.end();
      if (tail.trim() && !truncated) {
        for (const line of tail.split('\n')) {
          processLine(line);
          if (truncated) break;
        }
      }
      if (truncated || code === 0 || code === 1) {
        finish({ files, truncated, engine: 'ripgrep' });
        return;
      }
      finish(null);
    });
  });
}
