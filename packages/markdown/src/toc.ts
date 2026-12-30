/**
 * @file 提供 Markdown 标题锚点 Slug 生成、文档级标题提取、HAST 级 [TOC]/[[toc]] 目录展开插件以及安全 URL 白名单过滤器。
 * @implementation 支持从完整 Markdown 源文本预提取标题（跳过 YAML Frontmatter 与围栏代码块），使 rehypeTocAndHeadingIds 在静态整树与流式分块渲染下都能展开完整目录并保持源行号零漂移；安全 URL 过滤器放行 #锚点与安全相对路径，同时严格拦截危险协议。
 * @updated 2026-12-30T09:58:00-08:00
 */
import type { HastNode } from './source-line.js';

const HEADING_LEVEL: Readonly<Record<string, number>> = {
  h1: 1,
  h2: 2,
  h3: 3,
  h4: 4,
  h5: 5,
  h6: 6,
};

const TOC_DIRECTIVE_RE = /^(?:\[toc\]|\[\[toc\]\])$/iu;
const ATX_HEADING_RE = /^(#{1,6})\s+(.+?)(?:\s+#+\s*)?$/u;
const FENCE_RE = /^\s*(`{3,}|~{3,})/u;
const ALLOWED_ABSOLUTE_RE = /^(?:https?:\/\/|mailto:)/iu;
const SCHEME_PREFIX_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/u;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/u;

export interface MarkdownHeadingItem {
  readonly level: number;
  readonly text: string;
  readonly slug: string;
}

function slugifyHeading(text: string): string {
  const cleaned = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^-|-$/gu, '');
  return cleaned || 'section';
}

function createSlugger(): (text: string) => string {
  const counts = new Map<string, number>();
  return (text: string) => {
    const base = slugifyHeading(text);
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen}`;
  };
}

function extractNodeText(node: HastNode): string {
  if (typeof node.value === 'string') return node.value;
  if (!Array.isArray(node.children)) return '';
  return node.children.map(extractNodeText).join('');
}

/**
 * 从完整 Markdown 源文本提取所有 ATX 标题（跳过 YAML Frontmatter 与围栏代码块），
 * 用于在 Streamdown 分块渲染时仍能为 `[TOC]` 提供完整文档目录。
 */
export function extractMarkdownHeadings(markdown: string): readonly MarkdownHeadingItem[] {
  const lines = markdown.split(/\r?\n/u);
  const headings: MarkdownHeadingItem[] = [];
  const nextSlug = createSlugger();

  let index = 0;
  if (lines[0]?.trim() === '---') {
    for (let j = 1; j < lines.length; j += 1) {
      const trimmed = lines[j]?.trim();
      if (trimmed === '---' || trimmed === '...') {
        index = j + 1;
        break;
      }
    }
  }

  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLen = 0;

  for (; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const fenceMatch = FENCE_RE.exec(line);
    if (fenceMatch?.[1]) {
      const marker = fenceMatch[1];
      const ch = marker[0] as '`' | '~';
      if (!activeFenceChar) {
        activeFenceChar = ch;
        activeFenceLen = marker.length;
      } else if (
        activeFenceChar === ch &&
        marker.length >= activeFenceLen &&
        line.trim() === marker
      ) {
        activeFenceChar = null;
        activeFenceLen = 0;
      }
      continue;
    }
    if (activeFenceChar) continue;

    const match = ATX_HEADING_RE.exec(line.trim());
    if (!match?.[1] || !match[2]) continue;
    const level = match[1].length;
    const displayText = match[2]
      .trim()
      .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
      .replace(/[*_~`]+/gu, '')
      .trim();
    if (!displayText) continue;
    headings.push({
      level,
      text: displayText,
      slug: nextSlug(displayText),
    });
  }

  return headings;
}

function buildTocNavNode(
  headings: readonly MarkdownHeadingItem[],
  sourcePosition: HastNode['position'],
  existingSourceLine: unknown,
): HastNode {
  const minLevel = headings.reduce((min, item) => Math.min(min, item.level), 6);
  const properties: Record<string, unknown> = {
    className: ['atelier-md-toc'],
    'aria-label': 'Table of Contents',
  };
  if (typeof existingSourceLine === 'string' && existingSourceLine.length > 0) {
    properties['data-source-line'] = existingSourceLine;
  }

  return {
    type: 'element',
    tagName: 'nav',
    position: sourcePosition,
    properties,
    children:
      headings.length > 0
        ? [
            {
              type: 'element',
              tagName: 'ul',
              properties: { className: ['atelier-md-toc-list'] },
              children: headings.map((heading) => ({
                type: 'element',
                tagName: 'li',
                properties: {
                  className: ['atelier-md-toc-item'],
                  'data-level': String(Math.max(0, heading.level - minLevel)),
                },
                children: [
                  {
                    type: 'element',
                    tagName: 'a',
                    properties: { href: `#${heading.slug}` },
                    children: [{ type: 'text', value: heading.text }],
                  },
                ],
              })),
            },
          ]
        : [],
  };
}

