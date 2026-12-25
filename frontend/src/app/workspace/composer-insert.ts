/**
 * @file 统一工作台插件向会话输入框插入文件引用与文本的纯函数逻辑。
 * @implementation 将插件传入的 contextPaths 与文本中的 `@path` / `` `@path:L9` `` 引用规范化为与 `@` 文件选择器一致的 Lexical 行内文件引用（`ComposerReference` kind='file'），避免反引号裸文本或样式割裂。
 * @updated 2026-12-25T09:10:00-08:00
 */
import type { ComposerReference } from '@shared/sessions/composer-references';

const MAX_COMPOSER_REFERENCES = 128;

// Matches either:
// 1. Backtick-wrapped file mention: `@path/to/file.ts` or `@path/to/file.ts:L9` or `@path/to/file.ts:L9-L25`
// 2. Bare file mention at token boundary: @path/to/file.ts or @file.ts:L9
const INLINE_FILE_MENTION_RE =
  /`@([a-zA-Z0-9_\-./]+(?::L\d+(?:-L\d+)?)?)`|(?:^|(?<=[\s(\["']))@([a-zA-Z0-9_\-./]+(?::L\d+(?:-L\d+)?)?)(?=[,.;:!?)\]"'\s]|$)/gu;

const FENCED_CODE_BLOCK_RE = /(```[\s\S]*?```|~~~[\s\S]*?~~~)/gu;

function hasTraversalSegment(rawPath: string): boolean {
  const withoutLine = rawPath.replace(/:L\d+(?:-L\d+)?$/u, '');
  return withoutLine
    .replace(/\\/gu, '/')
    .split('/')
    .some((segment) => segment === '..');
}

export function looksLikeFileReference(rawPath: string): boolean {
  if (!rawPath || rawPath.includes('\0') || hasTraversalSegment(rawPath)) {
    return false;
  }
  return rawPath.includes('/') || rawPath.includes('.') || /:L\d+(?:-L\d+)?$/u.test(rawPath);
}

function normalizePathToken(rawPath: string): string {
  const clean = rawPath.trim().replace(/\\/gu, '/').replace(/^\/+/u, '');
  if (!clean || clean.includes('\0') || hasTraversalSegment(clean)) {
    return '';
  }
  return `@${clean}`;
}

function shiftReferences(
  references: readonly ComposerReference[],
  offset: number,
): ComposerReference[] {
  if (offset === 0) return [...references];
  return references.map((ref) => ({
    ...ref,
    start: ref.start + offset,
    end: ref.end + offset,
  }));
}

function filterValidReferences(
  text: string,
  references: readonly ComposerReference[],
): ComposerReference[] {
  const valid: ComposerReference[] = [];
  let cursor = 0;
  for (const ref of references) {
    if (ref.start < cursor || ref.end <= ref.start || ref.end > text.length) continue;
    if (text.slice(ref.start, ref.end) !== ref.text) continue;
    valid.push(ref);
    cursor = ref.end;
    if (valid.length >= MAX_COMPOSER_REFERENCES) break;
  }
  return valid;
}

/**
 * 规范化插件插入的文本：在代码块之外，将 `` `@path` `` / `` `@path:L9` `` 剥离反引号，
 * 并提取所有行内 `@file` 引用为 `ComposerReference`（kind='file'）。
 */
export function normalizeInsertedComposerText(rawText: string): {
  readonly text: string;
  readonly references: readonly ComposerReference[];
} {
  if (!rawText) return { text: '', references: [] };

  const segments = rawText.split(FENCED_CODE_BLOCK_RE);
  let out = '';
  const refs: ComposerReference[] = [];

  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i] ?? '';
    if (!segment) continue;

    // Odd indices are fenced code blocks captured by FENCED_CODE_BLOCK_RE; leave untouched.
    if (i % 2 === 1) {
      out += segment;
      continue;
    }

    INLINE_FILE_MENTION_RE.lastIndex = 0;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = INLINE_FILE_MENTION_RE.exec(segment)) !== null) {
      const backtickedPath = match[1];
      const barePath = match[2];
      const targetPath = backtickedPath ?? barePath;
      if (!targetPath || !looksLikeFileReference(targetPath)) {
        continue;
      }

      if (match.index > lastIndex) {
        out += segment.slice(lastIndex, match.index);
      }

      const token = `@${targetPath}`;
      const start = out.length;
      out += token;
      refs.push({
        kind: 'file',
        start,
        end: out.length,
        text: token,
      });

      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < segment.length) {
      out += segment.slice(lastIndex);
    }
  }

  return { text: out, references: refs };
}

export interface WorkbenchComposerInsertInput {
  readonly text?: string;
  readonly contextPaths?: readonly string[];
  readonly mode?: 'append' | 'replace';
}

export interface WorkbenchComposerInsertResult {
  readonly text: string;
  readonly composerReferences: ComposerReference[] | undefined;
  readonly changed: boolean;
}

/**
 * 将插件传入的 contextPaths 与 text 合并进草稿，生成与 `@` 文件选择器一致的
 * 行内绿色文件引用节点（`ComposerReferenceNode`）。
 */
export function applyWorkbenchComposerInsert(
  draft: { readonly text: string; readonly composerReferences?: readonly ComposerReference[] },
  request: WorkbenchComposerInsertInput,
  maxTextLength: number,
): WorkbenchComposerInsertResult {
  const mode = request.mode ?? 'append';
  const baseText = mode === 'replace' ? '' : draft.text;
  const baseRefs =
    mode === 'replace' ? [] : filterValidReferences(baseText, draft.composerReferences ?? []);

  const normalizedText = request.text?.trim()
    ? normalizeInsertedComposerText(request.text)
    : { text: '', references: [] as readonly ComposerReference[] };

  const existingFileTokens = new Set(
    baseRefs.filter((ref) => ref.kind === 'file').map((ref) => ref.text),
  );
  const textFileTokens = new Set(
    normalizedText.references.filter((ref) => ref.kind === 'file').map((ref) => ref.text),
  );
  const textFileBaseTokens = new Set(
    normalizedText.references
      .filter((ref) => ref.kind === 'file')
      .map((ref) => ref.text.replace(/:L\d+(?:-L\d+)?$/u, '')),
  );

  const uniquePathTokens: string[] = [];
  const seenPathTokens = new Set<string>();
  for (const rawPath of request.contextPaths ?? []) {
    const token = normalizePathToken(rawPath);
    if (
      !token ||
      seenPathTokens.has(token) ||
      existingFileTokens.has(token) ||
      textFileTokens.has(token) ||
      textFileBaseTokens.has(token)
    ) {
      continue;
    }
    seenPathTokens.add(token);
    uniquePathTokens.push(token);
  }

  if (uniquePathTokens.length === 0 && !normalizedText.text) {
    return {
      text: draft.text,
      composerReferences: draft.composerReferences ? [...draft.composerReferences] : undefined,
      changed: false,
    };
  }

  let insertText = '';
  const insertRefs: ComposerReference[] = [];

  for (const [i, token] of uniquePathTokens.entries()) {
    if (i > 0) insertText += ' ';
    const start = insertText.length;
    insertText += token;
    insertRefs.push({
      kind: 'file',
      start,
      end: insertText.length,
      text: token,
    });
  }

  if (normalizedText.text) {
    if (insertText) {
      insertText += normalizedText.text.includes('\n') ? '\n' : ' ';
    }
    const textOffset = insertText.length;
    insertText += normalizedText.text;
    insertRefs.push(...shiftReferences(normalizedText.references, textOffset));
  } else if (insertText) {
    // Match native `@` file picker: append a trailing space so the user can type immediately.
    insertText += ' ';
  }

  let nextText: string;
  let nextRefs: ComposerReference[];

  if (mode === 'replace' || baseText.trim().length === 0) {
    nextText = insertText;
    nextRefs = insertRefs;
  } else if (!normalizedText.text && uniquePathTokens.length > 0) {
    // Appending inline file references to an existing draft: join inline with a single space.
    const needsSpace = !/\s$/u.test(baseText);
    const separator = needsSpace ? ' ' : '';
    const offset = baseText.length + separator.length;
    nextText = `${baseText}${separator}${insertText}`;
    nextRefs = [...baseRefs, ...shiftReferences(insertRefs, offset)];
  } else {
    const trimmedBase = baseText.replace(/\s+$/u, '');
    const retainedBaseRefs = filterValidReferences(trimmedBase, baseRefs);
    const separator = '\n\n';
    const offset = trimmedBase.length + separator.length;
    nextText = `${trimmedBase}${separator}${insertText}`;
    nextRefs = [...retainedBaseRefs, ...shiftReferences(insertRefs, offset)];
  }

  const boundedText = nextText.length > maxTextLength ? nextText.slice(0, maxTextLength) : nextText;
  const boundedRefs = filterValidReferences(boundedText, nextRefs);

  return {
    text: boundedText,
    composerReferences: boundedRefs.length > 0 ? boundedRefs : undefined,
    changed:
      boundedText !== draft.text ||
      JSON.stringify(boundedRefs) !== JSON.stringify(draft.composerReferences ?? []),
  };
}
