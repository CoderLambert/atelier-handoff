/**
 * @file 宿主侧 Ripgrep（`rg --json`）工作区全文搜索引擎，自动尊重 `.gitignore` 与二进制过滤并提供受控超时与截断保护。
 * @implementation 通过 `--` 隔离查询参数与 `--glob=` 防止 flag 注入，默认排除规则置于末尾确保不可被 `include` 覆盖；使用 `StringDecoder` 安全流式解码多字节 UTF-8，按行复用 Buffer 换算 UTF-16 列号，并在未安装 `rg` 时静默返回 `null` 供调用方回退至 JS 遍历器。
 * @updated 2026-12-26T07:25:00-06:00
 */
import { spawn } from 'node:child_process';
import { relative, resolve, sep } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
export interface RipgrepSearchOptions {
  readonly query: string;
  readonly caseSensitive?: boolean;
  readonly regex?: boolean;
  readonly wholeWord?: boolean;
  readonly include?: string;
  readonly exclude?: string;
  readonly maxMatches?: number;
}

export interface RipgrepSearchMatch {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly matchText: string;
  readonly matchLength: number;
  readonly preview: string;
}

export interface RipgrepSearchResult {
  readonly query: string;
  readonly matches: readonly RipgrepSearchMatch[];
  readonly scannedFiles: number;
  readonly truncated: boolean;
  readonly truncatedReason: string | null;
  readonly engine: 'ripgrep';
}

export interface RipgrepListFilesResult {
  readonly files: readonly string[];
  readonly truncated: boolean;
  readonly engine: 'ripgrep' | 'git' | 'walk';
}

const DEFAULT_MAX_MATCHES = 100;
const HARD_MAX_MATCHES = 200;
const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_STDOUT_BYTES = 8 * 1024 * 1024;
const MAX_PREVIEW_CHARS = 180;

const DEFAULT_EXCLUDED_GLOBS = [
  '!.git/**',
  '!**/.git/**',
  '!node_modules/**',
  '!**/node_modules/**',
  '!.env',
  '!.env.*',
  '!**/.env',
  '!**/.env.*',
] as const;

export interface RipgrepSearchParams extends RipgrepSearchOptions {
  readonly projectRoot: string;
  readonly rgCommand?: string;
  readonly timeoutMs?: number;
  readonly isPathAllowed?: (relativePath: string) => boolean;
}

function splitGlobList(raw: string | undefined): string[] {
  if (!raw) return [];
  const items: string[] = [];
  let current = '';
  let braceDepth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '{') {
      braceDepth += 1;
      current += ch;
    } else if (ch === '}' && braceDepth > 0) {
      braceDepth -= 1;
      current += ch;
    } else if (ch === ',' && braceDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) items.push(trimmed);
      current = '';
    } else if (ch !== undefined) {
      current += ch;
    }
  }
  const tail = current.trim();
  if (tail) items.push(tail);
  return items;
}

export function utf8ByteOffsetToCharIndex(text: string, byteOffset: number, buf?: Buffer): number {
  if (byteOffset <= 0) return 0;
  const lineBuf = buf ?? Buffer.from(text, 'utf8');
  if (byteOffset >= lineBuf.length) return text.length;
  return lineBuf.subarray(0, byteOffset).toString('utf8').length;
}

export function isMultilineRipgrepQuery(query: string, regex = false): boolean {
  if (query.includes('\n') || query.includes('\r')) return true;
  if (!regex) return false;
  return /(?:^|[^\\])(?:\\\\)*\\(?:n|r|s|R)/u.test(query);
}

export function buildRipgrepArgs(options: {
  readonly query: string;
  readonly caseSensitive?: boolean;
  readonly regex?: boolean;
  readonly wholeWord?: boolean;
  readonly include?: string;
  readonly exclude?: string;
}): string[] {
  const normalizedQuery = options.query.replace(/\r\n/gu, '\n');
  const args: string[] = [
    '--json',
    '--no-heading',
    '--with-filename',
    '--line-number',
    '--column',
    '--max-filesize',
    '256K',
  ];

  args.push(options.caseSensitive ? '--case-sensitive' : '--ignore-case');
  if (!options.regex) {
    args.push('--fixed-strings');
  }
  if (options.wholeWord) {
    args.push('--word-regexp');
  }
  if (isMultilineRipgrepQuery(normalizedQuery, Boolean(options.regex))) {
    args.push('--multiline', '--crlf');
  }

  // Emit user include -> user exclude -> default exclusions LAST so later ripgrep
  // `--glob=` flags always take precedence and cannot be bypassed by `include: '**/*'`.
  for (const glob of splitGlobList(options.include)) {
    if (glob.startsWith('!')) {
      const clean = glob.slice(1).trim();
      if (clean) args.push(`--glob=!${clean}`);
    } else if (glob) {
      args.push(`--glob=${glob}`);
    }
  }
  for (const glob of splitGlobList(options.exclude)) {
    const clean = glob.replace(/^!/u, '');
    if (clean) args.push(`--glob=!${clean}`);
  }
  for (const glob of DEFAULT_EXCLUDED_GLOBS) {
    args.push(`--glob=${glob}`);
  }

  // Terminate options before query so patterns starting with `-` are never treated as CLI flags.
  args.push('--', normalizedQuery, '.');
  return args;
}

