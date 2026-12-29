/**
 * @file Activity Rail KeyTips 纯分配器。
 * @implementation 采用双趟零冲突确定性算法：先锁定启用内置项与固定底栏项（/、,），再为外部插件采纳偏好键或从兜底池分配。
 * @updated 2026-12-29T05:56:00-08:00
 */

export const RAIL_KEYTIP_FALLBACK_POOL = [
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'u',
  'p',
  'o',
  'r',
  'd',
  'v',
  'y',
  'm',
  'c',
  'f',
  'h',
  'i',
  'j',
  'k',
  'l',
  'n',
  'q',
  'w',
  'x',
  'z',
  '0',
  '1',
  '2',
  'a',
  'b',
  'e',
  'g',
  's',
  't',
] as const;

export const RAIL_KEYTIP_FOOTER_KEYS = {
  search: '/',
  settings: ',',
} as const;

const SINGLE_ALNUM_PATTERN = /^[a-z0-9]$/;

export interface RailKeyTipEntry {
  readonly id: string;
  readonly label: string;
  readonly source: 'builtin' | 'external' | 'footer';
  readonly quickKey?: string;
  readonly disabled?: boolean;
  readonly run?: () => void;
}

export interface ResolvedRailKeyTip {
  readonly id: string;
  readonly label: string;
  readonly key: string | null;
  readonly source: 'builtin' | 'external' | 'footer';
  readonly run?: () => void;
}

export interface RailKeyTipMap {
  readonly byId: ReadonlyMap<string, ResolvedRailKeyTip>;
  readonly byKey: ReadonlyMap<string, ResolvedRailKeyTip>;
  readonly ordered: readonly ResolvedRailKeyTip[];
}

export function normalizeRailQuickKey(
  value: string | undefined,
  allowFooterKeys = false,
): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim().toLowerCase();
  if (SINGLE_ALNUM_PATTERN.test(trimmed)) return trimmed;
  if (
    allowFooterKeys &&
    (trimmed === RAIL_KEYTIP_FOOTER_KEYS.search || trimmed === RAIL_KEYTIP_FOOTER_KEYS.settings)
  ) {
    return trimmed;
  }
  return undefined;
}

function allocateFallbackKey(usedKeys: Set<string>): string | null {
  for (const candidate of RAIL_KEYTIP_FALLBACK_POOL) {
    if (!usedKeys.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolveRailKeyTips(entries: readonly RailKeyTipEntry[]): RailKeyTipMap {
  const usedKeys = new Set<string>();
  const seenIds = new Set<string>();
  const resolvedById = new Map<string, ResolvedRailKeyTip>();
  const resolvedByKey = new Map<string, ResolvedRailKeyTip>();
  const ordered: ResolvedRailKeyTip[] = [];

  const uniqueEnabledEntries: RailKeyTipEntry[] = [];
  for (const entry of entries) {
    if (seenIds.has(entry.id)) continue;
    seenIds.add(entry.id);
    if (!entry.disabled) uniqueEnabledEntries.push(entry);
  }

  const register = (entry: RailKeyTipEntry, key: string | null) => {
    const resolved: ResolvedRailKeyTip = {
      id: entry.id,
      label: entry.label,
      key,
      source: entry.source,
      run: entry.run,
    };
    resolvedById.set(entry.id, resolved);
    if (key !== null) {
      usedKeys.add(key);
      resolvedByKey.set(key, resolved);
    }
    ordered.push(resolved);
  };

  // Pass 1: Builtin entries and fixed footer entries lock their valid quickKey first.
  const passOneEntries = uniqueEnabledEntries.filter(
    (entry) => entry.source === 'builtin' || entry.source === 'footer',
  );
  const deferredPassOne: RailKeyTipEntry[] = [];

  for (const entry of passOneEntries) {
    const normalized = normalizeRailQuickKey(entry.quickKey, entry.source === 'footer');
    if (normalized && !usedKeys.has(normalized)) {
      register(entry, normalized);
    } else {
      deferredPassOne.push(entry);
    }
  }

  for (const entry of deferredPassOne) {
    register(entry, allocateFallbackKey(usedKeys));
  }

  // Pass 2: External plugins adopt valid non-conflicting quickKey or fall back to pool.
  const externalEntries = uniqueEnabledEntries.filter((entry) => entry.source === 'external');
  for (const entry of externalEntries) {
    const normalized = normalizeRailQuickKey(entry.quickKey, false);
    if (normalized && !usedKeys.has(normalized)) {
      register(entry, normalized);
      continue;
    }
    register(entry, allocateFallbackKey(usedKeys));
  }

  return {
    byId: resolvedById,
    byKey: resolvedByKey,
    ordered,
  };
}

export function getRailKeyTipById(map: RailKeyTipMap, id: string): ResolvedRailKeyTip | undefined {
  return map.byId.get(id);
}

export function getRailKeyTipByKey(
  map: RailKeyTipMap,
  key: string,
): ResolvedRailKeyTip | undefined {
  return map.byKey.get(key.toLowerCase());
}
