/**
 * @file 从 Claude Code 文件投影只读目录所需的原生字段。
 * @implementation 受限解析 YAML；保留原文并标识正文是否为空，目录与草稿共用保留名校验。
 * @updated 2026-12-31T21:49:00+08:00
 */
import { parseDocument } from 'yaml';
import { z } from 'zod';

export const isReservedAgentName = (name: string) => /^(?:atelier-|snippet-architect$)/i.test(name);
const entry = z.string().trim().min(1);
// Only top-level commas separate names. Never turn a fragment of a restriction into a grant.
function toolEntries(text: string) {
  const result: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '\\') i++;
    else if (char === '(') depth++;
    else if (char === ')') depth--;
    else if (char === ',' && depth === 0) {
      result.push(text.slice(start, i).trim());
      start = i + 1;
    }
    if (depth < 0) throw new Error('INVALID_FRONTMATTER');
  }
  if (depth) throw new Error('INVALID_FRONTMATTER');
  result.push(text.slice(start).trim());
  return result.filter(Boolean);
}
const toolList = z.union([z.array(entry), z.string().transform(toolEntries)]);
const metadata = z.object({
  name: z
    .string()
    .min(1)
    .max(256)
    .regex(/^[^:\p{Cc}]+$/u)
    .refine((name) => name.trim() === name),
  description: entry,
  model: entry.max(256).optional(),
  tools: toolList.optional(),
  disallowedTools: toolList.optional(),
  maxTurns: z.int().positive().optional(),
});

/** Absence of a name denotes a companion document, not a broken definition. */
export function parseNativeAgent(raw: string) {
  const text = raw.replace(/^\uFEFF/u, '').replaceAll('\r\n', '\n');
  if (!text.startsWith('---\n')) return undefined;
  const header = /^---\n([\s\S]*?)^---[ \t]*$/mu.exec(text);
  if (!header) throw new Error('INVALID_FRONTMATTER');
  const doc = parseDocument(header[1] ?? '', { uniqueKeys: true, prettyErrors: false });
  if (doc.errors.length || doc.warnings.length) throw new Error('INVALID_FRONTMATTER');
  const value: unknown = doc.toJS({ maxAliasCount: 0 });
  if (value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_FRONTMATTER');
  if (!Object.hasOwn(value, 'name')) return undefined;
  const data = metadata.parse(value);
  return {
    raw,
    instructions: text.slice(header[0].length).trim(),
    hasInstructions: Boolean(text.slice(header[0].length).trim()),
    ...data,
    hasUnmappedFields: Object.keys(value).some((key) => !Object.hasOwn(metadata.shape, key)),
  };
}
