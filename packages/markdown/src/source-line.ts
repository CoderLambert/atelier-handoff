/**
 * @file 提供零依赖 HAST 源行号注入插件，为 Markdown 块级节点写入 data-source-line 属性。
 * @implementation 仅对白名单块级标签复制正整数起始行号（支持 frontmatter 剥离后的行偏移补偿），配合 rehype-sanitize 之后挂载以兼顾双向滚动同步与 XSS 安全。
 * @updated 2026-12-30T08:52:00-08:00
 */

export interface HastNode {
  type?: string;
  tagName?: string;
  position?: {
    start?: {
      line?: number;
      column?: number;
    };
  };
  properties?: Record<string, unknown>;
  children?: HastNode[];
  value?: string;
}

const SOURCE_LINE_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'li',
  'blockquote',
  'pre',
  'table',
  'tr',
  'hr',
]);

function visitNode(node: HastNode, lineOffset: number): void {
  if (node.type === 'element' && node.tagName && SOURCE_LINE_TAGS.has(node.tagName)) {
    const startLine = node.position?.start?.line;
    if (typeof startLine === 'number' && Number.isFinite(startLine) && startLine >= 1) {
      node.properties ??= {};
      node.properties['data-source-line'] = String(Math.floor(startLine) + lineOffset);
    }
  }
  const children = node.children;
  if (!Array.isArray(children)) return;
  for (const child of children) {
    if (child && typeof child === 'object') {
      visitNode(child, lineOffset);
    }
  }
}

export function rehypeSourceLine(lineOffset = 0): (tree: HastNode) => void {
  const safeOffset =
    typeof lineOffset === 'number' && Number.isFinite(lineOffset) && lineOffset > 0
      ? Math.floor(lineOffset)
      : 0;
  return (tree: HastNode) => {
    if (tree && typeof tree === 'object') {
      visitNode(tree, safeOffset);
    }
  };
}
