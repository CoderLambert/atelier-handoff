/**
 * @file 组装无状态行内 AI 修复的最小安全上下文，并强制校验工作区路径边界与敏感文件黑名单。
 * @implementation 抽取文件顶层完整 import 块（上限 120 行 / 4 KB）、违规行前后 ±40 行窗口与 referenceFiles 导出签名摘要（≤ 2 KB），并对仓库规则提示词包裹 <untrusted_repo_rule_hint> 围栏。
 * @updated 2026-12-27T10:14:00-08:00
 */
import { readFile, realpath } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { AST_FIX_ERROR_CODES, type AstFixRequest } from '#shared/code-actions/ast-fix.js';
import { AppError } from '#shared/errors.js';
import { loadAstRuleCatalog, normalizeCanonicalRuleId } from '#server/modules/ast-rules/index.js';
import { isAstDryRunVirtualPath } from '#server/modules/lsp/index.js';

const MAX_IMPORT_LINES = 120;
const MAX_IMPORT_BYTES = 4_096;
const WINDOW_RADIUS_LINES = 40;
const MAX_REFERENCE_SUMMARY_BYTES = 2_048;

const SENSITIVE_BASENAME_PATTERNS: readonly RegExp[] = [
  /^\.env(?:\..+)?$/iu,
  /\.(?:pem|key|p12|pfx|jks|keystore)$/iu,
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?$/iu,
  /^(?:credentials|secrets?)(?:\..+)?$/iu,
  /^\.npmrc$/iu,
  /^\.netrc$/iu,
];

const SENSITIVE_PATH_PATTERNS: readonly RegExp[] = [/(?:^|\/)\.git\/config$/iu];

export interface AstFixContext {
  readonly filePath: string;
  readonly languageHint: string;
  readonly importBlock: string;
  readonly violationWindow: string;
  readonly windowStartLine: number;
  readonly windowEndLine: number;
  readonly untrustedRuleHint: string;
  readonly referenceSummaries: string;
}

export interface BuildAstFixContextParams {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly request: AstFixRequest;
}

function isInsideRoot(candidateReal: string, rootReal: string): boolean {
  const rel = relative(rootReal, candidateReal);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function isSensitiveRelativePath(normalizedRel: string): boolean {
  const base = basename(normalizedRel);
  if (SENSITIVE_BASENAME_PATTERNS.some((re) => re.test(base))) return true;
  return SENSITIVE_PATH_PATTERNS.some((re) => re.test(normalizedRel));
}

async function resolveNearestRealPath(targetAbs: string): Promise<string | null> {
  let cursor = targetAbs;
  for (let i = 0; i < 64; i += 1) {
    try {
      return await realpath(cursor);
    } catch {
      const parent = dirname(cursor);
      if (parent === cursor) return null;
      cursor = parent;
    }
  }
  return null;
}

export async function validateAstFixFilePath(
  projectRoot: string,
  rawFilePath: string,
): Promise<string> {
  if (!rawFilePath || rawFilePath.includes('\0')) {
    throw new AppError(AST_FIX_ERROR_CODES.INVALID_PATH, '文件路径非法。', 400);
  }
  const normalized = rawFilePath.replace(/\\/gu, '/');
  if (
    normalized.startsWith('/') ||
    /^[a-zA-Z]:/u.test(normalized) ||
    isAstDryRunVirtualPath(normalized)
  ) {
    throw new AppError(AST_FIX_ERROR_CODES.INVALID_PATH, '文件路径包含非法前缀或绝对路径。', 400);
  }
  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    throw new AppError(AST_FIX_ERROR_CODES.INVALID_PATH, '文件路径不得包含越界或空路径段。', 400);
  }
  if (isSensitiveRelativePath(normalized)) {
    throw new AppError(AST_FIX_ERROR_CODES.INVALID_PATH, '敏感文件禁止执行行内 AI 修复。', 400);
  }

  const rootReal = await realpath(projectRoot);
  const candidateAbs = resolve(rootReal, normalized);
  if (!isInsideRoot(candidateAbs, rootReal)) {
    throw new AppError(AST_FIX_ERROR_CODES.INVALID_PATH, '文件路径越出项目工作区。', 400);
  }
  const nearestReal = await resolveNearestRealPath(candidateAbs);
  if (!nearestReal || !isInsideRoot(nearestReal, rootReal)) {
    throw new AppError(AST_FIX_ERROR_CODES.INVALID_PATH, '符号链接路径越出项目工作区。', 400);
  }
  return normalized;
}

export function wrapUntrustedRuleHint(rawHint: string): string {
  const sanitized = rawHint.replace(/<\s*\/\s*untrusted_repo_rule_hint\s*>/giu, '[tag-escaped]');
  return `<untrusted_repo_rule_hint>\n${sanitized}\n</untrusted_repo_rule_hint>`;
}

