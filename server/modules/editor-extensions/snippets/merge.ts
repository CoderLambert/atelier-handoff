/**
 * @file 实现四源（Project > User > Plugin > Builtin）代码片段合并与覆盖解析。
 * @implementation 支持同 ID 覆盖、跨包 overridesId 精准覆写与 disabled 禁用屏蔽，输出按语言过滤后的 Monaco 片段包列表。
 * @updated 2026-12-30T15:08:00+08:00
 */
import type {
  PluginSnippetItem,
  PluginSnippetPackContribution,
  SnippetPackFile,
  SnippetPackSourceLayer,
} from '#shared/editor-extensions/index.js';
import { deriveCanonicalSnippetId } from '#shared/editor-extensions/index.js';

export interface LoadedSnippetPackRecord {
  readonly layer: SnippetPackSourceLayer;
  readonly pack: SnippetPackFile;
  readonly sha256: string;
  readonly readonly: boolean;
  readonly pluginId?: string;
}

const LAYER_PRIORITY: Readonly<Record<SnippetPackSourceLayer, number>> = {
  project: 4,
  user: 3,
  plugin: 2,
  builtin: 1,
};

function matchesLanguage(
  pack: SnippetPackFile,
  snippet: PluginSnippetItem,
  language: string,
): boolean {
  if (!pack.languages.includes(language)) return false;
  if (snippet.scope && snippet.scope.length > 0) {
    return snippet.scope.includes(language);
  }
  return true;
}

/**
 * Merges snippet packs across Project > User > Plugin > Builtin layers for a single target language.
 * Higher-priority snippets with the same canonical ID or matching `overridesId` replace or disable
 * lower-priority entries cleanly without mutating builtin/plugin source files.
 */
export function mergeSnippetPacksForLanguage(
  language: string,
  records: readonly LoadedSnippetPackRecord[],
): {
  readonly packs: readonly PluginSnippetPackContribution[];
  readonly totalSnippets: number;
} {
  // Sort highest priority first: project > user > plugin > builtin, then stable pack id
  const ordered = [...records]
    .filter((r) => r.pack.enabled && r.pack.languages.includes(language))
    .sort((a, b) => {
      const diff = LAYER_PRIORITY[b.layer] - LAYER_PRIORITY[a.layer];
      if (diff !== 0) return diff;
      return a.pack.id.localeCompare(b.pack.id);
    });

  // Track overridden/claimed canonical IDs from higher-priority layers
  const claimedIds = new Set<string>();
  const resolvedPacks: PluginSnippetPackContribution[] = [];
  let totalSnippets = 0;

  for (const record of ordered) {
    const qualifiedPackId = record.pluginId
      ? `plugin:${record.pluginId}:${record.pack.id}`
      : `${record.layer}:${record.pack.id}`;
    const effectiveSnippets: PluginSnippetItem[] = [];

    for (let i = 0; i < record.pack.snippets.length; i++) {
      const snippet = record.pack.snippets[i];
      if (!snippet) continue;
      if (!matchesLanguage(record.pack, snippet, language)) continue;

      const canonicalId = deriveCanonicalSnippetId(qualifiedPackId, snippet, i);
      const overrideTarget = snippet.overridesId?.trim();

      // If a higher-priority layer already claimed this snippet ID, propagate transitive overrides and skip
      if (claimedIds.has(canonicalId)) {
        if (overrideTarget) {
          claimedIds.add(overrideTarget);
        }
        continue;
      }

      // Claim both its own ID and any lower-priority ID it explicitly overrides
      claimedIds.add(canonicalId);
      if (overrideTarget) {
        claimedIds.add(overrideTarget);
      }

      if (snippet.disabled) {
        continue;
      }

      effectiveSnippets.push({
        ...snippet,
        id: canonicalId,
      });
    }

    if (effectiveSnippets.length > 0) {
      resolvedPacks.push({
        id: qualifiedPackId,
        kind: 'snippet-pack',
        name: record.pack.name,
        description: record.pack.description,
        languages: [language],
        previewLanguage: record.pack.previewLanguage,
        docsUrl: record.pack.docsUrl,
        snippets: effectiveSnippets,
      });
      totalSnippets += effectiveSnippets.length;
    }
  }

  return { packs: resolvedPacks, totalSnippets };
}
