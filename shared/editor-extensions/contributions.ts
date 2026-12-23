/**
 * @file 定义外部插件 contributes.editorExtensions 的分级安全契约与 Zod 校验器。
 * @implementation 严格按 Tier 1 (sandboxed) 与 Tier 2 (trusted-host) 分级：sandboxed 仅允许静态 JSON 的 snippet-pack 与离线 schema-catalog（零脚本、零外网 $ref URL、大小封顶）；trusted-host 额外允许 monaco-feature；全量禁止外部插件声明 lsp-server 或 formatter 子进程。
 * @updated 2026-12-21T06:58:00-08:00
 */
import { z } from 'zod';

export type EditorExtensionTrustLevel = 'sandboxed' | 'trusted-host';

const MAX_CONTRIBUTIONS_PER_PLUGIN = 16;
const MAX_SNIPPETS_PER_PACK = 100;
const MAX_SNIPPET_BODY_CHARS = 4096;
const MAX_SCHEMA_JSON_BYTES = 64 * 1024;
const SAFE_ID_REGEX = /^[a-z0-9][a-z0-9._-]{0,63}$/u;
const FORBIDDEN_REF_SCHEME_REGEX = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\\\\)/iu;

export const pluginSnippetItemSchema = z.object({
  prefix: z.string().trim().min(1).max(64),
  body: z.union([
    z.string().min(1).max(MAX_SNIPPET_BODY_CHARS),
    z
      .array(z.string().max(1024))
      .min(1)
      .max(128)
      .refine((lines) => lines.join('\n').length <= MAX_SNIPPET_BODY_CHARS, {
        message: 'Snippet body exceeds maximum length.',
      }),
  ]),
  description: z.string().trim().max(256).optional(),
});

export type PluginSnippetItem = z.infer<typeof pluginSnippetItemSchema>;

export const pluginSnippetPackContributionSchema = z.object({
  id: z.string().regex(SAFE_ID_REGEX),
  kind: z.literal('snippet-pack'),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).optional(),
  languages: z.array(z.string().trim().min(1).max(32)).min(1).max(16),
  snippets: z.array(pluginSnippetItemSchema).min(1).max(MAX_SNIPPETS_PER_PACK),
});

export const pluginSchemaCatalogContributionSchema = z.object({
  id: z.string().regex(SAFE_ID_REGEX),
  kind: z.literal('schema-catalog'),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).optional(),
  fileMatch: z.array(z.string().trim().min(1).max(128)).min(1).max(16),
  schema: z.record(z.string(), z.unknown()),
});

export const pluginMonacoFeatureContributionSchema = z.object({
  id: z.string().regex(SAFE_ID_REGEX),
  kind: z.literal('monaco-feature'),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).optional(),
  languages: z.array(z.string().trim().min(1).max(32)).min(1).max(16),
});

export const pluginEditorExtensionContributionSchema = z.discriminatedUnion('kind', [
  pluginSnippetPackContributionSchema,
  pluginSchemaCatalogContributionSchema,
  pluginMonacoFeatureContributionSchema,
]);

export type PluginSnippetPackContribution = z.infer<typeof pluginSnippetPackContributionSchema>;
export type PluginSchemaCatalogContribution = z.infer<typeof pluginSchemaCatalogContributionSchema>;
export type PluginMonacoFeatureContribution = z.infer<typeof pluginMonacoFeatureContributionSchema>;
export type PluginEditorExtensionContribution = z.infer<
  typeof pluginEditorExtensionContributionSchema
>;

export interface ValidatedPluginEditorExtension {
  readonly qualifiedId: string;
  readonly pluginId: string;
  readonly contribution: PluginEditorExtensionContribution;
}

export interface RejectedPluginEditorExtension {
  readonly index: number;
  readonly rawId?: string;
  readonly reason: string;
}

export interface PluginEditorExtensionValidationResult {
  readonly accepted: readonly ValidatedPluginEditorExtension[];
  readonly rejected: readonly RejectedPluginEditorExtension[];
}