/**
 * Rehype 插件：
 * 1) 为所有 h1–h6 标题分配稳定的去重 id 锚点；
 * 2) 将独立段落 `[TOC]` / `[[toc]]` 原地替换为可点击的语义化目录 `<nav class="atelier-md-toc">`，
 *    不改变源文本行号，确保双向滚动同步与大纲行号映射零漂移。
 */
export function rehypeTocAndHeadingIds(precomputedHeadings?: readonly MarkdownHeadingItem[]) {
  return (tree: HastNode): void => {
    if (!tree || typeof tree !== 'object') return;

    const nextSlug = createSlugger();
    const treeHeadings: MarkdownHeadingItem[] = [];

    const collectHeadings = (node: HastNode): void => {
      if (node.type === 'element' && node.tagName) {
        const level = HEADING_LEVEL[node.tagName];
        if (level !== undefined) {
          const text = extractNodeText(node).trim();
          node.properties ??= {};
          const existingId =
            typeof node.properties['id'] === 'string' && node.properties['id'].trim().length > 0
              ? node.properties['id'].trim()
              : '';
          const slug = existingId || nextSlug(text);
          node.properties['id'] = slug;
          if (text) {
            treeHeadings.push({ level, text, slug });
          }
        }
      }
      if (!Array.isArray(node.children)) return;
      for (const child of node.children) {
        if (child && typeof child === 'object') {
          collectHeadings(child);
        }
      }
    };

    const tocHeadings =
      precomputedHeadings && precomputedHeadings.length > 0 ? precomputedHeadings : treeHeadings;

    const replaceTocParagraphs = (node: HastNode): void => {
      if (!Array.isArray(node.children)) return;
      for (let index = 0; index < node.children.length; index += 1) {
        const child = node.children[index];
        if (!child || typeof child !== 'object') continue;
        if (child.type === 'element' && child.tagName === 'p') {
          const text = extractNodeText(child).trim();
          if (TOC_DIRECTIVE_RE.test(text)) {
            node.children[index] = buildTocNavNode(
              tocHeadings,
              child.position,
              child.properties?.['data-source-line'],
            );
            continue;
          }
        }
        replaceTocParagraphs(child);
      }
    };

    collectHeadings(tree);
    replaceTocParagraphs(tree);
  };
}

/**
 * 安全的 Markdown 链接 URL 过滤器：
 * - 放行 http(s):// 与 mailto:
 * - 放行页内 #锚点（支持中文/Unicode 标题锚点）
 * - 放行安全相对路径（如 AGENTS.md、./docs/guide.md#sec、../README.md）
 * - 严格拦截 javascript:、data:、vbscript:、file:、blob:、协议相对 // 及控制字符
 */
export function safeUrlTransform(url: string): string {
  const trimmed = url.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return '';
  if (ALLOWED_ABSOLUTE_RE.test(trimmed)) return trimmed;
  if (trimmed.startsWith('#')) {
    return trimmed.length > 1 && !/\s/u.test(trimmed) ? trimmed : '';
  }
  if (trimmed.startsWith('//')) return '';
  if (SCHEME_PREFIX_RE.test(trimmed)) return '';
  return trimmed;
}
