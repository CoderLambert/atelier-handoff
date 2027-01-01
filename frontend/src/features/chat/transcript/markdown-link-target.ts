/**
 * @file 解析对话 Markdown 链接目标，区分外部网页链接与工作区文件定位链接。
 * @implementation 识别 http(s) 网页地址与安全项目内路径（支持 :line[:column] 与 #Lline 锚点及项目内绝对路径归一化），阻断越界、控制字符与 .git 目录访问。
 * @updated 2027-01-01T18:28:00+08:00
 */
import { isSafeProjectRelativePath } from '@shared/ui-catalog';

export interface ChatFileLinkLocation {
  readonly line?: number;
  readonly column?: number;
}

interface ChatFileLinkTarget extends ChatFileLinkLocation {
  readonly path: string;
}

type ChatMarkdownLinkTarget =
  | { readonly kind: 'web'; readonly url: string }
  | ({ readonly kind: 'file' } & ChatFileLinkTarget)
  | { readonly kind: 'invalid'; readonly raw: string };

const MAX_LINE_OR_COLUMN = 10_000_000;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/u;
const HTTP_URL_RE = /^https?:\/\//iu;
const UNSUPPORTED_SCHEME_RE = /^(?:mailto:|javascript:|data:|vbscript:|file:|blob:)/iu;
const HASH_LINE_RE = /^L(\d+)(?:C(\d+))?(?:-L?\d+(?:C\d+)?)?$/iu;
const TRAILING_LINE_COL_RE = /^(.*):(\d+):(\d+)$/u;
const TRAILING_LINE_RE = /^(.*):(\d+)$/u;

function parsePositiveInt(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > MAX_LINE_OR_COLUMN) return undefined;
  return value;
}

function decodePathSafely(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function stripProjectPrefix(normalizedPath: string, projectPath?: string): string | null {
  if (!projectPath) return null;
  const normalizedRoot = projectPath.trim().replace(/\\+/gu, '/').replace(/\/+$/u, '');
  if (!normalizedRoot) return null;
  const prefix = `${normalizedRoot}/`;
  if (!normalizedPath.startsWith(prefix)) return null;
  return normalizedPath.slice(prefix.length);
}

export function parseChatMarkdownLinkTarget(
  rawHref: string,
  projectPath?: string,
): ChatMarkdownLinkTarget {
  const trimmed = rawHref.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) {
    return { kind: 'invalid', raw: trimmed };
  }
  if (HTTP_URL_RE.test(trimmed)) {
    return { kind: 'web', url: trimmed };
  }
  if (UNSUPPORTED_SCHEME_RE.test(trimmed) || trimmed.startsWith('#') || trimmed.startsWith('//')) {
    return { kind: 'invalid', raw: trimmed };
  }

  let body = trimmed;
  let hashLine: number | undefined;
  let hashColumn: number | undefined;
  const hashIndex = body.indexOf('#');
  if (hashIndex >= 0) {
    const hash = body.slice(hashIndex + 1);
    body = body.slice(0, hashIndex);
    const hashMatch = HASH_LINE_RE.exec(hash);
    if (hashMatch) {
      hashLine = parsePositiveInt(hashMatch[1]);
      hashColumn = parsePositiveInt(hashMatch[2]);
    }
  }

  const queryIndex = body.indexOf('?');
  if (queryIndex >= 0) {
    body = body.slice(0, queryIndex);
  }

  let line: number | undefined;
  let column: number | undefined;
  const lineColMatch = TRAILING_LINE_COL_RE.exec(body);
  if (lineColMatch?.[1]) {
    const parsedLine = parsePositiveInt(lineColMatch[2]);
    const parsedCol = parsePositiveInt(lineColMatch[3]);
    if (parsedLine !== undefined && parsedCol !== undefined) {
      body = lineColMatch[1];
      line = parsedLine;
      column = parsedCol;
    }
  } else {
    const lineMatch = TRAILING_LINE_RE.exec(body);
    if (lineMatch?.[1]) {
      const parsedLine = parsePositiveInt(lineMatch[2]);
      if (parsedLine !== undefined) {
        body = lineMatch[1];
        line = parsedLine;
      }
    }
  }

  if (line === undefined && hashLine !== undefined) {
    line = hashLine;
    column = hashColumn;
  }

  if (/%2e|%2f|%5c/iu.test(body)) {
    return { kind: 'invalid', raw: trimmed };
  }
  const decoded = decodePathSafely(body);
  if (!decoded || CONTROL_CHAR_RE.test(decoded)) {
    return { kind: 'invalid', raw: trimmed };
  }

  let candidate = decoded.replace(/\\+/gu, '/');
  if (candidate.startsWith('/') || /^[a-zA-Z]:/u.test(candidate)) {
    const relative = stripProjectPrefix(candidate, projectPath);
    if (!relative) return { kind: 'invalid', raw: trimmed };
    candidate = relative;
  }

  if (!isSafeProjectRelativePath(candidate)) {
    return { kind: 'invalid', raw: trimmed };
  }
  const segments = candidate.split('/').filter((segment) => segment && segment !== '.');
  if (segments.length === 0) {
    return { kind: 'invalid', raw: trimmed };
  }
  if (segments.some((segment) => segment.replace(/[. ]+$/u, '').toLowerCase() === '.git')) {
    return { kind: 'invalid', raw: trimmed };
  }

  return {
    kind: 'file',
    path: segments.join('/'),
    ...(line !== undefined ? { line } : {}),
    ...(column !== undefined ? { column } : {}),
  };
}
