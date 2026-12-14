/**
 * @file 校验并解析 Atelier 生成式 UI 的 Spec 与工具输出。
 * @implementation 组合体积上限、节点数上限、有向无环图检测、Catalog Schema 校验、动作白名单与 URL/路径安全核验，同时提供前端工具输出解析函数。
 * @updated 2026-12-14T00:16:00-08:00
 */
import type { Spec } from '@json-render/core';
import { z } from 'zod';
import { isValidPanelAction } from '../actions/index.js';
import {
  ALLOWED_UI_ACTIONS,
  createTicketDraftActionParamsSchema,
  openPanelActionParamsSchema,
  ALLOWED_UI_COMPONENTS,
  atelierUiCatalog,
  COMPONENT_SUPPORTED_EVENTS,
  type AtelierUiSpec,
} from './catalog.js';

export const MAX_UI_SPEC_BYTES = 28 * 1024;
export const MAX_UI_ELEMENTS = 80;
export const MAX_UI_TREE_DEPTH = 12;
const DANGEROUS_ELEMENT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ELEMENT_META_KEYS = new Set([
  'type',
  'props',
  'children',
  'slots',
  'visible',
  'on',
  'watch',
  'repeat',
]);
// Element-level meta fields that models sometimes mistakenly nest inside props.
// json-render only honors them at element level, so they must be hoisted during normalization.
const HOISTABLE_PROPS_META_KEYS = ['on', 'watch', 'visible', 'repeat'] as const;
const MAX_WATCH_PATHS_PER_ELEMENT = 10;
const MAX_WATCH_BINDINGS_PER_PATH = 10;

function isSafeStatePointer(pointer: string): boolean {
  if (!pointer.startsWith('/') || pointer.length > 300) return false;
  return pointer
    .slice(1)
    .split('/')
    .every((seg) => !DANGEROUS_ELEMENT_KEYS.has(seg));
}
const EVENT_ALIASES_BY_CANONICAL: Readonly<Record<string, readonly string[]>> = {
  press: ['click', 'submit'],
  change: ['input', 'select', 'toggle', 'checkedChange', 'valueChange', 'tabChange'],
};

function resolveComponentEventName(componentType: string, rawEvent: string): string {
  const supported = COMPONENT_SUPPORTED_EVENTS[componentType] ?? [];
  if (supported.includes(rawEvent)) return rawEvent;
  for (const canonical of supported) {
    if (EVENT_ALIASES_BY_CANONICAL[canonical]?.includes(rawEvent)) {
      return canonical;
    }
  }
  return rawEvent;
}

function extractDefaultSlotChildren(rawElement: Record<string, unknown>): string[] | undefined {
  if (isPlainRecord(rawElement.slots) && rawElement.slots.default !== undefined) {
    const rawSlot = rawElement.slots.default;
    const list = Array.isArray(rawSlot) ? rawSlot : [rawSlot];
    if (list.every((item) => typeof item === 'string')) return list;
  }
  if (isPlainRecord(rawElement.props) && Array.isArray(rawElement.props.children)) {
    if (rawElement.props.children.every((item) => typeof item === 'string')) {
      return rawElement.props.children;
    }
  }
  return undefined;
}

