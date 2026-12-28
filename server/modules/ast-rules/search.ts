/**
 * @file 提供面向代码工作台的 ast-grep 工作区结构化搜索与安全替换服务。
 * @implementation 复用 execAstGrepProcess、resolveBundledAstGrepBinary、toOneBasedLspRange 与共享 HTTP 只读路径校验，支持组合语言族并行扫描、include/exclude glob 过滤、宽泛模式熔断、真实元变量重写预览、单条乐观锁替换与脏文件跳过保护。
 * @updated 2026-12-28T03:14:00-08:00
 */
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import {
  DEFAULT_AST_SEARCH_MAX_MATCHES,
  DEFAULT_AST_SEARCH_TIMEOUT_MS,
  astReplaceResponseSchema,
  astSearchResponseSchema,
  type AstReplaceRequest,
  type AstReplaceResponse,
  type AstSearchLanguage,
  type AstSearchMatch,
  type AstSearchRequest,
  type AstSearchResponse,
} from '#shared/ast-rules/index.js';
import { AppError } from '#shared/errors.js';
import { resolveBundledAstGrepBinary } from './binary.js';
import { execAstGrepProcess } from './process.js';
import {
  normalizeReadOnlyProjectRelativePath,
  resolveReadOnlyProjectFile,
  toOneBasedLspRange,
} from './runner.js';

const MAX_AST_SEARCH_STDOUT_BYTES = 4 * 1024 * 1024;
const BARE_METAVAR_RE = /^\s*(?:\$\$\$[A-Z0-9_]*|\$[A-Z0-9_]+|_[A-Z0-9_]*)\s*$/u;

const sgRunPositionSchema = z.looseObject({
  line: z.number().int().min(0),
  column: z.number().int().min(0),
});

const sgRunMatchSchema = z.looseObject({
  file: z.string().min(1),
  text: z.string(),
  lines: z.string().optional(),
  replacement: z.string().optional(),
  language: z.string().optional(),
  range: z.looseObject({
    start: sgRunPositionSchema,
    end: sgRunPositionSchema,
  }),
});

const sgRunMatchesSchema = z.array(sgRunMatchSchema);

export interface SearchAstWorkspaceParams {
  readonly projectRoot: string;
  readonly request: AstSearchRequest;
  readonly signal?: AbortSignal;
  readonly binaryPath?: string | null;
  readonly resolveBinary?: () => string;
  readonly targetPaths?: readonly string[];
  readonly skipMatchCap?: boolean;
}

export interface ReplaceAstWorkspaceParams {
  readonly projectRoot: string;
  readonly request: AstReplaceRequest;
  readonly signal?: AbortSignal;
  readonly binaryPath?: string | null;
}

/**
 * Rejects empty or bare metavariable-only patterns (e.g. `$A`, `$$$`, `$$$ARGS`)
 * that would match every AST node in a large repository.
 */
export function isOverlyBroadAstPattern(pattern: string): boolean {
  const stripped = pattern.trim().replace(/^[\s(;]+|[\s);]+$/gu, '');
  if (!stripped) return true;
  return BARE_METAVAR_RE.test(stripped);
}

/**
 * Expands composite IDE language selections into concrete ast-grep `--lang` grammars.
 */
export function expandAstSearchLanguages(language: AstSearchLanguage): readonly string[] {
  switch (language) {
    case 'ts-tsx':
      return ['typescript', 'tsx'];
    case 'js-jsx':
      return ['javascript', 'jsx'];
    default:
      return [language];
  }
}

