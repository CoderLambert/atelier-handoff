/**
 * @file 提供生成式 UI 卡片动作所需的状态提取、指针解析与带状态回复格式化纯函数。
 * @implementation 从 actions.ts 抽离无副作用的状态过滤与表单键识别工具，供动作处理器与测试直接复用。
 * @updated 2026-12-26T06:22:00-08:00
 */
import type { StateModel } from '@json-render/core';
import type { AtelierUiSpec } from '@shared/ui-catalog';

const FORM_COMPONENT_TYPES = new Set([
  'Input',
  'Textarea',
  'Select',
  'Switch',
  'CheckboxGroup',
  'RadioGroup',
]);
const UI_ONLY_COMPONENT_TYPES = new Set(['Tabs', 'Accordion']);

export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function extractBoundRootKey(propValue: unknown): string | undefined {
  const rec = asRecord(propValue);
  if (typeof rec.$bindState !== 'string') return undefined;
  const trimmed = rec.$bindState.replace(/^\/+/u, '');
  const rootKey = trimmed.split('/')[0]?.trim();
  return rootKey || undefined;
}

export function extractUiOnlyStateKeys(spec: AtelierUiSpec): ReadonlySet<string> {
  const tabBoundKeys = new Set<string>();
  const formBoundKeys = new Set<string>();

  for (const rawElement of Object.values(spec.elements ?? {})) {
    const el = asRecord(rawElement);
    const type = typeof el.type === 'string' ? el.type : '';
    const props = asRecord(el.props);
    if (UI_ONLY_COMPONENT_TYPES.has(type)) {
      const key = extractBoundRootKey(props.value);
      if (key) tabBoundKeys.add(key);
    } else if (FORM_COMPONENT_TYPES.has(type)) {
      const valueKey = extractBoundRootKey(props.value);
      if (valueKey) formBoundKeys.add(valueKey);
      const checkedKey = extractBoundRootKey(props.checked);
      if (checkedKey) formBoundKeys.add(checkedKey);
    }
  }

  return new Set([...tabBoundKeys].filter((key) => !formBoundKeys.has(key)));
}

function resolveStatePointer(state: StateModel, rawPath: string): unknown {
  const normalized = rawPath.replace(/^\/+/u, '').trim();
  if (!normalized) return undefined;
  const segments = normalized.split('/').filter(Boolean);
  let cursor: unknown = state;
  for (const segment of segments) {
    if (typeof cursor !== 'object' || cursor === null || Array.isArray(cursor)) {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

export interface FormatReplyStateOptions {
  excludeKeys?: ReadonlySet<string>;
  includePaths?: readonly string[];
}

export function formatReplyWithState(
  message: string,
  state: StateModel,
  includeState?: boolean,
  options?: FormatReplyStateOptions,
): string {
  const trimmed = message.trim();
  if (!includeState) return trimmed;

  const filtered: Record<string, unknown> = {};
  if (options?.includePaths && options.includePaths.length > 0) {
    for (const rawPath of options.includePaths) {
      const normalized = rawPath.replace(/^\/+/u, '').trim();
      if (!normalized) continue;
      const value = resolveStatePointer(state, normalized);
      if (value !== undefined) {
        filtered[normalized] = value;
      }
    }
  } else {
    for (const [key, value] of Object.entries(state)) {
      if (value === undefined) continue;
      if (key.startsWith('_') || key.startsWith('$')) continue;
      if (options?.excludeKeys?.has(key)) continue;
      filtered[key] = value;
    }
  }

  if (Object.keys(filtered).length === 0) return trimmed;
  const payload = JSON.stringify(filtered, null, 2);
  return `${trimmed}\n\n\`\`\`json\n${payload}\n\`\`\``;
}
