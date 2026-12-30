/**
 * @file 定义代码片段 v2 统一跨端契约、四源分层模型、安全路径/预算限制与 HTTP/MCP 请求响应 Zod Schema。
 * @implementation 基于 zod@4.6.7 使用 z.strictObject 与 z.iso.datetime，向后兼容内联片段包并支持声明式自动导入 imports、path 懒加载引用、稳定 id / overridesId 覆盖锚点、已解析四源合并响应 Schema 及 AI 检索元信息。
 * @updated 2026-12-30T05:16:00-08:00
 */
import { z } from 'zod';

export const SNIPPET_LAYERS = ['project', 'user', 'plugin', 'builtin'] as const;
export type SnippetLayer = (typeof SNIPPET_LAYERS)[number];

export const WRITABLE_SNIPPET_LAYERS = ['project', 'user'] as const;
export type WritableSnippetLayer = (typeof WRITABLE_SNIPPET_LAYERS)[number];

export const MAX_SNIPPET_PACK_FILE_BYTES = 256 * 1024;
export const MAX_PACKS_PER_LAYER = 32;
export const MAX_SNIPPETS_PER_PACK = 100;
export const MAX_SNIPPET_BODY_CHARS = 8192;
export const MAX_SNIPPET_BODY_LINES = 200;
export const MAX_SNIPPET_EXAMPLE_CHARS = 2048;
export const MAX_SNIPPET_EXAMPLE_LINES = 64;
export const MAX_SNIPPET_PREFIXES = 8;
export const MAX_SNIPPET_NOTES = 6;
export const MAX_SNIPPET_IMPORTS = 8;
const MAX_SNIPPET_IMPORT_NAMED = 24;
export const MAX_SNIPPET_UPSERT_BATCH = 20;

export const SAFE_PACK_ID_REGEX = /^[a-z0-9][a-z0-9._-]{0,63}$/u;
export const SAFE_SNIPPET_ID_REGEX = /^[a-z0-9][a-z0-9._:-]{0,95}$/u;
export const SAFE_CANONICAL_ID_REGEX = /^[a-z0-9][a-z0-9._:#-]{0,127}$/u;
export const SAFE_PREVIEW_LANG_REGEX = /^[a-z0-9][a-z0-9+#._-]{0,31}$/iu;
export const SAFE_SNIPPET_PACK_PATH_REGEX = /^\.\/snippets\/[a-z0-9][a-z0-9._-]{0,63}\.json$/u;
export const SAFE_SNIPPET_PREFIX_REGEX = /^\S{1,64}$/u;
const SAFE_IMPORT_IDENTIFIER_REGEX = /^[A-Za-z_$][A-Za-z0-9_$]*$/u;
const SAFE_IMPORT_NAMED_ITEM_REGEX =
  /^(?:type\s+)?[A-Za-z_$][A-Za-z0-9_$]*(?:\s+as\s+[A-Za-z_$][A-Za-z0-9_$]*)?$/u;
const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/u;

export function isSafeHttpDocsUrl(raw: string): boolean {
  if (CONTROL_CHAR_REGEX.test(raw)) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const safeDocsUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .refine(isSafeHttpDocsUrl, { message: 'docsUrl must be a valid http(s) URL.' });

export const safePreviewLanguageSchema = z
  .string()
  .trim()
  .regex(SAFE_PREVIEW_LANG_REGEX, { message: 'previewLanguage contains invalid characters.' });

export const snippetPrefixSingleSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(SAFE_SNIPPET_PREFIX_REGEX, { message: 'Snippet prefix cannot contain whitespace.' });

export const snippetPrefixSchema = z.union([
  snippetPrefixSingleSchema,
  z.array(snippetPrefixSingleSchema).min(1).max(MAX_SNIPPET_PREFIXES),
]);

export const snippetBodySchema = z.union([
  z.string().min(1).max(MAX_SNIPPET_BODY_CHARS),
  z
    .array(z.string().max(1024))
    .min(1)
    .max(MAX_SNIPPET_BODY_LINES)
    .refine((lines) => lines.join('\n').length <= MAX_SNIPPET_BODY_CHARS, {
      message: 'Snippet body exceeds maximum length.',
    }),
]);

export const snippetExampleSchema = z.union([
  z.string().min(1).max(MAX_SNIPPET_EXAMPLE_CHARS),
  z
    .array(z.string().max(1024))
    .min(1)
    .max(MAX_SNIPPET_EXAMPLE_LINES)
    .refine((lines) => lines.join('\n').length <= MAX_SNIPPET_EXAMPLE_CHARS, {
      message: 'Snippet example exceeds maximum length.',
    }),
]);

export const snippetImportSpecSchema = z
  .strictObject({
    module: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine((v) => !CONTROL_CHAR_REGEX.test(v), {
        message: 'Import module specifier cannot contain control characters.',
      }),
    named: z
      .array(
        z.string().trim().min(1).max(128).regex(SAFE_IMPORT_NAMED_ITEM_REGEX, {
          message: 'Invalid named import identifier.',
        }),
      )
      .min(1)
      .max(MAX_SNIPPET_IMPORT_NAMED)
      .optional(),
    default: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(SAFE_IMPORT_IDENTIFIER_REGEX, {
        message: 'Invalid default import identifier.',
      })
      .optional(),
    namespace: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(SAFE_IMPORT_IDENTIFIER_REGEX, {
        message: 'Invalid namespace import identifier.',
      })
      .optional(),
    isTypeOnly: z.boolean().optional(),
    sideEffect: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    const hasNamed = Array.isArray(val.named) && val.named.length > 0;
    const hasDefault = typeof val.default === 'string' && val.default.length > 0;
    const hasNamespace = typeof val.namespace === 'string' && val.namespace.length > 0;
    const hasBinding = hasNamed || hasDefault || hasNamespace;
    const isSideEffect = val.sideEffect === true;

    if (!isSideEffect && !hasBinding) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Import spec must declare at least one of named, default, namespace, or sideEffect: true.',
      });
    }
    if (isSideEffect && hasBinding) {
      ctx.addIssue({
        code: 'custom',
        message: 'sideEffect import cannot be combined with named, default, or namespace bindings.',
      });
    }
    if (isSideEffect && val.isTypeOnly) {
      ctx.addIssue({
        code: 'custom',
        message: 'sideEffect import cannot be marked isTypeOnly.',
      });
    }
    if (hasNamespace && hasNamed) {
      ctx.addIssue({
        code: 'custom',
        message: 'namespace import cannot be combined with named imports.',
      });
    }
  });

