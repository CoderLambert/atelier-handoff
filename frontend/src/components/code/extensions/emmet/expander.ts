/**
 * @file 提供 Emmet 缩写提取、展开、选区包裹（Wrap with Abbreviation）与设置解析工具。
 * @implementation 封装官方 emmet 的 extract/expand/resolveConfig，统一处理缩进自适应、片段占位符剥离与补全预览文案格式化。
 * @updated 2026-12-26T09:46:00-06:00
 */
import expandAbbreviation, { extract, resolveConfig } from 'emmet';
import type * as Monaco from 'monaco-editor';
import { detectEmbeddedBlockContext } from './context-scanner';
import {
  isHtmlOrSfcModel,
  isJsxCapableModel,
  normalizeJsxAttributes,
  shouldAllowJsxAbbreviation,
} from './jsx-normalize';

const MAX_INLINE_DETAIL_PREVIEW_LENGTH = 64;

export interface EmmetExtensionSettings {
  readonly triggerExpansionOnTab: boolean;
  readonly showAbbreviationSuggestions: boolean;
  readonly defaultLang: string;
}

export function parseEmmetSettings(raw: Readonly<Record<string, unknown>>): EmmetExtensionSettings {
  const rawLang = typeof raw.defaultLang === 'string' ? raw.defaultLang.trim() : '';
  return {
    triggerExpansionOnTab: raw.triggerExpansionOnTab !== false,
    showAbbreviationSuggestions: raw.showAbbreviationSuggestions !== false,
    defaultLang: rawLang || 'en',
  };
}

function snippetField(index: number, placeholder: string): string {
  return placeholder ? `\${${index}:${placeholder}}` : `\${${index}}`;
}

function buildMarkupConfig(
  isJsx: boolean,
  options?: {
    readonly indent?: string;
    readonly defaultLang?: string;
    readonly text?: string | string[];
  },
) {
  const indent = options?.indent ?? '  ';
  const lang = options?.defaultLang?.trim() || 'en';
  return resolveConfig({
    type: 'markup',
    syntax: isJsx ? 'jsx' : 'html',
    variables: { lang },
    ...(options?.text !== undefined ? { text: options.text } : {}),
    options: {
      'output.indent': indent,
      'output.field': snippetField,
      'output.selfClosingStyle': isJsx ? 'xhtml' : 'html',
    },
  });
}

function buildStyleConfig(lang: string, indent = '  ') {
  const syntax = lang === 'scss' ? 'scss' : lang === 'less' ? 'less' : 'css';
  return resolveConfig({
    type: 'stylesheet',
    syntax,
    options: {
      'output.indent': indent,
      'output.field': snippetField,
    },
  });
}

export function resolveModelIndent(model: Monaco.editor.ITextModel): string {
  if (typeof model.getOptions !== 'function') return '  ';
  const opts = model.getOptions();
  if (opts.insertSpaces === false) return '\t';
  const tabSize =
    typeof opts.tabSize === 'number' && Number.isFinite(opts.tabSize) && opts.tabSize > 0
      ? Math.min(8, Math.floor(opts.tabSize))
      : 2;
  return ' '.repeat(tabSize);
}

export function extractEmmet(
  lineText: string,
  column: number,
  isStyle: boolean,
): { readonly token: string; readonly startColumn: number; readonly endColumn: number } | null {
  const extracted = extract(lineText, column - 1, {
    type: isStyle ? 'stylesheet' : 'markup',
  });
  if (!extracted || !extracted.abbreviation) return null;
  return {
    token: extracted.abbreviation,
    startColumn: extracted.start + 1,
    endColumn: extracted.end + 1,
  };
}

export function indentMultilineText(text: string, leadingIndent: string): string {
  if (!leadingIndent) return text;
  const lines = text.split('\n');
  return lines.map((line, idx) => (idx === 0 ? line : `${leadingIndent}${line}`)).join('\n');
}

export function stripSnippetPlaceholders(text: string): string {
  return text.replace(/\$\{\d+:([^}]*)\}/gu, '$1').replace(/\$\{\d+\}|\$\d+/gu, '');
}

