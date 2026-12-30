/**
 * @file JSON 响应体树形模型与行格式化工具。
 * @implementation 零外部依赖解析任意 JSON 为带行号与折叠路径的扁平渲染行，并提供折叠路径收集与原始文本截断构建。
 * @updated 2026-12-29T23:33:16-08:00
 */
export interface RenderedLine {
  lineNo: number;
  indent: number;
  nodePath?: string;
  collapsible?: boolean;
  collapsed?: boolean;
  keyName?: string;
  valueKind?: 'string' | 'number' | 'boolean' | 'null' | 'punct' | 'raw';
  valueText: string;
  trailingComma?: boolean;
  summaryText?: string;
  searchableText: string;
}

export interface BuildJsonLinesResult {
  lines: RenderedLine[];
  truncated: boolean;
}

export const MAX_JSON_TREE_DEPTH = 20;
export const MAX_JSON_TREE_LINES = 2500;

export function parseJsonBody(
  body: string,
  contentType: string,
): { ok: true; value: unknown } | { ok: false } {
  const trimmed = body.trim();
  if (!trimmed) return { ok: false };
  const looksJson =
    contentType.toLowerCase().includes('json') ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[');
  if (!looksJson) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    return { ok: false };
  }
}

export function buildRawLines(body: string): BuildJsonLinesResult {
  const rawLines = body.split('\n');
  const isTrunc = rawLines.length > MAX_JSON_TREE_LINES;
  const sliced = isTrunc ? rawLines.slice(0, MAX_JSON_TREE_LINES) : rawLines;
  return {
    lines: sliced.map((text, idx) => ({
      lineNo: idx + 1,
      indent: 0,
      valueKind: 'raw',
      valueText: text,
      searchableText: text,
    })),
    truncated: isTrunc,
  };
}

export function collectCollapsiblePaths(
  val: unknown,
  path = '$',
  out: Set<string> = new Set(),
  depth = 0,
): Set<string> {
  if (depth > MAX_JSON_TREE_DEPTH || val === null || typeof val !== 'object') return out;
  if (Array.isArray(val)) {
    if (val.length > 0) {
      out.add(path);
      val.forEach((item, idx) => collectCollapsiblePaths(item, `${path}[${idx}]`, out, depth + 1));
    }
  } else {
    const entries = Object.entries(val as Record<string, unknown>);
    if (entries.length > 0) {
      out.add(path);
      for (const [k, v] of entries) {
        collectCollapsiblePaths(v, `${path}.${k}`, out, depth + 1);
      }
    }
  }
  return out;
}

export function buildJsonLines(
  value: unknown,
  collapsedPaths: ReadonlySet<string>,
): BuildJsonLinesResult {
  const lines: RenderedLine[] = [];
  let lineNo = 1;
  let truncated = false;

  function pushLine(line: Omit<RenderedLine, 'lineNo'>): boolean {
    if (lines.length >= MAX_JSON_TREE_LINES) {
      truncated = true;
      return false;
    }
    lines.push({ lineNo: lineNo++, ...line });
    return true;
  }

  function visit(
    val: unknown,
    path: string,
    indent: number,
    keyName: string | undefined,
    trailingComma: boolean,
  ): void {
    if (truncated) return;
    const keyPrefix = keyName !== undefined ? `"${keyName}": ` : '';
    const comma = trailingComma ? ',' : '';

    if (indent >= MAX_JSON_TREE_DEPTH && val !== null && typeof val === 'object') {
      let compact = '';
      try {
        compact = JSON.stringify(val) ?? '';
      } catch {
        compact = '[Object]';
      }
      if (compact.length > 200) compact = `${compact.slice(0, 200)}…`;
      pushLine({
        indent,
        keyName,
        valueKind: 'raw',
        valueText: compact,
        trailingComma,
        searchableText: `${keyPrefix}${compact}${comma}`,
      });
      return;
    }

    if (val === null) {
      pushLine({
        indent,
        keyName,
        valueKind: 'null',
        valueText: 'null',
        trailingComma,
        searchableText: `${keyPrefix}null${comma}`,
      });
      return;
    }

    if (typeof val === 'string') {
      const encoded = JSON.stringify(val);
      pushLine({
        indent,
        keyName,
        valueKind: 'string',
        valueText: encoded,
        trailingComma,
        searchableText: `${keyPrefix}${encoded}${comma}`,
      });
      return;
    }

    if (typeof val === 'number') {
      const str = String(val);
      pushLine({
        indent,
        keyName,
        valueKind: 'number',
        valueText: str,
        trailingComma,
        searchableText: `${keyPrefix}${str}${comma}`,
      });
      return;
    }

    if (typeof val === 'boolean') {
      const str = val ? 'true' : 'false';
      pushLine({
        indent,
        keyName,
        valueKind: 'boolean',
        valueText: str,
        trailingComma,
        searchableText: `${keyPrefix}${str}${comma}`,
      });
      return;
    }

    if (Array.isArray(val)) {
      if (val.length === 0) {
        pushLine({
          indent,
          keyName,
          valueKind: 'punct',
          valueText: '[]',
          trailingComma,
          searchableText: `${keyPrefix}[]${comma}`,
        });
        return;
      }
      const isCollapsed = collapsedPaths.has(path);
      if (isCollapsed) {
        const summary = `[ ${val.length} items ]`;
        pushLine({
          indent,
          nodePath: path,
          collapsible: true,
          collapsed: true,
          keyName,
          valueKind: 'punct',
          valueText: summary,
          trailingComma,
          summaryText: summary,
          searchableText: `${keyPrefix}${summary}${comma}`,
        });
        return;
      }
      pushLine({
        indent,
        nodePath: path,
        collapsible: true,
        collapsed: false,
        keyName,
        valueKind: 'punct',
        valueText: '[',
        trailingComma: false,
        searchableText: `${keyPrefix}[`,
      });
      val.forEach((item, idx) => {
        visit(item, `${path}[${idx}]`, indent + 1, undefined, idx < val.length - 1);
      });
      pushLine({
        indent,
        valueKind: 'punct',
        valueText: ']',
        trailingComma,
        searchableText: `]${comma}`,
      });
      return;
    }

    if (typeof val === 'object') {
      const entries = Object.entries(val as Record<string, unknown>);
      if (entries.length === 0) {
        pushLine({
          indent,
          keyName,
          valueKind: 'punct',
          valueText: '{}',
          trailingComma,
          searchableText: `${keyPrefix}{}${comma}`,
        });
        return;
      }
      const isCollapsed = collapsedPaths.has(path);
      if (isCollapsed) {
        const summary = `{ ${entries.length} keys }`;
        pushLine({
          indent,
          nodePath: path,
          collapsible: true,
          collapsed: true,
          keyName,
          valueKind: 'punct',
          valueText: summary,
          trailingComma,
          summaryText: summary,
          searchableText: `${keyPrefix}${summary}${comma}`,
        });
        return;
      }
      pushLine({
        indent,
        nodePath: path,
        collapsible: true,
        collapsed: false,
        keyName,
        valueKind: 'punct',
        valueText: '{',
        trailingComma: false,
        searchableText: `${keyPrefix}{`,
      });
      entries.forEach(([k, v], idx) => {
        visit(v, `${path}.${k}`, indent + 1, k, idx < entries.length - 1);
      });
      pushLine({
        indent,
        valueKind: 'punct',
        valueText: '}',
        trailingComma,
        searchableText: `}${comma}`,
      });
    }
  }

  visit(value, '$', 0, undefined, false);
  return { lines, truncated };
}