export type SnippetImportSpec = z.infer<typeof snippetImportSpecSchema>;

export const snippetLayerSchema = z.enum(SNIPPET_LAYERS);
export const writableSnippetLayerSchema = z.enum(WRITABLE_SNIPPET_LAYERS);

export const snippetSourceMetaSchema = z.strictObject({
  origin: z.enum(['builtin', 'plugin', 'user', 'project', 'ai-generated', 'vscode-import']),
  updatedAt: z.iso.datetime().optional(),
  generatedByRunId: z.string().trim().min(1).max(128).optional(),
});

export type SnippetSourceMeta = z.infer<typeof snippetSourceMetaSchema>;

export const pluginSnippetItemSchema = z.strictObject({
  id: z.string().regex(SAFE_SNIPPET_ID_REGEX).optional(),
  overridesId: z.string().regex(SAFE_CANONICAL_ID_REGEX).optional(),
  disabled: z.boolean().optional(),
  prefix: snippetPrefixSchema,
  body: snippetBodySchema,
  scope: z.array(z.string().trim().min(1).max(32)).min(1).max(16).optional(),
  detail: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(600).optional(),
  category: z.string().trim().min(1).max(48).optional(),
  notes: z.array(z.string().trim().min(1).max(200)).max(MAX_SNIPPET_NOTES).optional(),
  docsUrl: safeDocsUrlSchema.optional(),
  previewLanguage: safePreviewLanguageSchema.optional(),
  example: snippetExampleSchema.optional(),
  whenToUse: z.string().trim().min(1).max(160).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
  isFileTemplate: z.boolean().optional(),
  supportsSurround: z.boolean().optional(),
  imports: z.array(snippetImportSpecSchema).max(MAX_SNIPPET_IMPORTS).optional(),
  variableDescriptions: z
    .record(z.string().regex(/^[1-9]\d?$/u), z.string().trim().min(1).max(160))
    .optional(),
  source: snippetSourceMetaSchema.optional(),
});

export type PluginSnippetItem = z.infer<typeof pluginSnippetItemSchema>;

