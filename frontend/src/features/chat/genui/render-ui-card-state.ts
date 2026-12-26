/**
 * @file GenUI 卡片 Spec 与实时表单状态的有界 LRU 缓存与补丁状态合并逻辑。
 * @implementation 供 RenderUiCard 控制器维护增量更新卡片的基底 Spec 与用户表单输入继承。
 * @updated 2026-12-26T06:25:00-08:00
 */
import type { StateModel } from '@json-render/react';
import type { AtelierUiSpec } from '@shared/ui-catalog';

const MAX_CACHED_UI_CARDS = 200;
const genUiSpecCache = new Map<string, { sessionId: string; spec: AtelierUiSpec }>();
const genUiStateCache = new Map<string, StateModel>();

export function setBoundedGenUiCache<K, V>(map: Map<K, V>, key: K, value: V) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > MAX_CACHED_UI_CARDS) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export function cacheGenUiSpec(toolId: string, sessionId: string, spec: AtelierUiSpec) {
  setBoundedGenUiCache(genUiSpecCache, toolId, { sessionId, spec });
}

export function cacheGenUiLiveState(toolId: string, snapshot: StateModel) {
  setBoundedGenUiCache(genUiStateCache, toolId, snapshot);
}

export function getCachedGenUiSpec(
  sessionId: string,
  targetToolId?: string,
): AtelierUiSpec | undefined {
  if (targetToolId) {
    const hit = genUiSpecCache.get(targetToolId);
    if (hit && hit.sessionId === sessionId) return hit.spec;
    return undefined;
  }
  const entries = [...genUiSpecCache.values()];
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i]?.sessionId === sessionId) return entries[i]?.spec;
  }
  return undefined;
}

export function getCachedGenUiState(targetToolId?: string): StateModel | undefined {
  return targetToolId ? genUiStateCache.get(targetToolId) : undefined;
}

export function mergePatchedInitialState(
  nextSpecState: Record<string, unknown> | undefined,
  inheritedLiveState: StateModel | undefined,
  baseSpecState: Record<string, unknown> | undefined,
): StateModel {
  const next = nextSpecState ? { ...nextSpecState } : {};
  if (!inheritedLiveState) return next;
  const merged: StateModel = { ...next };
  for (const [key, liveVal] of Object.entries(inheritedLiveState)) {
    const inNext = Object.hasOwn(next, key);
    const inBase = baseSpecState ? Object.hasOwn(baseSpecState, key) : false;
    const patchedChanged =
      inNext && (!inBase || JSON.stringify(next[key]) !== JSON.stringify(baseSpecState?.[key]));
    if (!patchedChanged) {
      merged[key] = liveVal;
    }
  }
  return merged;
}

export function resolveMergedCardState(
  sessionId: string,
  targetToolId: string | undefined,
  nextSpecState: Record<string, unknown> | undefined,
  getLiveCardState?: (targetToolId?: string) => StateModel | undefined,
  resolveBaseSpec?: (targetToolId?: string) => AtelierUiSpec | undefined,
): StateModel {
  const inherited = targetToolId
    ? (getLiveCardState?.(targetToolId) ?? getCachedGenUiState(targetToolId))
    : undefined;
  const baseSpec = targetToolId
    ? (resolveBaseSpec?.(targetToolId) ?? getCachedGenUiSpec(sessionId, targetToolId))
    : undefined;
  return mergePatchedInitialState(nextSpecState, inherited, baseSpec?.state);
}
