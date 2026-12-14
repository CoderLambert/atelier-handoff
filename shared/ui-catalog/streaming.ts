/**
 * @file 容错解析流式传输中的 render_ui 工具参数，生成可渐进渲染的部分 UI Spec。
 * @implementation 零依赖补全未闭合的 JSON 片段，按 Catalog 单组件 Zod Schema 过滤尚未传输完整的叶子节点，裁剪悬空 children 引用并做环路/深度防护。
 * @updated 2026-12-14T00:17:00-08:00
 */
import { ALLOWED_UI_COMPONENTS, atelierUiCatalog, type AtelierUiSpec } from './catalog.js';
import { applyPartialUiSpecPatches } from './patch.js';
import { compileUiTemplate } from './templates.js';
import {
  MAX_UI_ELEMENTS,
  MAX_UI_SPEC_BYTES,
  MAX_UI_TREE_DEPTH,
  normalizeUiElement,
  parseRenderUiTitleFromInput,
} from './validate.js';

export const MAX_STREAMING_UI_INPUT_CHARS = MAX_UI_SPEC_BYTES + 4096;

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const LAYOUT_ONLY_ROOTS = new Set(['Stack', 'Grid', 'Tabs']);

export interface StreamingRenderUiPreview {
  title?: string;
  summary?: string;
  spec?: AtelierUiSpec;
  elementCount: number;
  hasMorePending: boolean;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scanJsonState(input: string): {
  inString: boolean;
  escaped: boolean;
  stack: Array<'{' | '['>;
} {
  let inString = false;
  let escaped = false;
  const stack: Array<'{' | '['> = [];
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === '}' && stack.at(-1) === '{') {
      stack.pop();
    } else if (ch === ']' && stack.at(-1) === '[') {
      stack.pop();
    }
  }
  return { inString, escaped, stack };
}

function closeTruncatedJson(raw: string): string | undefined {
  let text = raw.trimEnd();
  if (!text) return undefined;

  const state = scanJsonState(text);
  if (state.inString) {
    if (state.escaped) {
      text = text.slice(0, -1);
    }
    // Strip an incomplete \uXXXX escape sequence at the very end of the string.
    text = text.replace(/\\u[0-9a-fA-F]{0,3}$/u, '');
    text += '"';
  }

  for (let pass = 0; pass < 8; pass += 1) {
    const before = text;
    text = text.trimEnd();
    const { stack } = scanJsonState(text);
    const container = stack.at(-1);

    // Strip incomplete literal (e.g. `tr`, `fals`, `nul`) or dangling number (`-`, `12.`, `1e+`).
    const incompleteLiteral =
      /([,:[\s])(t|tr|tru|f|fa|fal|fals|n|nu|nul|-|-?\d+\.(?:\d*[eE][+-]?)?|-?\d+[eE][+-]?)$/u;
    if (incompleteLiteral.test(text)) {
      text = text.replace(incompleteLiteral, '$1').trimEnd();
    }

    if (container === '{') {
      if (text.endsWith(',')) {
        text = text.slice(0, -1).trimEnd();
      } else if (text.endsWith(':')) {
        // Strip dangling `"key":` (and optional leading comma).
        text = text.replace(/,?\s*"(?:\\.|[^"\\])*"\s*:$/u, '').trimEnd();
      } else if (/([,{])\s*"(?:\\.|[^"\\])*"$/u.test(text)) {
        // Strip dangling `"key"` without `: value` inside an object.
        text = text.replace(/,?\s*"(?:\\.|[^"\\])*"$/u, '').trimEnd();
      }
    } else if (container === '[') {
      if (text.endsWith(',')) {
        text = text.slice(0, -1).trimEnd();
      }
    }

    if (text === before) break;
  }

  const finalState = scanJsonState(text);
  if (finalState.inString) return undefined;
  let closed = text;
  for (let i = finalState.stack.length - 1; i >= 0; i -= 1) {
    closed += finalState.stack[i] === '{' ? '}' : ']';
  }
  return closed;
}

