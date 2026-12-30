/**
 * @file 定义外部插件 contributes.editorExtensions 的分级安全契约与 Zod 校验器。
 * @implementation 严格按 Tier 1 (sandboxed) 与 Tier 2 (trusted-host) 分级：复用 snippet-schema.ts 的 v2 片段包契约（支持内联与 ./snippets/*.json 外部路径引用）与离线 schema-catalog；trusted-host 额外允许 monaco-feature；全量禁止 lsp-server 或 formatter 子进程。
 * @updated 2026-12-30T14:25:00+08:00
 */
import { z } from 'zod';
import {
  pluginSnippetItemSchema,
  pluginSnippetPackContributionSchema,
  SAFE_PACK_ID_REGEX,
  type PluginSnippetItem,
  type PluginSnippetPackContribution,
} from './snippet-schema.js';

export type EditorExtensionTrustLevel = 'sandboxed' | 'trusted-host';

export { pluginSnippetItemSchema, pluginSnippetPackContributionSchema };
export type { PluginSnippetItem, PluginSnippetPackContribution };

const MAX_CONTRIBUTIONS_PER_PLUGIN = 16;
const MAX_SCHEMA_JSON_BYTES = 64 * 1024;
const FORBIDDEN_REF_SCHEME_REGEX = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\\\\)/iu;

export const pluginSchemaCatalogContributionSchema = z.object({
  id: z.string().regex(SAFE_PACK_ID_REGEX),
  kind: z.literal('schema-catalog'),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).optional(),
  fileMatch: z.array(z.string().trim().min(1).max(128)).min(1).max(16),
  schema: z.record(z.string(), z.unknown()),
});

export const pluginMonacoFeatureContributionSchema = z.object({
  id: z.string().regex(SAFE_PACK_ID_REGEX),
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
  if (!SAFE_PACK_ID_REGEX.test(pluginId)) {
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