export const snippetPackFileSchema = z.strictObject({
  schemaVersion: z.literal(2).default(2),
  id: z.string().regex(SAFE_PACK_ID_REGEX),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).optional(),
  languages: z.array(z.string().trim().min(1).max(32)).min(1).max(16),
  previewLanguage: safePreviewLanguageSchema.optional(),
  docsUrl: safeDocsUrlSchema.optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
  enabled: z.boolean().default(true),
  snippets: z.array(pluginSnippetItemSchema).max(MAX_SNIPPETS_PER_PACK),
});

export type SnippetPackFile = z.infer<typeof snippetPackFileSchema>;

export const pluginSnippetPackContributionSchema = z
  .strictObject({
    id: z.string().regex(SAFE_PACK_ID_REGEX),
    kind: z.literal('snippet-pack'),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(240).optional(),
    previewLanguage: safePreviewLanguageSchema.optional(),
    docsUrl: safeDocsUrlSchema.optional(),
    languages: z.array(z.string().trim().min(1).max(32)).min(1).max(16),
    path: z
      .string()
      .trim()
      .regex(SAFE_SNIPPET_PACK_PATH_REGEX, {
        message: 'path must match ./snippets/<slug>.json without traversal.',
      })
      .optional(),
    lazyLoad: z.boolean().optional(),
    snippets: z.array(pluginSnippetItemSchema).min(1).max(MAX_SNIPPETS_PER_PACK).optional(),
  })
  .superRefine((val, ctx) => {
    const hasPath = typeof val.path === 'string' && val.path.length > 0;
    const hasSnippets = Array.isArray(val.snippets) && val.snippets.length > 0;
    if (hasPath === hasSnippets) {
      ctx.addIssue({
        code: 'custom',
        message: 'snippet-pack must specify either inline snippets or external path (not both).',
      });
    }
  });

export type PluginSnippetPackContribution = z.infer<typeof pluginSnippetPackContributionSchema>;

/**
 * Resolved snippet item & pack schemas returned by GET /api/editor-extensions/snippets/resolved.
 * Qualified pack IDs (`builtin:react-snippets`, `plugin:foo:bar`) and derived canonical snippet
 * IDs (`user:my-pack:foo#0`) contain `:` / `#` and therefore validate against SAFE_CANONICAL_ID_REGEX.
 */
const resolvedSnippetItemSchema = pluginSnippetItemSchema.extend({
  id: z.string().regex(SAFE_CANONICAL_ID_REGEX).optional(),
});

const resolvedSnippetPackSchema = z.strictObject({
  id: z.string().regex(SAFE_CANONICAL_ID_REGEX),
  kind: z.literal('snippet-pack'),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).optional(),
  previewLanguage: safePreviewLanguageSchema.optional(),
  docsUrl: safeDocsUrlSchema.optional(),
  languages: z.array(z.string().trim().min(1).max(32)).min(1).max(16),
  snippets: z.array(resolvedSnippetItemSchema).min(1).max(MAX_SNIPPETS_PER_PACK),
});

export const resolvedLanguageSnippetsResponseSchema = z.strictObject({
  language: z.string().trim().min(1).max(32),
  revision: z.string(),
  packs: z.array(resolvedSnippetPackSchema),
  totalSnippets: z.number().int().min(0),
});

export function normalizeSnippetPrefixes(prefix: string | readonly string[]): readonly string[] {
  const rawList = Array.isArray(prefix) ? prefix : [prefix];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of rawList) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function normalizeSnippetBody(body: string | readonly string[]): string {
  return typeof body === 'string' ? body : body.join('\n');
}

export function deriveCanonicalSnippetId(
  qualifiedPackId: string,
  snippet: Pick<PluginSnippetItem, 'id' | 'prefix'>,
  index: number,
): string {
  if (snippet.id && SAFE_SNIPPET_ID_REGEX.test(snippet.id)) {
    return snippet.id;
  }
  const primary = normalizeSnippetPrefixes(snippet.prefix)[0] ?? 'snippet';
  const slug = primary
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 32);
  return `${qualifiedPackId}:${slug || 'item'}#${index}`;
}

export const snippetsUpdatedEventSchema = z.strictObject({
  projectId: z.string().min(1).nullable(),
  layer: writableSnippetLayerSchema,
  packId: z.string().regex(SAFE_PACK_ID_REGEX),
  languages: z.array(z.string().min(1).max(32)).max(16),
});

export type SnippetsUpdatedEvent = z.infer<typeof snippetsUpdatedEventSchema>;
