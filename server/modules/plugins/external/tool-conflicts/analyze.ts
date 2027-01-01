/**
 * @file 只读分析外部插件 MCP 工具声明的来源和名称冲突。
 * @implementation 先按调用方授权过滤，再按裸名及来源稳定分组，区分同包重复、跨包歧义和宿主保留名，不选择执行者。
 * @updated 2027-01-01T01:54:00+08:00
 */
import { allWorkbenchActions } from '#shared/actions/index.js';
import type { ExternalPluginManifestFile } from '#shared/plugins/index.js';
import type { ExternalPluginMcpSource } from '../mcp-governance.js';

type Source = {
  readonly ownerId: string;
  readonly sourceKind: ExternalPluginMcpSource;
  readonly index: number;
};

type Conflict = {
  readonly kind: 'duplicate' | 'ambiguous' | 'reserved';
  readonly localName: string;
  readonly sources: readonly Source[];
};

// mcp_discover is registered after plugins. Other run-specific names come from the caller's catalog.
const hostNames = new Set([
  'mcp_discover',
  ...allWorkbenchActions.flatMap((action) => (action.llmToolName ? [action.llmToolName] : [])),
]);

function isReserved(name: string, reservedNames: ReadonlySet<string>) {
  return (
    hostNames.has(name) ||
    reservedNames.has(name) ||
    /^(?:mcp__|external_\d+_\d+(?:_|$)|skill_tool_\d+_)/u.test(name)
  );
}

/** Installation checks one full manifest. Runtime callers supply only authorized names and grants. */
export function analyzePluginToolConflicts(
  manifests: readonly ExternalPluginManifestFile[],
  options: {
    readonly reservedNames: ReadonlySet<string>;
    readonly isVisible: (
      ownerId: string,
      sourceKind: ExternalPluginMcpSource,
      localName: string,
      index: number,
    ) => boolean;
  },
): readonly Conflict[] {
  const groups = new Map<string, Source[]>();
  for (const { id, contributes } of manifests) {
    for (const [sourceKind, tools] of [
      ['plugin-storage', contributes.storageTools],
      ['plugin-worker', contributes.workerTools],
    ] as const) {
      tools?.forEach(({ name }, index) => {
        if (!options.isVisible(id, sourceKind, name, index)) return;
        const sources = groups.get(name) ?? [];
        sources.push({ ownerId: id, sourceKind, index });
        groups.set(name, sources);
      });
    }
  }
  const conflicts: Conflict[] = [];
  for (const localName of [...groups.keys()].sort()) {
    const sources = groups.get(localName);
    if (!sources) continue;
    const reserved = isReserved(localName, options.reservedNames);
    if (!reserved && sources.length === 1) continue;
    // Group by owner before cross-plugin resolution so a bad legacy package cannot hide a valid peer.
    const owners = new Map<string, Source[]>();
    for (const source of sources) {
      const entries = owners.get(source.ownerId) ?? [];
      entries.push(source);
      owners.set(source.ownerId, entries);
    }
    const ordered = [...owners.keys()].sort().map((id) => owners.get(id) ?? []);
    for (const entries of ordered) {
      if (entries.length > 1) conflicts.push({ kind: 'duplicate', localName, sources: entries });
    }
    if (reserved || owners.size > 1) {
      conflicts.push({
        kind: reserved ? 'reserved' : 'ambiguous',
        localName,
        sources: ordered.flat(),
      });
    }
  }
  return conflicts;
}
