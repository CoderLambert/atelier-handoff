/**
 * @file 将代码片段元信息格式化为 Monaco Suggest 详情面板可读的结构化 Markdown 文档。
 * @implementation 顶部按需展示 LSP 风格的自动导入提示（仅列当前文件缺失项），随后展示分类/包名、转义后的官方说明、展开后的实际代码预览、使用注意项、调用示例与严格编码的安全官方文档链接；严禁设置 isTrusted，杜绝外部插件注入 Markdown 链接、图片或 command URI。
 * @updated 2026-12-30T05:20:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PluginSnippetItem, PluginSnippetPackContribution } from '@shared/editor-extensions';
import type { AutoImportMissingSummary } from './auto-import';
import { buildSafeCodeFence, renderSnippetPreview } from './preview';

// Monaco's built-in typescript/javascript definitions do not register `tsx`/`jsx` aliases.
const LANGUAGE_FENCE_MAP: Readonly<Record<string, string>> = {
  typescriptreact: 'typescript',
  javascriptreact: 'javascript',
  typescript: 'typescript',
  javascript: 'javascript',
  tsx: 'typescript',
  jsx: 'javascript',
  vue: 'html',
};

const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/u;

function resolvePreviewLanguage(
  snippet: PluginSnippetItem,
  pack: PluginSnippetPackContribution,
  activeLanguage: string,
): string {
  const candidate = snippet.previewLanguage ?? pack.previewLanguage ?? activeLanguage;
  return LANGUAGE_FENCE_MAP[candidate] ?? candidate;
}

function escapeInlineMarkdown(text: string): string {
  return text.replace(/([\\`*_[\]<>!#])/gu, '\\$1');
}

function escapeMarkdownBlockText(text: string): string {
  return text
    .split(/\r?\n/u)
    .map((line) => escapeInlineMarkdown(line.trim()))
    .filter((line) => line.length > 0)
    .join('  \n');
}

function normalizePrefixes(prefix: PluginSnippetItem['prefix']): readonly string[] {
  return Array.isArray(prefix) ? prefix : [prefix];
}

function normalizeSafeHttpUrl(raw: string): string | null {
  if (CONTROL_CHAR_REGEX.test(raw)) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    // Percent-encode Markdown link delimiter chars so destination URL cannot break out of `[text](url)`.
    return parsed.href
      .replaceAll('(', '%28')
      .replaceAll(')', '%29')
      .replaceAll('[', '%5B')
      .replaceAll(']', '%5D');
  } catch {
    return null;
  }
}

/**
 * Formats a snippet's metadata and rendered code preview into a Monaco IMarkdownString.
 * Never sets `isTrusted` so sandboxed external snippet packs cannot invoke Monaco commands.
 */
export function buildSnippetDocumentation(
  snippet: PluginSnippetItem,
  pack: PluginSnippetPackContribution,
  activeLanguage: string,
  precomputedPreview?: string,
  missingImports?: readonly AutoImportMissingSummary[],
): Monaco.IMarkdownString {
  const sections: string[] = [];

  // LSP-style auto-import notice at top of suggest details card (only missing items)
  if (missingImports && missingImports.length > 0) {
    const importLines = missingImports.map((item) => {
      const safeModule = item.module.replace(/[`\r\n]+/gu, '').trim();
      const safeStmt = item.statement.replace(/[`\r\n]+/gu, ' ').trim();
      return `Auto import from \`${safeModule}\`: \`${safeStmt}\``;
    });
    sections.push(importLines.join('  \n'));
  }

  // Header line: category / pack provenance + aliases
  const headerParts: string[] = [];
  if (snippet.category) {
    headerParts.push(`**${escapeInlineMarkdown(snippet.category)}**`);
  }
  headerParts.push(escapeInlineMarkdown(pack.name));
  const prefixes = normalizePrefixes(snippet.prefix).filter((p) => p.trim().length > 0);
  if (prefixes.length > 1) {
    const aliasText = prefixes.map((p) => `\`${p.replace(/`/gu, '')}\``).join(' / ');
    headerParts.push(aliasText);
  }
  sections.push(headerParts.join(' · '));

  if (snippet.description) {
    const escapedDesc = escapeMarkdownBlockText(snippet.description);
    if (escapedDesc) {
      sections.push(escapedDesc);
    }
  }

  const fenceLang = resolvePreviewLanguage(snippet, pack, activeLanguage);
  const previewCode = precomputedPreview ?? renderSnippetPreview(snippet.body);
  sections.push(buildSafeCodeFence(previewCode, fenceLang));

  if (snippet.notes && snippet.notes.length > 0) {
    const noteLines = snippet.notes
      .map((note) => escapeInlineMarkdown(note.replace(/[\r\n]+/gu, ' ').trim()))
      .filter((note) => note.length > 0)
      .map((note) => `- ${note}`);
    if (noteLines.length > 0) {
      sections.push(noteLines.join('\n'));
    }
  }

  if (snippet.example) {
    const exampleText = Array.isArray(snippet.example)
      ? snippet.example.join('\n')
      : snippet.example;
    sections.push(`**Example**\n\n${buildSafeCodeFence(exampleText, fenceLang)}`);
  }

  const rawDocsUrl = snippet.docsUrl ?? pack.docsUrl;
  if (rawDocsUrl) {
    const safeUrl = normalizeSafeHttpUrl(rawDocsUrl);
    if (safeUrl) {
      sections.push(`[Docs: ${escapeInlineMarkdown(safeUrl)}](${safeUrl})`);
    }
  }

  return {
    value: sections.join('\n\n'),
  };
}
