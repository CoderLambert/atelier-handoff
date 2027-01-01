/**
 * @file 提供 Markdown 标题锚点 Slug 生成、文档级标题提取、HAST 级 [TOC] 与纯锚点目录列表卡片升级以及安全 URL 白名单过滤器。
 * @implementation 修复 rehype-sanitize 给 #锚点注入 user-content- 前缀导致的点击跳转失效，支持 [TOC]/[[toc]] 与标准 Markdown 嵌套目录列表统一升级为语义化目录卡片，并保持源行号零漂移。
 * @updated 2027-01-01T18:28:00+08:00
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
const ROOT_FILE_LINE_RE = /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]{1,16}:\d+(?::\d+)?$/u;
const SCHEME_PREFIX_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/u;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/u;
const SANITIZE_CLOBBER_PREFIX = 'user-content-';
const MIN_MANUAL_TOC_LINKS = 3;
const INLINE_TOC_AUTO_COLLAPSE_THRESHOLD = 6;

export interface MarkdownHeadingItem {
  readonly level: number;
  readonly text: string;
  readonly slug: string;
}

export function slugifyHeading(text: string): string {
  const cleaned = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^-|-$/gu, '');
  return cleaned || 'section';
}

/**
 * 规范化页内锚点 ID：去除前导 `#`、安全解码 percent-encoding、并剥离 rehype-sanitize 注入的 `user-content-` 前缀。
 */