function normalizeRelativeMatchPath(projectRoot: string, rawPath: string): string | null {
  const cleaned = rawPath.replace(/\\/gu, '/').replace(/^\.\//u, '');
  if (!cleaned || cleaned.startsWith('/') || cleaned.startsWith('../') || cleaned === '..') {
    return null;
  }
  const abs = resolve(projectRoot, cleaned);
  const rel = relative(projectRoot, abs);
  if (!rel || rel.startsWith('..') || rel.includes(`..${sep}`)) {
    return null;
  }
  return rel.replace(/\\/gu, '/');
}

interface RipgrepSubmatchJson {
  readonly match?: { readonly text?: string };
  readonly start?: number;
  readonly end?: number;
}

interface RipgrepMatchDataJson {
  readonly path?: { readonly text?: string };
  readonly lines?: { readonly text?: string };
  readonly line_number?: number;
  readonly submatches?: readonly RipgrepSubmatchJson[];
  readonly stats?: { readonly searches?: number };
}

interface RipgrepEventJson {
  readonly type?: string;
  readonly data?: RipgrepMatchDataJson;
}

export function parseRipgrepJsonLine(
  line: string,
  projectRoot: string,
  isPathAllowed?: (relativePath: string) => boolean,
): {
  readonly path?: string;
  readonly matches: readonly RipgrepSearchMatch[];
  readonly summarySearches?: number;
} | null {
  if (!line.trim()) return null;
  let parsed: RipgrepEventJson;
  try {
    parsed = JSON.parse(line) as RipgrepEventJson;
  } catch {
    return null;
  }
  if (parsed.type === 'summary' && typeof parsed.data?.stats?.searches === 'number') {
    return { matches: [], summarySearches: parsed.data.stats.searches };
  }
  if (parsed.type !== 'match' || !parsed.data) return null;

  const rawPath = parsed.data.path?.text;
  const lineNumber = parsed.data.line_number;
  const rawLineText = parsed.data.lines?.text;
  const submatches = parsed.data.submatches;
  if (
    typeof rawPath !== 'string' ||
    typeof lineNumber !== 'number' ||
    typeof rawLineText !== 'string' ||
    !Array.isArray(submatches)
  ) {
    return null;
  }

  const relPath = normalizeRelativeMatchPath(projectRoot, rawPath);
  if (!relPath) return null;
  if (isPathAllowed && !isPathAllowed(relPath)) return null;

  const cleanLine = rawLineText.replace(/\r?\n$/u, '');
  const lineBuf = Buffer.from(cleanLine, 'utf8');
  const firstLine = cleanLine.includes('\n')
    ? (cleanLine.split(/\r?\n/u)[0] ?? cleanLine)
    : cleanLine;
  const preview = firstLine.trim().slice(0, MAX_PREVIEW_CHARS);
  const hits: RipgrepSearchMatch[] = [];

  for (const sub of submatches) {
    const startByte = typeof sub.start === 'number' ? sub.start : 0;
    const endByte = typeof sub.end === 'number' ? sub.end : startByte;
    const startChar = utf8ByteOffsetToCharIndex(cleanLine, startByte, lineBuf);
    const endChar = utf8ByteOffsetToCharIndex(cleanLine, endByte, lineBuf);
    const matchText =
      typeof sub.match?.text === 'string'
        ? sub.match.text
        : cleanLine.slice(startChar, Math.max(startChar, endChar));
    hits.push({
      path: relPath,
      line: Math.max(1, lineNumber),
      column: startChar + 1,
      matchText,
      matchLength: Math.max(0, endChar - startChar),
      preview,
    });
  }

  return { path: relPath, matches: hits };
}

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

export interface RipgrepListFilesParams {
  readonly projectRoot: string;
  readonly maxFiles?: number;
  readonly rgCommand?: string;
  readonly timeoutMs?: number;
  readonly isPathAllowed?: (relativePath: string) => boolean;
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