function containsExternalSchemaRef(value: unknown, depth = 0): boolean {
  // Fail-closed when nesting exceeds max depth so attackers cannot hide external refs deep.
  if (depth > 24) return true;
  if (value === null || value === undefined) return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsExternalSchemaRef(item, depth + 1));
  }
  if (typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if ((key === '$ref' || key === '$schema' || key === '$id') && typeof entry === 'string') {
        const sanitized = entry.replace(/[\u0000-\u001f\u007f]+/gu, '').trim();
        if (FORBIDDEN_REF_SCHEME_REGEX.test(sanitized)) {
          return true;
        }
      }
      if (containsExternalSchemaRef(entry, depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

export function validatePluginEditorExtensions(
  pluginId: string,
  trustLevel: EditorExtensionTrustLevel,
  rawEntries: unknown,
): PluginEditorExtensionValidationResult {
  if (!Array.isArray(rawEntries)) {
    return { accepted: [], rejected: [] };
  }
  if (!SAFE_ID_REGEX.test(pluginId)) {
    return {
      accepted: [],
      rejected: [
        {
          index: 0,
          reason: `Invalid pluginId '${pluginId}' for editor extension namespace.`,
        },
      ],
    };
  }

  const accepted: ValidatedPluginEditorExtension[] = [];
  const rejected: RejectedPluginEditorExtension[] = [];
  const seenIds = new Set<string>();

  const slice = rawEntries.slice(0, MAX_CONTRIBUTIONS_PER_PLUGIN);
  if (rawEntries.length > MAX_CONTRIBUTIONS_PER_PLUGIN) {
    rejected.push({
      index: MAX_CONTRIBUTIONS_PER_PLUGIN,
      reason: `Exceeded max ${MAX_CONTRIBUTIONS_PER_PLUGIN} editor extension contributions per plugin.`,
    });
  }

  for (let i = 0; i < slice.length; i++) {
    const raw = slice[i];
    const rawId =
      typeof raw === 'object' && raw !== null && 'id' in raw && typeof raw.id === 'string'
        ? raw.id
        : undefined;
    const rawKind =
      typeof raw === 'object' && raw !== null && 'kind' in raw && typeof raw.kind === 'string'
        ? raw.kind
        : undefined;

    if (rawKind === 'lsp-server' || rawKind === 'formatter') {
      rejected.push({
        index: i,
        ...(rawId ? { rawId } : {}),
        reason: `External plugins cannot contribute '${rawKind}' child-process extensions.`,
      });
      continue;
    }

    const parsed = pluginEditorExtensionContributionSchema.safeParse(raw);
    if (!parsed.success) {
      rejected.push({
        index: i,
        ...(rawId ? { rawId } : {}),
        reason: parsed.error.issues[0]?.message ?? 'Invalid editor extension contribution.',
      });
      continue;
    }

    const contribution = parsed.data;
    if (trustLevel === 'sandboxed' && contribution.kind === 'monaco-feature') {
      rejected.push({
        index: i,
        rawId: contribution.id,
        reason: `Sandboxed plugins may only contribute static 'snippet-pack' or offline 'schema-catalog'.`,
      });
      continue;
    }

    if (contribution.kind === 'schema-catalog') {
      let serialized = '';
      try {
        serialized = JSON.stringify(contribution.schema);
      } catch {
        rejected.push({
          index: i,
          rawId: contribution.id,
          reason: 'Schema payload is not JSON-serializable.',
        });
        continue;
      }
      if (new TextEncoder().encode(serialized).byteLength > MAX_SCHEMA_JSON_BYTES) {
        rejected.push({
          index: i,
          rawId: contribution.id,
          reason: `Schema payload exceeds ${MAX_SCHEMA_JSON_BYTES} bytes limit.`,
        });
        continue;
      }
      if (containsExternalSchemaRef(contribution.schema)) {
        rejected.push({
          index: i,
          rawId: contribution.id,
          reason: 'Offline schema-catalog cannot reference external URLs ($ref/$schema/$id).',
        });
        continue;
      }
    }

    const qualifiedId = `plugin:${pluginId}:${contribution.id}`;
    if (seenIds.has(qualifiedId)) {
      rejected.push({
        index: i,
        rawId: contribution.id,
        reason: `Duplicate editor extension id '${contribution.id}'.`,
      });
      continue;
    }
    seenIds.add(qualifiedId);
    accepted.push({ qualifiedId, pluginId, contribution });
  }

  return { accepted, rejected };
}
