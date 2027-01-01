/**
 * @file 为一组已授权工具计算不依赖安装顺序的公开名。
 * @implementation 保留合法无歧义旧名和内置名，按稳定来源摘要限定其他名称，拒绝未隔离的包内冲突与二次碰撞。
 * @updated 2027-01-01T01:52:00+08:00
 */
import { fingerprint } from '#server/infra/attachments/path-policy.js';
import {
  maxPublicToolNameLength,
  publicToolNameSchema,
  toolIdentity,
  type ToolSource,
} from '#shared/tools/interop/types.js';

function qualifiedName(source: ToolSource, identity: string): string {
  const suffix = '_' + fingerprint(identity).slice(0, 16);
  const prefix = source.localName.replace(/[^A-Za-z0-9_-]/gu, '_');
  return prefix.slice(0, maxPublicToolNameLength - suffix.length) + suffix;
}

/** 调用方应先隔离同包重复声明；返回表按来源身份排序，不为歧义裸名指定胜者。 */
export function resolveToolNames(sources: readonly ToolSource[]): ReadonlyMap<string, string> {
  const byId = new Map<string, ToolSource>();
  const owners = new Set<string>();
  const names = new Set<string>();
  const ambiguous = new Set<string>();
  for (const source of sources) {
    const identity = toolIdentity(source);
    if (byId.has(identity)) throw new Error('Duplicate tool declaration');
    if (source.sourceKind === 'plugin-storage' || source.sourceKind === 'plugin-worker') {
      const owner = JSON.stringify([source.ownerId, source.localName]);
      if (owners.has(owner)) throw new Error('Conflicting plugin tool declaration');
      owners.add(owner);
    }
    byId.set(identity, source);
    if (names.has(source.localName)) ambiguous.add(source.localName);
    names.add(source.localName);
  }
  const mapped = new Map<string, string>();
  const used = new Set<string>();
  for (const [identity, source] of [...byId].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const reserved = source.sourceKind === 'builtin' || source.sourceKind === 'workbench';
    const keep =
      publicToolNameSchema.safeParse(source.localName).success &&
      (reserved || !ambiguous.has(source.localName));
    const name = keep ? source.localName : qualifiedName(source, identity);
    if (used.has(name) || (!keep && names.has(name)))
      throw new Error('Conflicting public tool name');
    mapped.set(identity, name);
    used.add(name);
  }
  return mapped;
}
