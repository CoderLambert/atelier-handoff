/**
 * @file 封装 ast-grep 文件与标准输入扫描执行器，提供单源 UTF-16 1-based 坐标换算、大小上限、超时熔断与 HTTP 只读路径校验契约。
 * @implementation 复用统一子进程执行器 execAstGrepProcess、内置二进制解析、路径安全策略与规则元数据目录，统一输出符合 shared/ast-rules 契约的 AstScanMatch 列表。
 * @updated 2026-12-28T03:14:00-08:00
 */
import { lstat, readFile, realpath } from 'node:fs/promises';
import { extname, isAbsolute, posix, resolve } from 'node:path';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  astScanMatchSchema,
  type AstRuleLanguage,
  type AstScanMatch,
  type AstRuleSummary,
} from '#shared/ast-rules/types.js';
import { lspSeveritySchema, type LspRange } from '#shared/lsp/types.js';
import { sensitiveProjectPath } from '#server/infra/attachments/path-policy.js';
import { isPathInside } from '#server/infra/platform/path.js';
import { resolveBundledAstGrepBinary } from './binary.js';
import { discoverAstRulesConfig } from './config-discovery.js';
import { execAstGrepProcess } from './process.js';
import {
  loadIndexedAstRulesFromConfig,
  normalizeCanonicalRuleId,
  type IndexedAstRuleDocument,
} from './rule-catalog.js';

export const MAX_AST_SCAN_BYTES = 262_144;
export const DEFAULT_AST_SCAN_TIMEOUT_MS = 5_000;
const RESERVED_DRYRUN_PREFIX = '.__atelier_ast_dryrun_';

export interface AstGrepRawPosition {
  readonly line: number;
  readonly column: number;
}

export interface AstGrepRawRange {
  readonly start: AstGrepRawPosition;
  readonly end: AstGrepRawPosition;
}

export interface ReadOnlyProjectFileTarget {
  readonly relativePath: string;
  readonly absolutePath: string;
}

export interface ResolveReadOnlyProjectFileOptions {
  /** Pre-resolved realpath of projectRoot to avoid repeated realpath() calls in tight loops. */
  readonly realRoot?: string;
}

const sgPositionSchema = z.looseObject({
  line: z.number().int().min(0),
  column: z.number().int().min(0),
});

const sgMatchSchema = z.looseObject({
  ruleId: z.string().min(1),
  severity: lspSeveritySchema.optional(),
  message: z.string().min(1),
  note: z.string().nullable().optional(),
  replacement: z.string().optional(),
  range: z.looseObject({
    start: sgPositionSchema,
    end: sgPositionSchema,
  }),
});

const sgMatchesSchema = z.array(sgMatchSchema);

function scalarColumnToUtf16OneBased(lineText: string, scalarColumn: number): number {
  if (scalarColumn <= 0) return 1;
  return Array.from(lineText).slice(0, scalarColumn).join('').length + 1;
}

export function toOneBasedLspRange(
  sgRange: AstGrepRawRange,
  sourceLines: readonly string[],
): LspRange {
  const startLineText = sourceLines[sgRange.start.line] ?? '';
  const endLineText = sourceLines[sgRange.end.line] ?? '';
  return {
    line: sgRange.start.line + 1,
    column: scalarColumnToUtf16OneBased(startLineText, sgRange.start.column),
    endLine: sgRange.end.line + 1,
    endColumn: scalarColumnToUtf16OneBased(endLineText, sgRange.end.column),
  };
}

/**
 * Shared HTTP read-only relative path validator: rejects absolute paths, null bytes,
 * home prefixes, drive prefixes, `..` traversal, reserved dry-run prefixes, and sensitive paths.
 */
export function normalizeReadOnlyProjectRelativePath(filePath: string): string | null {
  if (
    !filePath ||
    filePath.includes('\0') ||
    filePath.startsWith('~') ||
    isAbsolute(filePath) ||
    /^[a-zA-Z]:/u.test(filePath)
  ) {
    return null;
  }
  const normalized = filePath.replaceAll('\\', '/');
  if (isAbsolute(normalized)) {
    return null;
  }
  const segments = normalized.split('/').filter((segment) => segment.length > 0 && segment !== '.');
  const canonical = segments.join('/');
  if (
    segments.length === 0 ||
    segments.includes('..') ||
    segments.some((segment) => segment.startsWith(RESERVED_DRYRUN_PREFIX)) ||
    sensitiveProjectPath(canonical)
  ) {
    return null;
  }
  return canonical;
}