export function formatMarkupCompletionDetail(preview: string): string {
  if (!preview.includes('\n') && preview.length <= MAX_INLINE_DETAIL_PREVIEW_LENGTH) {
    return `Emmet: ${preview}`;
  }
  return 'Emmet Abbreviation';
}

export function expandEmmetAbbreviation(
  abbr: string,
  options: {
    readonly isJsx: boolean;
    readonly isStyle: boolean;
    readonly language?: string;
    readonly indent?: string;
    readonly defaultLang?: string;
    readonly allowBareKnownTag?: boolean;
    readonly wrapText?: string;
  },
): string | null {
  const trimmed = abbr.trim();
  if (!trimmed || trimmed.length > 160) return null;

  if (options.isStyle) {
    try {
      const expanded = expandAbbreviation(
        trimmed,
        buildStyleConfig(options.language ?? 'css', options.indent),
      );
      if (!expanded || expanded === trimmed) return null;
      return expanded;
    } catch {
      return null;
    }
  }

  if (options.isJsx && trimmed === 'frag') {
    const inner = options.wrapText ?? '${1}';
    return `<>${inner}</>`;
  }

  if (
    options.isJsx &&
    options.wrapText === undefined &&
    !shouldAllowJsxAbbreviation(trimmed, options.allowBareKnownTag)
  ) {
    return null;
  }

  try {
    const expanded = expandAbbreviation(
      trimmed,
      buildMarkupConfig(options.isJsx, {
        indent: options.indent,
        defaultLang: options.defaultLang,
        text: options.wrapText,
      }),
    );
    if (!expanded || expanded === trimmed) return null;
    return options.isJsx ? normalizeJsxAttributes(expanded) : expanded;
  } catch {
    return null;
  }
}

export function wrapSelectionWithEmmet(
  model: Monaco.editor.ITextModel,
  selection: Monaco.IRange,
  abbreviation: string,
  defaultLang = 'en',
): string | null {
  const lang = model.getLanguageId();
  if (lang === 'css' || lang === 'scss' || lang === 'less') return null;

  const isHtmlLike = isHtmlOrSfcModel(model);
  if (isHtmlLike) {
    const embedded = detectEmbeddedBlockContext(model, {
      lineNumber: selection.startLineNumber,
      column: selection.startColumn,
    } as Monaco.Position);
    if (embedded.mode !== 'markup') return null;
  }

  const isJsx = !isHtmlLike && isJsxCapableModel(model);
  if (!isHtmlLike && !isJsx) return null;

  const selected = model.getValueInRange(selection);
  const indent = resolveModelIndent(model);
  const firstLine = model.getLineContent(selection.startLineNumber);
  const leadingIndent = /^\s*/u.exec(firstLine)?.[0] ?? '';

  const dedented = selected
    .split('\n')
    .map((line) =>
      leadingIndent && line.startsWith(leadingIndent) ? line.slice(leadingIndent.length) : line,
    )
    .join('\n');

  let sentinel = '__ATELIER_EMMET_WRAP_CONTENT__';
  while (dedented.includes(sentinel)) {
    sentinel = `${sentinel}_X`;
  }

  const wrappedTemplate = expandEmmetAbbreviation(abbreviation, {
    isJsx,
    isStyle: false,
    indent,
    defaultLang,
    allowBareKnownTag: true,
    wrapText: sentinel,
  });
  if (!wrappedTemplate) return null;

  const cleanedTemplate = stripSnippetPlaceholders(wrappedTemplate);
  const sentinelIdx = cleanedTemplate.indexOf(sentinel);
  if (sentinelIdx === -1) {
    return indentMultilineText(cleanedTemplate, leadingIndent);
  }
  const lineStart = cleanedTemplate.lastIndexOf('\n', sentinelIdx) + 1;
  const innerIndentMatch = /^\s*/u.exec(cleanedTemplate.slice(lineStart, sentinelIdx));
  const innerIndent = innerIndentMatch?.[0] ?? '';
  const indentedInner = indentMultilineText(dedented, innerIndent);
  const assembled =
    cleanedTemplate.slice(0, sentinelIdx) +
    indentedInner +
    cleanedTemplate.slice(sentinelIdx + sentinel.length);
  return indentMultilineText(assembled, leadingIndent);
}
