/**
 * @file 校验并解析 Atelier 生成式 UI 的 Spec 与工具输出。
 * @implementation 编排安全预算、元素结构、动作与 watch 校验及 Catalog Schema 验证，并导出前端工具输出解析函数与兼容符号。
 * @updated 2026-12-26T02:15:00-06:00
 */
import type { Spec } from '@json-render/core';
import { z } from 'zod';
import { atelierUiCatalog, type AtelierUiSpec } from './catalog.js';
import { validateActionBindings, validateElementWatch } from './validate-action.js';
import { normalizeUiElement, validateUiElement } from './validate-element.js';
import {
  isPlainRecord,
  isSafeHttpUrl,
  isSafeProjectRelativePath,
  MAX_UI_ELEMENTS,
  MAX_UI_SPEC_BYTES,
  MAX_UI_TREE_DEPTH,
  validateSpecEnvelopeAndBudget,
  validateUiTreeGraph,
  type UiSpecValidationIssue,
} from './validate-security.js';

export {
  isSafeHttpUrl,
  isSafeProjectRelativePath,
  MAX_UI_ELEMENTS,
  MAX_UI_SPEC_BYTES,
  MAX_UI_TREE_DEPTH,
  normalizeUiElement,
  type UiSpecValidationIssue,
};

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

export function validateUiSpec(rawSpec: unknown): UiSpecValidationResult {
  const envelope = validateSpecEnvelopeAndBudget(rawSpec);
  if (!envelope.ok) {
    return envelope;
  }

  const { specRecord, root, elements, elementEntries, byteLength, issues } = envelope;
  const usedActions = new Set<string>();
  const childGraph = new Map<string, string[]>();

  for (const [id, rawElement] of elementEntries) {
    const validatedElement = validateUiElement(id, rawElement, elements, issues);
    if (!validatedElement) continue;

    childGraph.set(id, validatedElement.childIds);
    validateActionBindings(id, validatedElement.effectiveOn, 'on', usedActions, issues);
    validateElementWatch(
      id,
      validatedElement.element,
      validatedElement.nestedProps,
      usedActions,
      issues,
    );
  }

  validateUiTreeGraph(root, elements, elementEntries.length, childGraph, issues);

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const normalizedElements: Record<string, Record<string, unknown>> = {};
  for (const [id, rawElement] of elementEntries) {
    if (isPlainRecord(rawElement)) {
      normalizedElements[id] = normalizeUiElement(rawElement);
    }
  }
  const normalizedSpec = { ...specRecord, elements: normalizedElements };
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