export function normalizeUiElement(rawElement: Record<string, unknown>): Record<string, unknown> {
  const hasTopChildren = Array.isArray(rawElement.children) && rawElement.children.length > 0;
  const fallbackChildren = !hasTopChildren ? extractDefaultSlotChildren(rawElement) : undefined;
  const children =
    rawElement.children !== undefined && hasTopChildren
      ? rawElement.children
      : (fallbackChildren ?? (rawElement.children === undefined ? [] : rawElement.children));

  let slots = rawElement.slots;
  if (isPlainRecord(slots) && 'default' in slots) {
    const restSlots = Object.fromEntries(
      Object.entries(slots).filter(([slotName]) => slotName !== 'default'),
    );
    slots = Object.keys(restSlots).length > 0 ? restSlots : undefined;
  }

  if (rawElement.props !== undefined && !isPlainRecord(rawElement.props)) {
    const next: Record<string, unknown> = { ...rawElement, children };
    if (slots === undefined) delete next.slots;
    else next.slots = slots;
    return next;
  }

  const normalized: Record<string, unknown> = { children };
  const hoistedProps: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawElement)) {
    if (key === 'slots') {
      if (slots !== undefined) normalized.slots = slots;
    } else if (key === 'props') {
      continue;
    } else if (ELEMENT_META_KEYS.has(key)) {
      normalized[key] = value;
    } else if (!DANGEROUS_ELEMENT_KEYS.has(key)) {
      hoistedProps[key] = value;
    }
  }
  const existingProps = isPlainRecord(rawElement.props) ? { ...rawElement.props } : {};
  if (fallbackChildren && 'children' in existingProps) {
    delete existingProps.children;
  }
  // Hoist element-level meta fields accidentally nested inside props so the
  // json-render runtime (which only reads element.on / element.visible / element.repeat)
  // actually receives them.
  for (const metaKey of HOISTABLE_PROPS_META_KEYS) {
    if (Object.hasOwn(existingProps, metaKey)) {
      if (normalized[metaKey] === undefined && existingProps[metaKey] !== undefined) {
        normalized[metaKey] = existingProps[metaKey];
      }
      delete existingProps[metaKey];
    }
  }
  // Normalize common LLM event aliases (e.g. click/submit -> press, input/toggle/select -> change)
  // against each component's declared supported events in catalog.ts.
  if (typeof normalized.type === 'string' && isPlainRecord(normalized.on)) {
    const nextOn: Record<string, unknown> = {};
    for (const [rawEvent, binding] of Object.entries(normalized.on)) {
      const canonical = resolveComponentEventName(normalized.type, rawEvent);
      if (nextOn[canonical] === undefined) {
        nextOn[canonical] = binding;
      }
    }
    normalized.on = nextOn;
  }
  normalized.props = { ...hoistedProps, ...existingProps };
  return normalized;
}

export interface UiSpecValidationIssue {
  path: string;
  message: string;
}

export type UiSpecValidationResult =
  | {
      ok: true;
      spec: AtelierUiSpec;
      elementCount: number;
      actions: string[];
      byteLength: number;
    }
  | {
      ok: false;
      issues: UiSpecValidationIssue[];
    };

export const renderUiToolOutputSchema = z.object({
  ok: z.literal(true),
  version: z.literal(1),
  title: z.string().max(160).optional(),
  summary: z.string().max(300).optional(),
  targetToolId: z.string().max(120).optional(),
  patchCount: z.number().int().min(1).max(40).optional(),
  elementCount: z.number().int().min(1).max(MAX_UI_ELEMENTS),
  actions: z.array(z.string()).max(20),
  spec: z.unknown(),
});

