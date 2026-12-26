/**
 * @file 提供 Atelier 生成式 UI Spec 的安全校验、预算上限与有向无环图检测。
 * @implementation 负责对象外层信封与字节/元素数预算校验、危险原型键拦截、安全 URL/相对路径/JSON Pointer 判定及根可达与环路检测。
 * @updated 2026-12-26T02:15:00-06:00
 */

export const MAX_UI_SPEC_BYTES = 28 * 1024;
export const MAX_UI_ELEMENTS = 80;
export const MAX_UI_TREE_DEPTH = 12;
export const DANGEROUS_ELEMENT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface UiSpecValidationIssue {
  path: string;
  message: string;
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isSafeStatePointer(pointer: string): boolean {
  if (!pointer.startsWith('/') || pointer.length > 300) return false;
  return pointer
    .slice(1)
    .split('/')
    .every((seg) => !DANGEROUS_ELEMENT_KEYS.has(seg));
}

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeProjectRelativePath(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[a-zA-Z]:/u.test(trimmed)) {
    return false;
  }
  if (trimmed.includes('\0')) return false;
  const segments = trimmed.split(/[\\/]+/u);
  return segments.every((segment) => segment !== '..');
}

export type SpecEnvelopeCheckResult =
  | {
      ok: true;
      specRecord: Record<string, unknown>;
      root: unknown;
      elements: Record<string, unknown>;
      elementEntries: Array<[string, unknown]>;
      byteLength: number;
      issues: UiSpecValidationIssue[];
    }
  | {
      ok: false;
      issues: UiSpecValidationIssue[];
    };

export function validateSpecEnvelopeAndBudget(rawSpec: unknown): SpecEnvelopeCheckResult {
  if (!isPlainRecord(rawSpec)) {
    return { ok: false, issues: [{ path: '$', message: 'spec 必须是 JSON 对象。' }] };
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(rawSpec);
  } catch {
    return { ok: false, issues: [{ path: '$', message: 'spec 无法序列化为 JSON。' }] };
  }

  const byteLength = new TextEncoder().encode(serialized).byteLength;
  if (byteLength > MAX_UI_SPEC_BYTES) {
    return {
      ok: false,
      issues: [
        {
          path: '$',
          message: `spec 体积超出限制（${byteLength} 字节 > ${MAX_UI_SPEC_BYTES} 字节），请精简数据行数或文案。`,
        },
      ],
    };
  }

  const root = rawSpec.root;
  const elements = rawSpec.elements;
  const issues: UiSpecValidationIssue[] = [];

  if (typeof root !== 'string' || !root.trim()) {
    issues.push({ path: 'root', message: 'root 必须是非空元素 ID。' });
  }
  if (!isPlainRecord(elements)) {
    issues.push({ path: 'elements', message: 'elements 必须是元素 ID 到元素对象的映射表。' });
    return { ok: false, issues };
  }

  const elementEntries = Object.entries(elements);
  if (elementEntries.length === 0) {
    issues.push({ path: 'elements', message: 'elements 至少需要包含 1 个元素。' });
  } else if (elementEntries.length > MAX_UI_ELEMENTS) {
    issues.push({
      path: 'elements',
      message: `元素数量超出限制（${elementEntries.length} > ${MAX_UI_ELEMENTS}）。`,
    });
  }

  if (typeof root === 'string' && root && !Object.hasOwn(elements, root)) {
    issues.push({ path: 'root', message: `根节点 "${root}" 不存在于 elements 中。` });
  }

  return {
    ok: true,
    specRecord: rawSpec,
    root,
    elements,
    elementEntries,
    byteLength,
    issues,
  };
}

export function validateUiTreeGraph(
  root: unknown,
  elements: Record<string, unknown>,
  elementCount: number,
  childGraph: ReadonlyMap<string, string[]>,
  issues: UiSpecValidationIssue[],
): void {
  if (typeof root !== 'string' || !Object.hasOwn(elements, root)) {
    return;
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const dfs = (nodeId: string, depth: number) => {
    if (depth > MAX_UI_TREE_DEPTH) {
      issues.push({
        path: `elements.${nodeId}`,
        message: `UI 树嵌套深度超出限制（最大 ${MAX_UI_TREE_DEPTH} 层）。`,
      });
      return;
    }
    if (visiting.has(nodeId)) {
      issues.push({
        path: `elements.${nodeId}`,
        message: `检测到循环引用（节点 "${nodeId}"）。`,
      });
      return;
    }
    if (visited.has(nodeId)) return;
    visiting.add(nodeId);
    for (const next of childGraph.get(nodeId) ?? []) {
      dfs(next, depth + 1);
    }
    visiting.delete(nodeId);
    visited.add(nodeId);
  };
  dfs(root, 1);

  const rootElement = elements[root];
  const rootVisible = isPlainRecord(rootElement)
    ? (rootElement.visible ??
      (isPlainRecord(rootElement.props) ? rootElement.props.visible : undefined))
    : undefined;
  if (rootVisible !== undefined) {
    issues.push({
      path: `elements.${root}.visible`,
      message: '根节点不应设置 visible 条件（可能导致整张卡片空白）。',
    });
  }
  if (elementCount > 1 && visited.size <= 1) {
    issues.push({
      path: `elements.${root}.children`,
      message: '根节点未通过 children 挂载任何子元素，会导致渲染结果为空白。',
    });
  }
}