/**
 * Shared HTTP read-only file resolver: enforces relative path validation, forbids symlinks and
 * root escapes (including via symlinked parent directories), and requires an existing regular file.
 */
export async function resolveReadOnlyProjectFile(
  projectRoot: string,
  filePath: string,
  options: ResolveReadOnlyProjectFileOptions = {},
): Promise<ReadOnlyProjectFileTarget | null> {
  const relativePath = normalizeReadOnlyProjectRelativePath(filePath);
  if (!relativePath) return null;

  let realRoot = options.realRoot;
  if (!realRoot) {
    try {
      realRoot = await realpath(projectRoot);
    } catch {
      return null;
    }
  }

  const candidate = resolve(realRoot, relativePath);
  if (!isPathInside(realRoot, candidate)) return null;

  try {
    const info = await lstat(candidate);
    if (info.isSymbolicLink() || !info.isFile()) return null;
    const realTarget = await realpath(candidate);
    if (!isPathInside(realRoot, realTarget)) return null;
    return { relativePath, absolutePath: realTarget };
  } catch {
    return null;
  }
}

function requireReadOnlyRelativePath(filePath: string): string {
  const normalized = normalizeReadOnlyProjectRelativePath(filePath);
  if (!normalized) {
    throw new AppError(
      'AST_FIX_INVALID_PATH',
      `Invalid or disallowed workspace file path: ${filePath}`,
      400,
    );
  }
  return normalized;
}

async function requireReadOnlyProjectFile(
  projectRoot: string,
  filePath: string,
): Promise<ReadOnlyProjectFileTarget> {
  const resolved = await resolveReadOnlyProjectFile(projectRoot, filePath);
  if (!resolved) {
    throw new AppError(
      'AST_FIX_INVALID_PATH',
      `Invalid or inaccessible workspace file path: ${filePath}`,
      400,
    );
  }
  return resolved;
}

function inferLanguageFromPath(filePath: string): AstRuleLanguage | undefined {
  switch (extname(filePath).toLowerCase()) {
    case '.ts':
    case '.mts':
    case '.cts':
      return 'typescript';
    case '.tsx':
      return 'tsx';
    case '.js':
    case '.mjs':
    case '.cjs':
      return 'javascript';
    case '.jsx':
      return 'jsx';
    case '.css':
      return 'css';
    case '.html':
    case '.htm':
      return 'html';
    default:
      return undefined;
  }
}

function buildMatchesFromJson(
  stdout: string,
  relativePath: string,
  sourceText: string,
  ruleMap: ReadonlyMap<string, AstRuleSummary>,
): AstScanMatch[] {
  const trimmed = stdout.trim();
  if (!trimmed) return [];
  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(trimmed);
  } catch {
    return [];
  }
  const rawMatches = sgMatchesSchema.safeParse(parsedUnknown);
  if (!rawMatches.success) return [];

  const sourceLines = sourceText.split(/\r?\n/u);
  const matches: AstScanMatch[] = [];
  for (const item of rawMatches.data) {
    const meta = ruleMap.get(item.ruleId);
    const range = toOneBasedLspRange(item.range, sourceLines);
    const fixStrategy = meta?.fixStrategy ?? 'ai-assisted';
    const deterministicEdit =
      fixStrategy === 'deterministic' && typeof item.replacement === 'string'
        ? { range, newText: item.replacement }
        : undefined;
    const note = meta?.note ?? (typeof item.note === 'string' ? item.note : undefined);

    matches.push(
      astScanMatchSchema.parse({
        ruleId: item.ruleId,
        canonicalRuleId: meta?.canonicalId ?? normalizeCanonicalRuleId(item.ruleId),
        diagnostic: {
          path: relativePath,
          line: range.line,
          column: range.column,
          endLine: range.endLine,
          endColumn: range.endColumn,
          severity: item.severity ?? meta?.severity ?? 'warning',
          code: item.ruleId,
          source: 'ast-grep',
          message: item.message,
        },
        fixStrategy,
        deterministicEdit,
        note,
        referenceFiles: meta?.referenceFiles ?? [],
      }),
    );
  }
  return matches;
}