export interface ParsedRenderUiOutput {
  title?: string;
  summary?: string;
  targetToolId?: string;
  patchCount?: number;
  spec: AtelierUiSpec;
  elementCount: number;
  actions: string[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function collectActionBindings(
  onField: unknown,
): Array<{ event: string; action?: string; params?: unknown }> {
  if (!isPlainRecord(onField)) return [];
  const bindings: Array<{ event: string; action?: string; params?: unknown }> = [];
  for (const [event, rawBinding] of Object.entries(onField)) {
    const list = Array.isArray(rawBinding) ? rawBinding : [rawBinding];
    for (const item of list) {
      if (isPlainRecord(item)) {
        bindings.push({
          event,
          action: typeof item.action === 'string' ? item.action : undefined,
          params: item.params,
        });
      }
    }
  }
  return bindings;
}

export function validateUiSpec(rawSpec: unknown): UiSpecValidationResult {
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

  const usedActions = new Set<string>();
  const childGraph = new Map<string, string[]>();

  for (const [id, rawElement] of elementEntries) {
    if (DANGEROUS_ELEMENT_KEYS.has(id)) {
      issues.push({ path: `elements.${id}`, message: `禁止使用危险属性名 "${id}" 作为元素 ID。` });
      continue;
    }
    if (!isPlainRecord(rawElement)) {
      issues.push({ path: `elements.${id}`, message: '元素定义必须是对象。' });
      continue;
    }
    const type = rawElement.type;
    if (typeof type !== 'string' || !ALLOWED_UI_COMPONENTS.has(type)) {
      issues.push({
        path: `elements.${id}.type`,
        message: `不支持的组件类型 "${String(type)}"，仅允许 Catalog 白名单组件。`,
      });
    }

    const childIds: string[] = [];
    if (rawElement.children !== undefined) {
      if (!Array.isArray(rawElement.children)) {
        issues.push({
          path: `elements.${id}.children`,
          message: 'children 必须是字符串 ID 数组。',
        });
      } else {
        for (const childId of rawElement.children) {
          if (typeof childId !== 'string' || !Object.hasOwn(elements, childId)) {
            issues.push({
              path: `elements.${id}.children`,
              message: `引用了不存在的子元素 "${String(childId)}"。`,
            });
          } else {
            childIds.push(childId);
          }
        }
      }
    }
    if (isPlainRecord(rawElement.slots)) {
      for (const [slotName, slotValue] of Object.entries(rawElement.slots)) {
        const slotList = Array.isArray(slotValue) ? slotValue : [slotValue];
        for (const childId of slotList) {
          if (typeof childId !== 'string' || !Object.hasOwn(elements, childId)) {
            issues.push({
              path: `elements.${id}.slots.${slotName}`,
              message: `插槽引用了不存在的子元素 "${String(childId)}"。`,
            });
          } else {
            childIds.push(childId);
          }
        }
      }
    }
    if (
      childIds.length === 0 &&
      isPlainRecord(rawElement.props) &&
      Array.isArray(rawElement.props.children)
    ) {
      for (const childId of rawElement.props.children) {
        if (typeof childId === 'string' && Object.hasOwn(elements, childId)) {
          childIds.push(childId);
        }
      }
    }
    childGraph.set(id, childIds);

    const nestedProps = isPlainRecord(rawElement.props) ? rawElement.props : undefined;
    const nestedOn = nestedProps?.on;
    if (rawElement.on !== undefined && nestedOn !== undefined) {
      issues.push({
        path: `elements.${id}.on`,
        message: 'on 事件绑定必须声明在元素级，不能同时在元素级和 props 内重复声明。',
      });
    }
    const effectiveOn = rawElement.on ?? nestedOn;
    if (typeof type === 'string' && ALLOWED_UI_COMPONENTS.has(type) && isPlainRecord(effectiveOn)) {
      const supportedEvents = COMPONENT_SUPPORTED_EVENTS[type] ?? [];
      const seenCanonicalEvents = new Map<string, string>();
      for (const rawEvent of Object.keys(effectiveOn)) {
        const canonical = resolveComponentEventName(type, rawEvent);
        if (supportedEvents.length === 0) {
          issues.push({
            path: `elements.${id}.on.${rawEvent}`,
            message: `组件 "${type}" 不支持交互事件（不能声明 on.${rawEvent}）。`,
          });
          continue;
        }
        if (!supportedEvents.includes(canonical)) {
          issues.push({
            path: `elements.${id}.on.${rawEvent}`,
            message: `组件 "${type}" 不支持事件 "${rawEvent}"，仅支持：${supportedEvents.join(', ')}。`,
          });
          continue;
        }
        const previousRaw = seenCanonicalEvents.get(canonical);
        if (previousRaw !== undefined) {
          issues.push({
            path: `elements.${id}.on.${rawEvent}`,
            message: `事件 "${rawEvent}" 与 "${previousRaw}" 均映射到 "${canonical}"，请仅保留规范事件名 "${canonical}"。`,
          });
        } else {
          seenCanonicalEvents.set(canonical, rawEvent);
        }
      }
    }
    const validateBindings = (container: unknown, prefix: 'on' | 'watch') => {
      for (const binding of collectActionBindings(container)) {
        const basePath = `elements.${id}.${prefix}.${binding.event}`;
        if (!binding.action || !ALLOWED_UI_ACTIONS.has(binding.action)) {
          issues.push({
            path: basePath,
            message: `不支持的动作 "${String(binding.action)}"，仅允许白名单动作。`,
          });
          continue;
        }
        usedActions.add(binding.action);
        if (
          binding.action === 'open_url' &&
          isPlainRecord(binding.params) &&
          typeof binding.params.url === 'string' &&
          !isSafeHttpUrl(binding.params.url)
        ) {
          issues.push({
            path: `${basePath}.params.url`,
            message: 'open_url 仅允许 http 或 https 链接。',
          });
        }
        if (
          binding.action === 'open_file' &&
          isPlainRecord(binding.params) &&
          typeof binding.params.path === 'string' &&
          !isSafeProjectRelativePath(binding.params.path)
        ) {
          issues.push({
            path: `${basePath}.params.path`,
            message: 'open_file 仅允许项目内安全的相对路径（禁止绝对路径或 .. 越级）。',
          });
        }
        if (binding.action === 'open_panel') {
          const parsed = openPanelActionParamsSchema.safeParse(binding.params);
          if (!parsed.success) {
            issues.push({
              path: `${basePath}.params`,
              message:
                'open_panel 仅允许白名单工作台面板目标（atelier.git/files/browser/terminal/schedule/sideChat）。',
            });
          } else if (
            parsed.data.actionId &&
            !isValidPanelAction(parsed.data.target, parsed.data.actionId)
          ) {
            issues.push({
              path: `${basePath}.params.actionId`,
              message: `面板 "${parsed.data.target}" 不支持动作 "${parsed.data.actionId}"。`,
            });
          }
        }
        if (binding.action === 'create_ticket_draft') {
          const parsed = createTicketDraftActionParamsSchema.safeParse(binding.params);
          if (!parsed.success) {
            issues.push({
              path: `${basePath}.params`,
              message:
                'create_ticket_draft 需要合法的 title（1-160字）与 description（1-2000字）。',
            });
          }
        }
        if (
          (binding.action === 'setState' ||
            binding.action === 'pushState' ||
            binding.action === 'removeState') &&
          (!isPlainRecord(binding.params) ||
            typeof binding.params.statePath !== 'string' ||
            !isSafeStatePointer(binding.params.statePath))
        ) {
          issues.push({
            path: `${basePath}.params.statePath`,
            message: `${binding.action} 需要合法的 JSON Pointer statePath（以 / 开头且不含危险属性）。`,
          });
        }
      }
    };
    validateBindings(effectiveOn, 'on');

    const nestedWatch = nestedProps?.watch;
    if (rawElement.watch !== undefined && nestedWatch !== undefined) {
      issues.push({
        path: `elements.${id}.watch`,
        message: 'watch 级联规则必须声明在元素级，不能同时在元素级和 props 内重复声明。',
      });
    }
    const effectiveWatch = rawElement.watch ?? nestedWatch;
    if (effectiveWatch !== undefined) {
      if (!isPlainRecord(effectiveWatch)) {
        issues.push({
          path: `elements.${id}.watch`,
          message: 'watch 必须是状态路径（JSON Pointer）到动作绑定的映射表。',
        });
      } else {
        const watchEntries = Object.entries(effectiveWatch);
        if (watchEntries.length > MAX_WATCH_PATHS_PER_ELEMENT) {
          issues.push({
            path: `elements.${id}.watch`,
            message: `单个元素 watch 监听路径不能超过 ${MAX_WATCH_PATHS_PER_ELEMENT} 条。`,
          });
        }
        for (const [watchPath, rawBinding] of watchEntries) {
          if (!isSafeStatePointer(watchPath)) {
            issues.push({
              path: `elements.${id}.watch.${watchPath}`,
              message: `watch 监听路径 "${watchPath}" 必须是以 / 开头的合法 JSON Pointer。`,
            });
            continue;
          }
          if (Array.isArray(rawBinding) && rawBinding.length > MAX_WATCH_BINDINGS_PER_PATH) {
            issues.push({
              path: `elements.${id}.watch.${watchPath}`,
              message: `单条 watch 路径最多绑定 ${MAX_WATCH_BINDINGS_PER_PATH} 个动作。`,
            });
          }
        }
        validateBindings(effectiveWatch, 'watch');
      }
    }
  }

  // DFS cycle and max-depth validation from root.
  if (typeof root === 'string' && Object.hasOwn(elements, root)) {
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
    if (elementEntries.length > 1 && visited.size <= 1) {
      issues.push({
        path: `elements.${root}.children`,
        message: '根节点未通过 children 挂载任何子元素，会导致渲染结果为空白。',
      });
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const normalizedElements: Record<string, Record<string, unknown>> = {};
  for (const [id, rawElement] of elementEntries) {
    if (isPlainRecord(rawElement)) {
      normalizedElements[id] = normalizeUiElement(rawElement);
    }
  }
  const normalizedSpec = { ...rawSpec, elements: normalizedElements };
  const catalogResult = atelierUiCatalog.validate(normalizedSpec);
  if (!catalogResult.success || !catalogResult.data) {
    const zodIssues = catalogResult.error?.issues?.map((issue) => ({
      path: issue.path.join('.') || '$',
      message: issue.message,
    })) ?? [{ path: '$', message: 'spec 未通过 Catalog Schema 校验。' }];
    return { ok: false, issues: zodIssues };
  }

  return {
    ok: true,
    spec: catalogResult.data,
    elementCount: elementEntries.length,
    actions: [...usedActions],
    byteLength,
  };
}

export function parseRenderUiToolOutput(
  output: string,
): { ok: true; data: ParsedRenderUiOutput } | { ok: false; error: string } {
  if (!output.trim()) {
    return { ok: false, error: '工具输出为空。' };
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(output);
  } catch {
    return { ok: false, error: '工具输出不是有效的 JSON。' };
  }

  const envelope = renderUiToolOutputSchema.safeParse(parsedJson);
  if (!envelope.success) {
    return { ok: false, error: 'UI 渲染结果格式不匹配。' };
  }

  const validated = validateUiSpec(envelope.data.spec);
  if (!validated.ok) {
    return {
      ok: false,
      error: validated.issues.map((item) => `${item.path}: ${item.message}`).join('；'),
    };
  }

  return {
    ok: true,
    data: {
      title: envelope.data.title,
      summary: envelope.data.summary,
      ...(envelope.data.targetToolId ? { targetToolId: envelope.data.targetToolId } : {}),
      ...(envelope.data.patchCount ? { patchCount: envelope.data.patchCount } : {}),
      spec: validated.spec,
      elementCount: validated.elementCount,
      actions: validated.actions,
    },
  };
}

export function parseRenderUiTitleFromInput(inputSummary: string): string | undefined {
  if (!inputSummary.trim()) return undefined;
  try {
    const parsed: unknown = JSON.parse(inputSummary);
    if (isPlainRecord(parsed) && typeof parsed.title === 'string' && parsed.title.trim()) {
      return parsed.title.trim();
    }
  } catch {
    const match = /"title"\s*:\s*"([^"\\]{1,120})"/u.exec(inputSummary);
    if (match?.[1]?.trim()) return match[1].trim();
  }
  return undefined;
}

export function asRenderableSpec(spec: AtelierUiSpec): Spec {
  return spec;
}
