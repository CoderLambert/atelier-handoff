/**
 * @file 将代码片段元信息格式化为 Monaco Suggest 详情面板可读的结构化 Markdown 文档。
 * @implementation 展示分类/包名、官方说明、展开后的实际代码预览、使用注意项、调用示例与安全官方文档链接；严禁设置 isTrusted，杜绝外部插件注入 command URI。
 * @updated 2026-12-29T21:15:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PluginSnippetItem, PluginSnippetPackContribution } from '@shared/editor-extensions';
import { buildSafeCodeFence, renderSnippetPreview } from './preview';

const LANGUAGE_FENCE_MAP: Readonly<Record<string, string>> = {
  typescriptreact: 'tsx',
  javascriptreact: 'jsx',
  typescript: 'ts',
  javascript: 'js',
};

function resolvePreviewLanguage(
  snippet: PluginSnippetItem,
  pack: PluginSnippetPackContribution,
  activeLanguage: string,
): string {
  const candidate = snippet.previewLanguage ?? pack.previewLanguage ?? activeLanguage;
  return LANGUAGE_FENCE_MAP[candidate] ?? candidate;
}

function escapeInlineMarkdown(text: string): string {
  return text.replace(/([\\`*_[\]])/gu, '\\$1');
}

function normalizePrefixes(prefix: PluginSnippetItem['prefix']): readonly string[] {
  return Array.isArray(prefix) ? prefix : [prefix];
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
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
): Monaco.IMarkdownString {
  const sections: string[] = [];

  // Header line: category / pack provenance + aliases
  const headerParts: string[] = [];
  if (snippet.category) {
    headerParts.push(`**${escapeInlineMarkdown(snippet.category)}**`);
  }
  headerParts.push(escapeInlineMarkdown(pack.name));
  const prefixes = normalizePrefixes(snippet.prefix);
  if (prefixes.length > 1) {
    const aliasText = prefixes.map((p) => `\`${p.replace(/`/gu, '')}\``).join(' / ');
    headerParts.push(aliasText);
  }
  sections.push(headerParts.join(' · '));

  if (snippet.description) {
    sections.push(snippet.description);
  }

  const fenceLang = resolvePreviewLanguage(snippet, pack, activeLanguage);
  const previewCode = renderSnippetPreview(snippet.body);
  sections.push(buildSafeCodeFence(previewCode, fenceLang));

  if (snippet.notes && snippet.notes.length > 0) {
    const noteLines = snippet.notes.map((note) => `- ${note}`).join('\n');
    sections.push(noteLines);
  }

  if (snippet.example) {
    const exampleText = Array.isArray(snippet.example)
      ? snippet.example.join('\n')
      : snippet.example;
    sections.push(`**Example**\n${buildSafeCodeFence(exampleText, fenceLang)}`);
  }

  const docsUrl = snippet.docsUrl ?? pack.docsUrl;
  if (docsUrl && isSafeHttpUrl(docsUrl)) {
    sections.push(`[Docs: ${docsUrl}](${docsUrl})`);
  }

  return {
    value: sections.join('\n\n'),
  };
}