export interface ScanFileWithAstGrepOptions {
  readonly projectRoot: string;
  readonly filePath: string;
  readonly timeoutMs?: number;
  readonly binaryPath?: string;
  readonly configPath?: string;
}

export async function scanFileWithAstGrep(
  options: ScanFileWithAstGrepOptions,
): Promise<AstScanMatch[]> {
  const { relativePath, absolutePath } = await requireReadOnlyProjectFile(
    options.projectRoot,
    options.filePath,
  );
  const info = await lstat(absolutePath);
  if (!info.isFile() || info.size > MAX_AST_SCAN_BYTES) {
    return [];
  }

  const binaryPath = options.binaryPath ?? resolveBundledAstGrepBinary();
  const configPath =
    options.configPath ?? (await discoverAstRulesConfig(options.projectRoot)).configPath;
  const indexed = await loadIndexedAstRulesFromConfig(configPath);
  const ruleMap = new Map(indexed.map((entry) => [entry.summary.id, entry.summary]));
  const sourceText = await readFile(absolutePath, 'utf8');

  let result;
  try {
    result = await execAstGrepProcess(
      binaryPath,
      ['scan', '--json=compact', '-c', configPath, absolutePath],
      {
        cwd: options.projectRoot,
        timeoutMs: options.timeoutMs ?? DEFAULT_AST_SCAN_TIMEOUT_MS,
      },
    );
  } catch {
    return [];
  }
  if (result.timedOut) return [];
  if (result.exitCode !== 0 && result.exitCode !== 1) return [];

  return buildMatchesFromJson(result.stdout, relativePath, sourceText, ruleMap).filter(
    (match) => !isPathIgnoredByRule(relativePath, ruleMap.get(match.ruleId)?.ignores ?? []),
  );
}

export interface ScanStdinWithAstGrepOptions {
  readonly projectRoot: string;
  readonly filePath: string;
  readonly content: string;
  readonly timeoutMs?: number;
  readonly binaryPath?: string;
  readonly configPath?: string;
  readonly signal?: AbortSignal;
}

function isPathIgnoredByRule(relativePath: string, ignores: readonly string[]): boolean {
  for (const pattern of ignores) {
    try {
      if (posix.matchesGlob(relativePath, pattern)) return true;
    } catch {
      // Ignore malformed glob patterns from external workspace rules.
    }
  }
  return false;
}

function selectRulesForTarget(
  indexed: readonly IndexedAstRuleDocument[],
  language: AstRuleLanguage,
  relativePath: string,
): IndexedAstRuleDocument[] {
  return indexed.filter(
    (entry) =>
      entry.summary.language === language &&
      !isPathIgnoredByRule(relativePath, entry.summary.ignores),
  );
}

export async function scanStdinWithAstGrep(
  options: ScanStdinWithAstGrepOptions,
): Promise<AstScanMatch[]> {
  const relativePath = requireReadOnlyRelativePath(options.filePath);
  if (Buffer.byteLength(options.content, 'utf8') > MAX_AST_SCAN_BYTES) {
    return [];
  }

  const language = inferLanguageFromPath(relativePath);
  if (!language) return [];

  const binaryPath = options.binaryPath ?? resolveBundledAstGrepBinary();
  const configPath =
    options.configPath ?? (await discoverAstRulesConfig(options.projectRoot)).configPath;
  const indexed = await loadIndexedAstRulesFromConfig(configPath);
  const matchingRules = selectRulesForTarget(indexed, language, relativePath);
  if (matchingRules.length === 0) return [];

  const ruleMap = new Map(matchingRules.map((entry) => [entry.summary.id, entry.summary]));
  const inlineRules = matchingRules.map((entry) => entry.rawYaml.trim()).join('\n---\n');

  let result;
  try {
    result = await execAstGrepProcess(
      binaryPath,
      ['scan', '--stdin', '--json=compact', '--inline-rules', inlineRules],
      {
        cwd: options.projectRoot,
        timeoutMs: options.timeoutMs ?? DEFAULT_AST_SCAN_TIMEOUT_MS,
        stdin: options.content,
        ...(options.signal ? { signal: options.signal } : {}),
      },
    );
  } catch {
    return [];
  }
  if (result.timedOut) return [];
  if (result.exitCode !== 0 && result.exitCode !== 1) return [];

  return buildMatchesFromJson(result.stdout, relativePath, options.content, ruleMap);
}