function compileGlobList(rawList: string | undefined): readonly RegExp[] {
  if (!rawList || !rawList.trim()) return [];
  const parts = rawList
    .split(/[\n,]+/u)
    .map((item) => item.trim())
    .filter(Boolean);
  const regexes: RegExp[] = [];
  for (const raw of parts) {
    const cleaned = raw.replaceAll('\\', '/').replace(/^\.\//u, '');
    let pattern = '';
    for (let i = 0; i < cleaned.length; i += 1) {
      const ch = cleaned[i];
      if (ch === undefined) continue;
      if (ch === '*' && cleaned[i + 1] === '*') {
        if (cleaned[i + 2] === '/') {
          pattern += '(?:.*/)?';
          i += 2;
        } else {
          pattern += '.*';
          i += 1;
        }
      } else if (ch === '*') {
        pattern += '[^/]*';
      } else if (ch === '?') {
        pattern += '[^/]';
      } else if (/[.+^${}()|[\]\\]/u.test(ch)) {
        pattern += `\\${ch}`;
      } else {
        pattern += ch;
      }
    }
    const anchored = cleaned.includes('/') ? `^${pattern}$` : `(?:^|/)${pattern}$`;
    try {
      regexes.push(new RegExp(anchored, 'iu'));
    } catch {
      // Ignore malformed user glob fragment.
    }
  }
  return regexes;
}

function matchesGlobFilters(
  relativePath: string,
  includeRes: readonly RegExp[],
  excludeRes: readonly RegExp[],
): boolean {
  if (includeRes.length > 0 && !includeRes.some((re) => re.test(relativePath))) {
    return false;
  }
  if (excludeRes.length > 0 && excludeRes.some((re) => re.test(relativePath))) {
    return false;
  }
  return true;
}

function computeLineStarts(content: string): readonly number[] {
  const starts: number[] = [0];
  for (let i = 0; i < content.length; i += 1) {
    if (content.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function utf16OffsetFromOneBased(
  lineStarts: readonly number[],
  contentLength: number,
  line: number,
  column: number,
): number | null {
  if (line < 1 || column < 1 || line > lineStarts.length) return null;
  const lineStart = lineStarts[line - 1];
  if (lineStart === undefined) return null;
  const offset = lineStart + (column - 1);
  if (offset < 0 || offset > contentLength) return null;
  return offset;
}

export async function searchAstWorkspace(
  params: SearchAstWorkspaceParams,
): Promise<AstSearchResponse> {
  const startedAt = Date.now();
  const { projectRoot, request, signal } = params;

  if (isOverlyBroadAstPattern(request.pattern)) {
    throw new AppError(
      'INVALID_INPUT',
      'AST 搜索模式过于宽泛，请包含具体的代码结构（例如 console.debug($$$ARGS)），避免仅使用单个通配符。',
      400,
    );
  }

  let binaryPath: string | null;
  if (params.binaryPath !== undefined) {
    binaryPath = params.binaryPath;
  } else {
    try {
      binaryPath = (params.resolveBinary ?? resolveBundledAstGrepBinary)();
    } catch (error) {
      if (error instanceof AppError && error.code === 'AST_RULES_BINARY_UNAVAILABLE') {
        binaryPath = null;
      } else {
        throw error;
      }
    }
  }
  if (!binaryPath) {
    return astSearchResponseSchema.parse({
      matches: [],
      scannedFiles: 0,
      truncated: false,
      truncatedReason: null,
      binaryUnavailable: true,
      durationMs: Math.max(0, Date.now() - startedAt),
    });
  }

  let realRoot: string;
  try {
    realRoot = await realpath(projectRoot);
  } catch {
    throw new AppError('NOT_FOUND', '项目目录不可用。', 404);
  }

  let safeTargets: string[] | undefined;
  if (params.targetPaths && params.targetPaths.length > 0) {
    safeTargets = [];
    for (const rawTarget of params.targetPaths) {
      const resolved = await resolveReadOnlyProjectFile(realRoot, rawTarget, { realRoot });
      if (!resolved) {
        throw new AppError('INVALID_INPUT', `文件路径无效或受限：${rawTarget}`, 400);
      }
      safeTargets.push(resolved.relativePath);
    }
  }

  const languages = expandAstSearchLanguages(request.language);
  const timeoutMs = request.timeoutMs ?? DEFAULT_AST_SEARCH_TIMEOUT_MS;
  const maxMatches = request.maxMatches ?? DEFAULT_AST_SEARCH_MAX_MATCHES;
  const includeRes = compileGlobList(request.include);
  const excludeRes = compileGlobList(request.exclude);

  const runResults = await Promise.all(
    languages.map(async (lang) => {
      const args = ['run', `--pattern=${request.pattern}`, '--lang', lang, '--json=compact'];
      if (request.rewrite !== undefined) {
        args.push(`--rewrite=${request.rewrite}`);
      }
      args.push('--', ...(safeTargets && safeTargets.length > 0 ? safeTargets : ['.']));
      const execResult = await execAstGrepProcess(binaryPath, args, {
        cwd: realRoot,
        timeoutMs,
        maxStdoutBytes: MAX_AST_SEARCH_STDOUT_BYTES,
        maxStderrBytes: 32_768,
        killOnStdoutLimit: true,
        abortMessage: 'AST search was aborted.',
        ...(signal ? { signal } : {}),
      });
      return { lang, execResult };
    }),
  );

  let timedOut = false;
  let truncated = false;
  let truncatedReason: 'maxMatches' | 'maxFiles' | 'timeout' | null = null;
  const seenKeys = new Set<string>();
  const matchedFiles = new Set<string>();
  const fileLinesCache = new Map<string, readonly string[] | null>();
  const matches: AstSearchMatch[] = [];

  for (const { lang, execResult } of runResults) {
    if (execResult.timedOut) {
      timedOut = true;
    }
    if (execResult.stdoutTruncated) {
      truncated = true;
      truncatedReason = 'maxMatches';
    }
    const rawStdout = execResult.stdout.trim();
    if (
      !execResult.timedOut &&
      !execResult.stdoutTruncated &&
      execResult.exitCode !== 0 &&
      execResult.exitCode !== 1 &&
      !rawStdout
    ) {
      const detail =
        execResult.stderr.trim().split('\n')[0] || 'ast-grep pattern execution failed.';
      throw new AppError('INVALID_INPUT', detail, 400);
    }
    if (!rawStdout) continue;

    let rawList: z.infer<typeof sgRunMatchesSchema>;
    try {
      rawList = sgRunMatchesSchema.parse(JSON.parse(rawStdout));
    } catch {
      if (execResult.stdoutTruncated) {
        // Recover complete leading JSON objects before the byte cap cut-off.
        const lastObjEnd = rawStdout.lastIndexOf('},');
        if (lastObjEnd > 0) {
          try {
            rawList = sgRunMatchesSchema.parse(
              JSON.parse(`${rawStdout.slice(0, lastObjEnd + 1)}]`),
            );
          } catch {
            continue;
          }
        } else {
          continue;
        }
      } else {
        continue;
      }
    }

    for (const item of rawList) {
      const safe = await resolveReadOnlyProjectFile(realRoot, item.file, { realRoot });
      if (!safe) continue;
      if (!matchesGlobFilters(safe.relativePath, includeRes, excludeRes)) continue;

      let sourceLines = fileLinesCache.get(safe.relativePath);
      if (sourceLines === undefined) {
        try {
          const text = await readFile(safe.absolutePath, 'utf8');
          sourceLines = text.replace(/\r\n?/gu, '\n').split('\n');
        } catch {
          sourceLines = null;
        }
        fileLinesCache.set(safe.relativePath, sourceLines);
      }
      if (!sourceLines) continue;

      const lspRange = toOneBasedLspRange(item.range, sourceLines);
      const dedupeKey = `${safe.relativePath}:${lspRange.line}:${lspRange.column}:${lspRange.endLine}:${lspRange.endColumn}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      matchedFiles.add(safe.relativePath);

      const previewLine =
        sourceLines[lspRange.line - 1] ?? item.lines?.split(/\r?\n/u)[0] ?? item.text;

      matches.push({
        path: safe.relativePath,
        line: lspRange.line,
        column: lspRange.column,
        endLine: lspRange.endLine,
        endColumn: lspRange.endColumn,
        matchText: item.text,
        preview: previewLine,
        ...(request.rewrite !== undefined ? { replacement: item.replacement ?? '' } : {}),
        language: item.language ?? lang,
      });
    }
  }

  matches.sort((a, b) => {
    if (a.path !== b.path) return a.path.localeCompare(b.path);
    if (a.line !== b.line) return a.line - b.line;
    return a.column - b.column;
  });

  let finalMatches = matches;
  if (!params.skipMatchCap && matches.length > maxMatches) {
    finalMatches = matches.slice(0, maxMatches);
    truncated = true;
    truncatedReason = 'maxMatches';
  } else if (timedOut) {
    truncated = true;
    truncatedReason = 'timeout';
  }

  return astSearchResponseSchema.parse({
    matches: finalMatches,
    scannedFiles: matchedFiles.size,
    truncated,
    truncatedReason,
    binaryUnavailable: false,
    durationMs: Math.max(0, Date.now() - startedAt),
  });
}

export async function replaceAstWorkspace(
  params: ReplaceAstWorkspaceParams,
): Promise<AstReplaceResponse> {
  const { projectRoot, request, signal } = params;

  if (isOverlyBroadAstPattern(request.pattern)) {
    throw new AppError(
      'INVALID_INPUT',
      'AST 替换模式过于宽泛，请包含具体的代码结构后再执行替换。',
      400,
    );
  }

  let realRoot: string;
  try {
    realRoot = await realpath(projectRoot);
  } catch {
    throw new AppError('NOT_FOUND', '项目目录不可用。', 404);
  }

  // Single-match optimistic concurrency replace
  if (request.singleMatch) {
    const target = request.singleMatch;
    const safe = await resolveReadOnlyProjectFile(realRoot, target.path, { realRoot });
    if (!safe) {
      throw new AppError('INVALID_INPUT', `文件路径无效或受限：${target.path}`, 400);
    }

    const content = await readFile(safe.absolutePath, 'utf8');
    const lineStarts = computeLineStarts(content);
    const startOffset = utf16OffsetFromOneBased(
      lineStarts,
      content.length,
      target.line,
      target.column,
    );
    const endOffset = utf16OffsetFromOneBased(
      lineStarts,
      content.length,
      target.endLine,
      target.endColumn,
    );
    if (startOffset === null || endOffset === null || endOffset < startOffset) {
      return astReplaceResponseSchema.parse({
        filesChanged: 0,
        replacements: 0,
        changedPaths: [],
        skippedPaths: [],
        conflict: true,
      });
    }
    const currentText = content.slice(startOffset, endOffset);
    if (currentText !== target.expectedText) {
      return astReplaceResponseSchema.parse({
        filesChanged: 0,
        replacements: 0,
        changedPaths: [],
        skippedPaths: [],
        conflict: true,
      });
    }

    const searchRes = await searchAstWorkspace({
      projectRoot: realRoot,
      binaryPath: params.binaryPath,
      signal,
      targetPaths: [safe.relativePath],
      skipMatchCap: true,
      request: {
        pattern: request.pattern,
        rewrite: request.rewrite,
        language: request.language,
      },
    });
    if (searchRes.binaryUnavailable) {
      throw new AppError(
        'AST_RULES_BINARY_UNAVAILABLE',
        '当前运行环境未检测到 ast-grep 二进制。',
        503,
      );
    }
    const matched = searchRes.matches.find(
      (m) =>
        m.path === safe.relativePath &&
        m.line === target.line &&
        m.column === target.column &&
        m.endLine === target.endLine &&
        m.endColumn === target.endColumn &&
        m.matchText === target.expectedText,
    );
    if (!matched) {
      return astReplaceResponseSchema.parse({
        filesChanged: 0,
        replacements: 0,
        changedPaths: [],
        skippedPaths: [],
        conflict: true,
      });
    }

    const nextContent =
      content.slice(0, startOffset) + (matched.replacement ?? '') + content.slice(endOffset);
    await writeFile(safe.absolutePath, nextContent, 'utf8');

    return astReplaceResponseSchema.parse({
      filesChanged: 1,
      replacements: 1,
      changedPaths: [safe.relativePath],
      skippedPaths: [],
      conflict: false,
    });
  }

  // Batch / per-file replace with skipPaths (dirty tab protection)
  const skipSet = new Set(
    (request.skipPaths ?? [])
      .map((p) => normalizeReadOnlyProjectRelativePath(p))
      .filter((p): p is string => Boolean(p)),
  );
  const allowedPathSet = request.paths
    ? new Set(
        request.paths.map((p) => {
          const normalized = normalizeReadOnlyProjectRelativePath(p);
          if (!normalized) {
            throw new AppError('INVALID_INPUT', `文件路径无效或受限：${p}`, 400);
          }
          return normalized;
        }),
      )
    : null;

  const searchRes = await searchAstWorkspace({
    projectRoot: realRoot,
    binaryPath: params.binaryPath,
    signal,
    request: {
      pattern: request.pattern,
      rewrite: request.rewrite,
      language: request.language,
      include: request.include,
      exclude: request.exclude,
      maxMatches: 500,
    },
  });

  if (searchRes.binaryUnavailable) {
    throw new AppError(
      'AST_RULES_BINARY_UNAVAILABLE',
      '当前运行环境未检测到 ast-grep 二进制。',
      503,
    );
  }
  const grouped = new Map<string, AstSearchMatch[]>();
  const actuallySkipped = new Set<string>();
  for (const match of searchRes.matches) {
    if (allowedPathSet && !allowedPathSet.has(match.path)) continue;
    if (skipSet.has(match.path)) {
      actuallySkipped.add(match.path);
      continue;
    }
    const list = grouped.get(match.path) ?? [];
    list.push(match);
    grouped.set(match.path, list);
  }

  const changedPaths: string[] = [];
  let totalReplacements = 0;

  for (const [relPath, fileMatches] of grouped.entries()) {
    const safe = await resolveReadOnlyProjectFile(realRoot, relPath, { realRoot });
    if (!safe) continue;
    const content = await readFile(safe.absolutePath, 'utf8');
    const lineStarts = computeLineStarts(content);

    const edits: Array<{ start: number; end: number; replacement: string }> = [];
    for (const m of fileMatches) {
      const start = utf16OffsetFromOneBased(lineStarts, content.length, m.line, m.column);
      const end = utf16OffsetFromOneBased(lineStarts, content.length, m.endLine, m.endColumn);
      if (start === null || end === null || end < start) continue;
      if (content.slice(start, end) !== m.matchText) continue;
      edits.push({ start, end, replacement: m.replacement ?? '' });
    }

    if (edits.length === 0) continue;

    // Sort descending by start offset and skip overlapping edits so earlier offsets stay valid.
    edits.sort((a, b) => b.start - a.start || b.end - a.end);
    let nextContent = content;
    let lastStart = Number.POSITIVE_INFINITY;
    let appliedCount = 0;
    for (const edit of edits) {
      if (edit.end > lastStart) continue;
      nextContent =
        nextContent.slice(0, edit.start) + edit.replacement + nextContent.slice(edit.end);
      lastStart = edit.start;
      appliedCount += 1;
    }

    if (appliedCount > 0 && nextContent !== content) {
      await writeFile(safe.absolutePath, nextContent, 'utf8');
      changedPaths.push(safe.relativePath);
      totalReplacements += appliedCount;
    }
  }

  return astReplaceResponseSchema.parse({
    filesChanged: changedPaths.length,
    replacements: totalReplacements,
    changedPaths,
    skippedPaths: [...actuallySkipped].sort(),
    conflict: false,
    truncated: searchRes.truncated,
  });
}