export function extractTopImportBlock(content: string): string {
  const lines = content.split(/\r?\n/u);
  let index = 0;

  while (index < lines.length && index < MAX_IMPORT_LINES) {
    const trimmed = (lines[index] ?? '').trim();
    if (trimmed === '' || trimmed.startsWith('//')) {
      index += 1;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      while (index < lines.length && !(lines[index] ?? '').includes('*/')) {
        index += 1;
      }
      index += 1;
      continue;
    }
    break;
  }

  const collected: string[] = [];
  let bytes = 0;

  while (index < lines.length && index < MAX_IMPORT_LINES) {
    const line = lines[index] ?? '';
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('//')) {
      index += 1;
      continue;
    }
    if (!/^import\b/u.test(trimmed)) break;
    const stmtLines: string[] = [line];
    let stmtComplete =
      trimmed.endsWith(';') ||
      /from\s+['"][^'"]+['"]\s*;?$/u.test(trimmed) ||
      /^import\s+['"][^'"]+['"]\s*;?$/u.test(trimmed);
    let cursor = index + 1;
    while (!stmtComplete && cursor < lines.length && cursor < MAX_IMPORT_LINES) {
      const nextLine = lines[cursor] ?? '';
      stmtLines.push(nextLine);
      const nextTrimmed = nextLine.trim();
      if (nextTrimmed.endsWith(';') || /from\s+['"][^'"]+['"]\s*;?$/u.test(nextTrimmed)) {
        stmtComplete = true;
      }
      cursor += 1;
    }
    const chunk = stmtLines.join('\n');
    const chunkBytes = Buffer.byteLength(chunk, 'utf8');
    if (bytes + chunkBytes > MAX_IMPORT_BYTES) break;
    collected.push(chunk);
    bytes += chunkBytes + 1;
    index = cursor;
  }

  return collected.join('\n');
}

export function extractViolationWindow(
  content: string,
  targetLine: number,
  radius = WINDOW_RADIUS_LINES,
): {
  readonly windowStartLine: number;
  readonly windowEndLine: number;
  readonly text: string;
} {
  const lines = content.split(/\r?\n/u);
  const clampedLine = Math.max(1, Math.min(lines.length, targetLine));
  const start = Math.max(1, clampedLine - radius);
  const end = Math.min(lines.length, clampedLine + radius);
  const numbered: string[] = [];
  for (let lineNo = start; lineNo <= end; lineNo += 1) {
    numbered.push(`${lineNo}: ${lines[lineNo - 1] ?? ''}`);
  }
  return {
    windowStartLine: start,
    windowEndLine: end,
    text: numbered.join('\n'),
  };
}

async function readReferenceSummaries(
  projectRoot: string,
  referenceFiles: readonly string[],
): Promise<string> {
  if (referenceFiles.length === 0) return '';
  const sections: string[] = [];
  let totalBytes = 0;

  for (const refPath of referenceFiles) {
    let safeRel: string;
    try {
      safeRel = await validateAstFixFilePath(projectRoot, refPath);
    } catch {
      continue;
    }
    let text: string;
    try {
      text = await readFile(join(projectRoot, safeRel), 'utf8');
    } catch {
      continue;
    }
    const exportLines = text
      .split(/\r?\n/u)
      .filter((line) => /^\s*export\s+(?:type|interface|function|const|class|enum)\b/u.test(line))
      .slice(0, 24);
    if (exportLines.length === 0) continue;
    const section = `// ${safeRel}\n${exportLines.join('\n')}`;
    const sectionBytes = Buffer.byteLength(section, 'utf8');
    if (totalBytes + sectionBytes > MAX_REFERENCE_SUMMARY_BYTES) break;
    sections.push(section);
    totalBytes += sectionBytes + 2;
  }

  return sections.join('\n\n');
}

export async function buildAstFixContext(params: BuildAstFixContextParams): Promise<AstFixContext> {
  const { projectId, projectRoot, request } = params;
  const safeFilePath = await validateAstFixFilePath(projectRoot, request.filePath);
  const importBlock = extractTopImportBlock(request.content);
  const win = extractViolationWindow(request.content, request.diagnostic.line);

  let ruleNote: string | undefined;
  let referenceFiles: readonly string[] = [];
  if (request.diagnostic.code !== undefined) {
    const codeStr = String(request.diagnostic.code);
    const canonical = normalizeCanonicalRuleId(codeStr);
    try {
      const catalog = await loadAstRuleCatalog(projectId, projectRoot);
      const matched = catalog.rules.find((r) => r.id === codeStr || r.canonicalId === canonical);
      if (matched) {
        ruleNote = matched.note;
        referenceFiles = matched.referenceFiles;
      }
    } catch {
      // Best-effort rule catalog enrichment; continue with diagnostic message alone.
    }
  }

  const rawHint = [
    `Rule: ${request.diagnostic.code ?? 'unknown'}`,
    `Message: ${request.diagnostic.message}`,
    ...(ruleNote ? [`Note: ${ruleNote}`] : []),
  ].join('\n');

  const referenceSummaries = await readReferenceSummaries(projectRoot, referenceFiles);

  return {
    filePath: safeFilePath,
    languageHint: extname(safeFilePath).replace(/^\./u, '') || 'ts',
    importBlock,
    violationWindow: win.text,
    windowStartLine: win.windowStartLine,
    windowEndLine: win.windowEndLine,
    untrustedRuleHint: wrapUntrustedRuleHint(rawHint),
    referenceSummaries,
  };
}