function findLastTopLevelComma(input: string): number {
  let inString = false;
  let escaped = false;
  let lastComma = -1;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === ',') lastComma = i;
  }
  return lastComma;
}

export function parsePartialJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) {
    return undefined;
  }

  if (trimmed.endsWith('}') || trimmed.endsWith(']')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      // Fall through to partial repair.
    }
  }

  let candidate = trimmed;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const closed = closeTruncatedJson(candidate);
    if (closed) {
      try {
        return JSON.parse(closed);
      } catch {
        // Retry by trimming back to the previous comma outside strings.
      }
    }
    const commaIdx = findLastTopLevelComma(candidate);
    if (commaIdx <= 0) break;
    candidate = candidate.slice(0, commaIdx);
  }
  return undefined;
}

function hasRenderableRootContent(
  rootElement: Record<string, unknown>,
  totalElements: number,
): boolean {
  if (totalElements >= 2) return true;
  const type = typeof rootElement.type === 'string' ? rootElement.type : '';
  if (LAYOUT_ONLY_ROOTS.has(type)) return false;
  if (type === 'Card') {
    const props = isPlainRecord(rootElement.props) ? rootElement.props : undefined;
    const hasTitle = typeof props?.title === 'string' && props.title.trim().length > 0;
    const hasDesc = typeof props?.description === 'string' && props.description.trim().length > 0;
    return hasTitle || hasDesc;
  }
  return true;
}

