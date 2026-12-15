/**
 * @file 提供基于 RFC 6902 JSON Patch 的生成式 UI Spec 增量更新与安全校验能力。
 * @implementation 复用 @json-render/core 的 applySpecPatch，在变更前后校验 JSON Pointer 安全性（防原型链污染）、操作数上限与完整 Catalog/DAG 约束。
 * @updated 2026-12-14T00:15:00-08:00
 */
import { applySpecStreamPatch, type JsonPatch } from '@json-render/core';
import { z } from 'zod';
import type { AtelierUiSpec } from './catalog.js';
import {
  validateUiSpec,
  type UiSpecValidationIssue,
  type UiSpecValidationResult,
} from './validate.js';

export const MAX_UI_PATCH_OPS = 40;
const DANGEROUS_POINTER_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export function isSafeJsonPointer(pointer: string): boolean {
  if (typeof pointer !== 'string' || !pointer.startsWith('/') || pointer.length > 300) {
    return false;
  }
  const segments = pointer.slice(1).split('/');
  return segments.every((segment) => {
    const unescaped = segment.replace(/~1/gu, '/').replace(/~0/gu, '~');
    return !DANGEROUS_POINTER_SEGMENTS.has(unescaped);
  });
}

const safePointerSchema = z
  .string()
  .min(1)
  .max(300)
  .refine(isSafeJsonPointer, 'JSON Pointer 必须以 / 开头且禁止包含危险属性路径。');

export const uiPatchOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('add'),
    path: safePointerSchema,
    value: z.unknown(),
  }),
  z.object({
    op: z.literal('replace'),
    path: safePointerSchema,
    value: z.unknown(),
  }),
  z.object({
    op: z.literal('remove'),
    path: safePointerSchema,
  }),
  z.object({
    op: z.literal('move'),
    from: safePointerSchema,
    path: safePointerSchema,
  }),
  z.object({
    op: z.literal('copy'),
    from: safePointerSchema,
    path: safePointerSchema,
  }),
  z.object({
    op: z.literal('test'),
    path: safePointerSchema,
    value: z.unknown(),
  }),
]);

export type UiPatchOp = z.infer<typeof uiPatchOpSchema>;

export const uiPatchesSchema = z.array(uiPatchOpSchema).min(1).max(MAX_UI_PATCH_OPS);

function cloneSpec(spec: AtelierUiSpec): Record<string, unknown> {
  return JSON.parse(JSON.stringify(spec)) as Record<string, unknown>;
}

export function applyUiSpecPatches(
  baseSpec: AtelierUiSpec,
  rawPatches: unknown,
): UiSpecValidationResult {
  const parsed = uiPatchesSchema.safeParse(rawPatches);
  if (!parsed.success) {
    const issues: UiSpecValidationIssue[] = parsed.error.issues.map((issue) => ({
      path: issue.path.length > 0 ? `patches.${issue.path.join('.')}` : 'patches',
      message: issue.message,
    }));
    return { ok: false, issues };
  }

  const draft = cloneSpec(baseSpec);
  for (let i = 0; i < parsed.data.length; i += 1) {
    const patch = parsed.data[i];
    if (!patch) continue;
    try {
      applySpecStreamPatch(draft, patch as JsonPatch);
    } catch (error) {
      return {
        ok: false,
        issues: [
          {
            path: `patches.${i}`,
            message:
              error instanceof Error
                ? error.message
                : `应用 JSON Patch（${patch.op} ${patch.path}）失败。`,
          },
        ],
      };
    }
  }

  return validateUiSpec(draft);
}

export function applyPartialUiSpecPatches(
  baseSpec: AtelierUiSpec,
  rawPatches: unknown,
): Record<string, unknown> | undefined {
  if (!Array.isArray(rawPatches) || rawPatches.length === 0) return undefined;
  const draft = cloneSpec(baseSpec);
  let appliedCount = 0;
  for (const item of rawPatches.slice(0, MAX_UI_PATCH_OPS)) {
    const parsed = uiPatchOpSchema.safeParse(item);
    if (!parsed.success) continue;
    try {
      applySpecStreamPatch(draft, parsed.data as JsonPatch);
      appliedCount += 1;
    } catch {
      // Ignore incomplete or failing patch ops during streaming preview.
    }
  }
  return appliedCount > 0 ? draft : undefined;
}
