/**
 * @file 提供扩展输入校验与语义化错误码归类函数。
 * @implementation 解析 extensionInputSchema 校验错误并筛选匹配的 union 分支，输出稳定的 ExtensionValidationCode。
 * @updated 2026-12-26T06:15:00-06:00
 */
import type { z } from 'zod';
import { checkMcpHttpUrl, extensionInputSchema, type ExtensionInput } from './schemas.js';

export type ExtensionValidationCode =
  | 'invalid_name'
  | 'description_too_long'
  | 'source_too_long'
  | 'body_required'
  | 'body_too_long'
  | 'invalid_url'
  | 'unsafe_url'
  | 'invalid_token_env'
  | 'invalid_env_name'
  | 'too_many_env_names'
  | 'invalid_command'
  | 'invalid_args'
  | 'too_many_args'
  | 'invalid_input';

function classifyValidationIssue(
  issue: z.ZodIssue,
  raw: unknown,
): ExtensionValidationCode | undefined {
  const path = issue.path;
  const field = path[0];
  if (field === 'name') return 'invalid_name';
  if (field === 'description') return 'description_too_long';
  if (field === 'source') return 'source_too_long';
  if (field === 'body') {
    return issue.code === 'too_small' ? 'body_required' : 'body_too_long';
  }
  if (field === 'transport') {
    const nested = path[1];
    if (nested === 'url') {
      const url =
        typeof raw === 'object' &&
        raw !== null &&
        'transport' in raw &&
        typeof raw.transport === 'object' &&
        raw.transport !== null &&
        'url' in raw.transport &&
        typeof raw.transport.url === 'string'
          ? raw.transport.url
          : '';
      return checkMcpHttpUrl(url) === 'unsafe' ? 'unsafe_url' : 'invalid_url';
    }
    if (nested === 'tokenEnv') return 'invalid_token_env';
    if (nested === 'command') return 'invalid_command';
    if (nested === 'envNames') {
      return path.length === 2 && issue.code === 'too_big'
        ? 'too_many_env_names'
        : 'invalid_env_name';
    }
    if (nested === 'args') {
      return path.length === 2 && issue.code === 'too_big' ? 'too_many_args' : 'invalid_args';
    }
  }
  return undefined;
}

function selectUnionBranchIssues(error: z.ZodError, raw: unknown): readonly z.ZodIssue[] {
  const kind =
    typeof raw === 'object' && raw !== null && 'kind' in raw && typeof raw.kind === 'string'
      ? raw.kind
      : undefined;
  const transportType =
    typeof raw === 'object' &&
    raw !== null &&
    'transport' in raw &&
    typeof raw.transport === 'object' &&
    raw.transport !== null &&
    'type' in raw.transport &&
    typeof raw.transport.type === 'string'
      ? raw.transport.type
      : undefined;
  const flattened: z.ZodIssue[] = [];
  for (const issue of error.issues) {
    if (issue.code === 'invalid_union') {
      for (const branch of issue.errors) {
        const matchesKind =
          !kind ||
          !branch.some(
            (sub) =>
              sub.path.length === 1 && sub.path[0] === 'kind' && sub.code === 'invalid_value',
          );
        const matchesTransport =
          !transportType ||
          !branch.some(
            (sub) =>
              sub.path.length === 2 &&
              sub.path[0] === 'transport' &&
              sub.path[1] === 'type' &&
              sub.code === 'invalid_value',
          );
        if (matchesKind && matchesTransport) {
          flattened.push(...branch);
        }
      }
    } else {
      flattened.push(issue);
    }
  }
  return flattened.length ? flattened : error.issues;
}

export function validateExtensionInput(
  raw: unknown,
):
  | { ok: true; data: ExtensionInput }
  | { ok: false; code: ExtensionValidationCode; error: z.ZodError } {
  const parsed = extensionInputSchema.safeParse(raw);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issues = selectUnionBranchIssues(parsed.error, raw);
  for (const issue of issues) {
    const code = classifyValidationIssue(issue, raw);
    if (code) return { ok: false, code, error: parsed.error };
  }
  return { ok: false, code: 'invalid_input', error: parsed.error };
}