export function normalizeAnchorId(rawHashOrId: string): string {
  const withoutHash = rawHashOrId.startsWith('#') ? rawHashOrId.slice(1) : rawHashOrId;
  if (!withoutHash) return '';
  let decoded = withoutHash;
  try {
    decoded = decodeURIComponent(withoutHash);
  } catch {
    decoded = withoutHash;
  }
  return decoded.startsWith(SANITIZE_CLOBBER_PREFIX)
    ? decoded.slice(SANITIZE_CLOBBER_PREFIX.length)
    : decoded;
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

function isWhitespaceTextNode(node: HastNode): boolean {
  return node.type === 'text' && (typeof node.value !== 'string' || node.value.trim().length === 0);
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

/**
 * 识别标准 Markdown 目录列表（如 Markdown All in One / doctoc / 手写目录）：
 * 递归检查 <ul> 内所有 <li> 是否全部仅包含单个页内 #锚点 <a> 与可选子 <ul>，
 * 避免误伤普通无序列表或含外链/说明文字的混合列表。
 */
function extractPureAnchorTocList(
  ulNode: HastNode,
  depth = 0,
): readonly MarkdownHeadingItem[] | null {
  if (ulNode.type !== 'element' || ulNode.tagName !== 'ul') return null;
  if (!Array.isArray(ulNode.children) || ulNode.children.length === 0) return null;

  const items: MarkdownHeadingItem[] = [];
  for (const child of ulNode.children) {
    if (!child || typeof child !== 'object') continue;
    if (isWhitespaceTextNode(child)) continue;
    if (child.type !== 'element' || child.tagName !== 'li') return null;
    if (!Array.isArray(child.children) || child.children.length === 0) return null;

    let anchorNode: HastNode | null = null;
    const nestedLists: HastNode[] = [];

    for (const liChild of child.children) {
      if (!liChild || typeof liChild !== 'object') continue;
      if (isWhitespaceTextNode(liChild)) continue;
      if (liChild.type === 'element' && liChild.tagName === 'a' && !anchorNode) {
        anchorNode = liChild;
        continue;
      }
      if (liChild.type === 'element' && liChild.tagName === 'p' && !anchorNode) {
        const significant = (liChild.children ?? []).filter(
          (pChild) => pChild && typeof pChild === 'object' && !isWhitespaceTextNode(pChild),
        );
        if (
          significant.length === 1 &&
          significant[0]?.type === 'element' &&
          significant[0].tagName === 'a'
        ) {
          anchorNode = significant[0];
          continue;
        }
        return null;
      }
      if (liChild.type === 'element' && liChild.tagName === 'ul') {
        nestedLists.push(liChild);
        continue;
      }
      return null;
    }

    if (!anchorNode) return null;
    const rawHref =
      typeof anchorNode.properties?.['href'] === 'string'
        ? anchorNode.properties['href'].trim()
        : '';
    if (!rawHref.startsWith('#') || rawHref.length <= 1) return null;

    const text = extractNodeText(anchorNode).trim();
    const slug = normalizeAnchorId(rawHref);
    if (!text || !slug) return null;

    items.push({ level: depth + 1, text, slug });

    for (const subList of nestedLists) {
      const subItems = extractPureAnchorTocList(subList, depth + 1);
      if (!subItems) return null;
      items.push(...subItems);
    }
  }

  return items.length > 0 ? items : null;
}

function buildTocNavNode(
  headings: readonly MarkdownHeadingItem[],
  sourcePosition: HastNode['position'],
  existingSourceLine: unknown,
  tocTitle: string,
  sourceKind: 'directive' | 'list',
): HastNode {
  const minLevel = headings.reduce((min, item) => Math.min(min, item.level), 6);
  const properties: Record<string, unknown> = {
    className: ['atelier-md-toc'],
    'aria-label': tocTitle,
    'data-toc-source': sourceKind,
  };
  if (typeof existingSourceLine === 'string' && existingSourceLine.length > 0) {
    properties['data-source-line'] = existingSourceLine;
  }

  const defaultExpanded = headings.length <= INLINE_TOC_AUTO_COLLAPSE_THRESHOLD;
  const detailsProps: Record<string, unknown> = {
    className: ['atelier-md-toc-disclosure'],
  };
  if (defaultExpanded) {
    detailsProps['open'] = true;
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
              tagName: 'details',
              properties: detailsProps,
              children: [
                {
                  type: 'element',
                  tagName: 'summary',
                  properties: { className: ['atelier-md-toc-header'] },
                  children: [
                    {
                      type: 'element',
                      tagName: 'span',
                      properties: { className: ['atelier-md-toc-title'] },
                      children: [{ type: 'text', value: tocTitle }],
                    },
                    {
                      type: 'element',
                      tagName: 'span',
                      properties: { className: ['atelier-md-toc-count'] },
                      children: [{ type: 'text', value: String(headings.length) }],
                    },
                  ],
                },
                {
                  type: 'element',
                  tagName: 'ul',
                  properties: { className: ['atelier-md-toc-list'] },
                  children: headings.map((heading) => ({
                    type: 'element',
                    tagName: 'li',
                    properties: {
                      className: ['atelier-md-toc-item'],
                      'data-level': String(Math.min(5, Math.max(0, heading.level - minLevel))),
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
              ],
            },
          ]
        : [],
  };
}

/**
 * Rehype 插件：
 * 1) 为所有 h1–h6 标题分配稳定的去重 id 锚点；
 * 2) 剥离 rehype-sanitize 给页内 `<a href="#user-content-...">` 注入的 clobber 前缀，恢复页内锚点跳转；
 * 3) 将独立段落 `[TOC]` / `[[toc]]` 与标准纯锚点目录列表 `<ul>` 统一升级为可点击的语义化目录卡片 `<nav class="atelier-md-toc">`；
 *    不改变源文本行号，确保双向滚动同步与大纲行号映射零漂移。
 */
export function rehypeTocAndHeadingIds(
  precomputedHeadings?: readonly MarkdownHeadingItem[],
  tocTitle = '目录',
) {
  return (tree: HastNode): void => {
    if (!tree || typeof tree !== 'object') return;

    const nextSlug = createSlugger();
    const treeHeadings: MarkdownHeadingItem[] = [];

    const collectHeadingsAndNormalizeAnchors = (node: HastNode): void => {
      if (node.type === 'element' && node.tagName) {
        const level = HEADING_LEVEL[node.tagName];
        if (level !== undefined) {
          const text = extractNodeText(node).trim();
          node.properties ??= {};
          const rawExistingId =
            typeof node.properties['id'] === 'string' ? node.properties['id'].trim() : '';
          const existingId = rawExistingId ? normalizeAnchorId(rawExistingId) : '';
          const slug = existingId || nextSlug(text);
          node.properties['id'] = slug;
          if (text) {
            treeHeadings.push({ level, text, slug });
          }
        } else if (node.tagName === 'a' && node.properties) {
          const rawHref = node.properties['href'];
          if (typeof rawHref === 'string' && rawHref.startsWith('#')) {
            const normalizedId = normalizeAnchorId(rawHref);
            if (normalizedId) {
              node.properties['href'] = `#${normalizedId}`;
            }
          }
        }
      }
      if (!Array.isArray(node.children)) return;
      for (const child of node.children) {
        if (child && typeof child === 'object') {
          collectHeadingsAndNormalizeAnchors(child);
        }
      }
    };

    const tocHeadings =
      precomputedHeadings && precomputedHeadings.length > 0 ? precomputedHeadings : treeHeadings;

    const upgradeTocNodes = (node: HastNode): void => {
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
              tocTitle,
              'directive',
            );
            continue;
          }
        }
        if (child.type === 'element' && child.tagName === 'ul') {
          const manualTocItems = extractPureAnchorTocList(child);
          if (manualTocItems && manualTocItems.length >= MIN_MANUAL_TOC_LINKS) {
            node.children[index] = buildTocNavNode(
              manualTocItems,
              child.position,
              child.properties?.['data-source-line'],
              tocTitle,
              'list',
            );
            continue;
          }
        }
        upgradeTocNodes(child);
      }
    };

    collectHeadingsAndNormalizeAnchors(tree);
    upgradeTocNodes(tree);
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
  if (ROOT_FILE_LINE_RE.test(trimmed)) return trimmed;
  if (SCHEME_PREFIX_RE.test(trimmed)) return '';
  return trimmed;
}