export function parseStreamingRenderUiInput(
  rawInput: string,
  resolveBaseSpec?: (targetToolId?: string) => AtelierUiSpec | undefined,
): StreamingRenderUiPreview | undefined {
  if (!rawInput || !rawInput.trim()) return undefined;
  const bounded =
    rawInput.length > MAX_STREAMING_UI_INPUT_CHARS
      ? rawInput.slice(0, MAX_STREAMING_UI_INPUT_CHARS)
      : rawInput;

  const parsed = parsePartialJson(bounded);
  if (!isPlainRecord(parsed)) {
    const fallbackTitle = parseRenderUiTitleFromInput(bounded);
    return fallbackTitle
      ? { title: fallbackTitle, elementCount: 0, hasMorePending: true }
      : undefined;
  }

  const title =
    typeof parsed.title === 'string' && parsed.title.trim()
      ? parsed.title.trim().slice(0, 160)
      : undefined;
  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 300)
      : undefined;

  let rawSpec = parsed.spec;
  if (
    !isPlainRecord(rawSpec) &&
    typeof parsed.template === 'string' &&
    isPlainRecord(parsed.data)
  ) {
    const compiled = compileUiTemplate(parsed.template, parsed.data, title);
    if (compiled.ok && isPlainRecord(compiled.spec)) {
      rawSpec = compiled.spec;
    }
  }
  if (!isPlainRecord(rawSpec) && Array.isArray(parsed.patches) && resolveBaseSpec) {
    const targetId =
      typeof parsed.targetToolId === 'string' && parsed.targetToolId.trim()
        ? parsed.targetToolId.trim()
        : undefined;
    const baseSpec = resolveBaseSpec(targetId);
    if (baseSpec) {
      const patched = applyPartialUiSpecPatches(baseSpec, parsed.patches);
      if (patched) {
        rawSpec = patched;
      }
    }
  }
  if (!isPlainRecord(rawSpec)) {
    return title || summary ? { title, summary, elementCount: 0, hasMorePending: true } : undefined;
  }

  const root = rawSpec.root;
  const rawElements = rawSpec.elements;
  if (
    typeof root !== 'string' ||
    !root.trim() ||
    !isPlainRecord(rawElements) ||
    !Object.hasOwn(rawElements, root)
  ) {
    return title || summary ? { title, summary, elementCount: 0, hasMorePending: true } : undefined;
  }

  const componentSchemas = atelierUiCatalog.data.components as Record<
    string,
    { props: { safeParse: (input: unknown) => { success: boolean; data?: unknown } } }
  >;

  const validElements = new Map<string, Record<string, unknown>>();
  let inspected = 0;
  for (const [id, rawElement] of Object.entries(rawElements)) {
    if (inspected >= MAX_UI_ELEMENTS) break;
    inspected += 1;
    if (DANGEROUS_KEYS.has(id) || !isPlainRecord(rawElement)) continue;
    const type = rawElement.type;
    if (typeof type !== 'string' || !ALLOWED_UI_COMPONENTS.has(type)) continue;

    const normalized = normalizeUiElement(rawElement);
    // Streaming preview is read-only; strip partially-streamed action bindings and watchers.
    delete normalized.on;
    delete normalized.watch;
    // Do not hide root during streaming.
    if (id === root) {
      delete normalized.visible;
    }
    // Drop incomplete repeat definitions while streaming so the runtime never throws.
    if (
      normalized.repeat !== undefined &&
      (!isPlainRecord(normalized.repeat) ||
        typeof normalized.repeat.statePath !== 'string' ||
        !normalized.repeat.statePath.trim())
    ) {
      delete normalized.repeat;
    }

    const schema = componentSchemas[type]?.props;
    if (!schema) continue;
    const propsCheck = schema.safeParse(normalized.props ?? {});
    if (!propsCheck.success) continue;

    normalized.props = propsCheck.data;
    validElements.set(id, normalized);
  }

  if (!validElements.has(root)) {
    return title || summary ? { title, summary, elementCount: 0, hasMorePending: true } : undefined;
  }

  // Prune dangling child references & guard against cycles / excessive depth.
  const prunedElements: Record<string, Record<string, unknown>> = {};
  const visiting = new Set<string>();

  const visit = (nodeId: string, depth: number): boolean => {
    if (depth > MAX_UI_TREE_DEPTH) return false;
    if (visiting.has(nodeId)) return false;
    if (Object.hasOwn(prunedElements, nodeId)) return true;
    const element = validElements.get(nodeId);
    if (!element) return false;

    visiting.add(nodeId);
    const rawChildren = Array.isArray(element.children) ? element.children : [];
    const safeChildren: string[] = [];
    for (const childId of rawChildren) {
      if (typeof childId === 'string' && validElements.has(childId) && visit(childId, depth + 1)) {
        safeChildren.push(childId);
      }
    }

    let safeSlots: Record<string, unknown> | undefined;
    if (isPlainRecord(element.slots)) {
      const nextSlots: Record<string, unknown> = {};
      for (const [slotName, slotValue] of Object.entries(element.slots)) {
        if (Array.isArray(slotValue)) {
          const filtered = slotValue.filter(
            (childId): childId is string =>
              typeof childId === 'string' &&
              validElements.has(childId) &&
              visit(childId, depth + 1),
          );
          if (filtered.length > 0) nextSlots[slotName] = filtered;
        } else if (
          typeof slotValue === 'string' &&
          validElements.has(slotValue) &&
          visit(slotValue, depth + 1)
        ) {
          nextSlots[slotName] = slotValue;
        }
      }
      if (Object.keys(nextSlots).length > 0) safeSlots = nextSlots;
    }

    visiting.delete(nodeId);
    const nextElement: Record<string, unknown> = {
      ...element,
      children: safeChildren,
    };
    if (safeSlots) nextElement.slots = safeSlots;
    else delete nextElement.slots;
    prunedElements[nodeId] = nextElement;
    return true;
  };

  visit(root, 1);

  const elementCount = Object.keys(prunedElements).length;
  const rootElement = prunedElements[root];
  if (!rootElement || !hasRenderableRootContent(rootElement, elementCount)) {
    return title || summary ? { title, summary, elementCount: 0, hasMorePending: true } : undefined;
  }

  const specCandidate: Record<string, unknown> = {
    root,
    elements: prunedElements,
  };
  if (isPlainRecord(rawSpec.state)) {
    specCandidate.state = rawSpec.state;
  }

  const validatedSpec = atelierUiCatalog.zodSchema().safeParse(specCandidate);
  if (!validatedSpec.success) {
    return title || summary ? { title, summary, elementCount: 0, hasMorePending: true } : undefined;
  }

  return {
    title,
    summary,
    spec: validatedSpec.data,
    elementCount,
    hasMorePending: true,
  };
}
