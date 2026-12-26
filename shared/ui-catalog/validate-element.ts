/**
 * @file 提供 Atelier 生成式 UI 元素的结构校验、事件名规范化与属性提升。
 * @implementation 校验组件白名单、子元素与插槽引用、on 事件支持列表与别名冲突，并负责将模型输出的元素结构规范化为 json-render 格式。
 * @updated 2026-12-26T02:15:00-06:00
 */
import { ALLOWED_UI_COMPONENTS, COMPONENT_SUPPORTED_EVENTS } from './catalog.js';
import {
  DANGEROUS_ELEMENT_KEYS,
  isPlainRecord,
  type UiSpecValidationIssue,
} from './validate-security.js';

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

const EVENT_ALIASES_BY_CANONICAL: Readonly<Record<string, readonly string[]>> = {
  press: ['click', 'submit'],
  change: ['input', 'select', 'toggle', 'checkedChange', 'valueChange', 'tabChange'],
};

export function resolveComponentEventName(componentType: string, rawEvent: string): string {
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

export interface ValidatedElementContext {
  element: Record<string, unknown>;
  type: unknown;
  nestedProps: Record<string, unknown> | undefined;
  childIds: string[];
  effectiveOn: unknown;
}

export function validateUiElement(
  id: string,
  rawElement: unknown,
  elements: Record<string, unknown>,
  issues: UiSpecValidationIssue[],
): ValidatedElementContext | null {
  if (DANGEROUS_ELEMENT_KEYS.has(id)) {
    issues.push({ path: `elements.${id}`, message: `禁止使用危险属性名 "${id}" 作为元素 ID。` });
    return null;
  }
  if (!isPlainRecord(rawElement)) {
    issues.push({ path: `elements.${id}`, message: '元素定义必须是对象。' });
    return null;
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

  return { element: rawElement, type, nestedProps, childIds, effectiveOn };
}
