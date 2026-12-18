/**
 * @file 提供 {{var}} 模板变量替换、内置动态变量（$timestamp/$uuid）与防循环引用保护。
 * @implementation 支持递归深度限制（默认 5 层）与环路检测，同时提供前端芯片高亮与脱敏预览所需的 token 解析工具。
 * @updated 2026-12-18T12:22:00-08:00
 */

const VAR_PATTERN = /\{\{\s*([a-zA-Z0-9_$.-]+)\s*\}\}/gu;
export const MAX_TEMPLATE_DEPTH = 5;

export interface TemplateContext {
  variables: Readonly<Record<string, string>>;
  secretKeys?: ReadonlySet<string>;
  nowMs?: () => number;
  uuid?: () => string;
}

export interface TemplateToken {
  raw: string;
  name: string;
  isBuiltin: boolean;
  isSecret: boolean;
  resolved: boolean;
  preview: string;
}

function defaultUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/gu, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function resolveBuiltin(name: string, ctx: TemplateContext): string | null {
  const now = ctx.nowMs ? ctx.nowMs() : Date.now();
  switch (name) {
    case '$timestamp':
      return String(Math.floor(now / 1000));
    case '$timestampMs':
      return String(now);
    case '$isoTimestamp':
      return new Date(now).toISOString();
    case '$uuid':
    case '$guid':
      return ctx.uuid ? ctx.uuid() : defaultUuid();
    case '$randomInt':
      return String(Math.floor(Math.random() * 10000));
    default:
      return null;
  }
}

export function resolveTemplateString(
  input: string,
  ctx: TemplateContext,
  maxDepth = MAX_TEMPLATE_DEPTH,
): string {
  if (!input || !input.includes('{{')) return input;

  function expand(text: string, depth: number, stack: ReadonlySet<string>): string {
    if (depth >= maxDepth || !text.includes('{{')) return text;
    return text.replace(VAR_PATTERN, (fullMatch, rawName: string) => {
      const name = rawName.trim();
      const builtin = resolveBuiltin(name, ctx);
      if (builtin !== null) return builtin;

      if (stack.has(name)) {
        // Cycle detected — stop expanding this token safely.
        return fullMatch;
      }
      if (!Object.prototype.hasOwnProperty.call(ctx.variables, name)) {
        return fullMatch;
      }
      const nextVal = ctx.variables[name] ?? '';
      if (!nextVal.includes('{{')) return nextVal;
      const nextStack = new Set(stack);
      nextStack.add(name);
      return expand(nextVal, depth + 1, nextStack);
    });
  }

  return expand(input, 0, new Set());
}

export function extractTemplateTokens(input: string, ctx: TemplateContext): TemplateToken[] {
  if (!input || !input.includes('{{')) return [];
  const seen = new Set<string>();
  const tokens: TemplateToken[] = [];
  for (const match of input.matchAll(VAR_PATTERN)) {
    const raw = match[0];
    const name = (match[1] ?? '').trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);

    const isBuiltin = name.startsWith('$');
    const isSecret = Boolean(ctx.secretKeys?.has(name));
    if (isBuiltin) {
      const preview = resolveBuiltin(name, ctx);
      tokens.push({
        raw,
        name,
        isBuiltin: true,
        isSecret: false,
        resolved: preview !== null,
        preview: preview ?? 'unknown builtin',
      });
      continue;
    }

    const exists = Object.prototype.hasOwnProperty.call(ctx.variables, name) || isSecret;
    const resolvedVal = exists && !isSecret ? resolveTemplateString(ctx.variables[name] ?? '', ctx) : '';
    tokens.push({
      raw,
      name,
      isBuiltin: false,
      isSecret,
      resolved: exists,
      preview: isSecret ? '••• (encrypted secret)' : exists ? resolvedVal || '(empty)' : 'undefined',
    });
  }
  return tokens;
}
