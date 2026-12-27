/**
 * @file 维护前端单一响应式编辑器扩展状态缓存（EditorExtensionsClientStore）。
 * @implementation 按 projectId 缓存扩展快照、维护单调递增 generation 防止乱序请求覆盖新快照、订阅 editor-extensions.updated SSE 自动刷新并向已挂载的 MonacoExtensionHost 推送变更，零 React 依赖。
 * @updated 2026-12-27T04:26:00-06:00
 */
import type { EditorExtensionsSnapshot } from '@shared/editor-extensions';
import { listEditorExtensions } from '@/api/editor-extensions';
import { subscribeEditorExtensionsUpdated } from './events-bus';

type SnapshotListener = (snapshot: EditorExtensionsSnapshot) => void;

const GLOBAL_KEY = '__global__';

const snapshots = new Map<string, EditorExtensionsSnapshot>();
const inflight = new Map<string, Promise<EditorExtensionsSnapshot | null>>();
const generations = new Map<string, number>();
const subscribers = new Map<string, Set<SnapshotListener>>();
let sseBound = false;

function keyForProject(projectId?: string | null): string {
  const trimmed = projectId?.trim();
  return trimmed ? trimmed : GLOBAL_KEY;
}

function nextGeneration(key: string): number {
  const next = (generations.get(key) ?? 0) + 1;
  generations.set(key, next);
  return next;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

function notifySubscribers(key: string, snapshot: EditorExtensionsSnapshot): void {
  const set = subscribers.get(key);
  if (!set) return;
  for (const listener of [...set]) {
    try {
      listener(snapshot);
    } catch {
      // Isolate listener errors.
    }
  }
}

export function refreshEditorExtensionsSnapshot(
  projectId?: string | null,
): Promise<EditorExtensionsSnapshot | null> {
  const key = keyForProject(projectId);
  const existingInflight = inflight.get(key);
  if (existingInflight) return existingInflight;

  const gen = nextGeneration(key);
  const task = listEditorExtensions(key === GLOBAL_KEY ? null : key)
    .then((snapshot) => {
      if (generations.get(key) !== gen) {
        return snapshots.get(key) ?? null;
      }
      snapshots.set(key, snapshot);
      notifySubscribers(key, snapshot);
      return snapshot;
    })
    .catch((error: unknown) => {
      if (!isAbortError(error)) {
        console.warn('[editor-extensions] Failed to refresh snapshot:', error);
      }
      return null;
    })
    .finally(() => {
      if (inflight.get(key) === task) {
        inflight.delete(key);
      }
    });

  inflight.set(key, task);
  return task;
}

export function refreshAllSubscribedEditorExtensions(): void {
  const keysToRefresh = new Set<string>([...snapshots.keys(), ...subscribers.keys()]);
  for (const key of keysToRefresh) {
    if (!subscribers.has(key)) {
      snapshots.delete(key);
      continue;
    }
    void refreshEditorExtensionsSnapshot(key === GLOBAL_KEY ? null : key);
  }
}

function ensureSseSubscription(): void {
  if (sseBound) return;
  sseBound = true;
  subscribeEditorExtensionsUpdated((event) => {
    if (event.projectId === null) {
      for (const cachedKey of [...snapshots.keys()]) {
        if (!subscribers.has(cachedKey)) {
          snapshots.delete(cachedKey);
        }
      }
      for (const key of [...subscribers.keys()]) {
        void refreshEditorExtensionsSnapshot(key === GLOBAL_KEY ? null : key);
      }
      return;
    }
    const targetKey = keyForProject(event.projectId);
    if (subscribers.has(targetKey)) {
      void refreshEditorExtensionsSnapshot(event.projectId);
    } else {
      snapshots.delete(targetKey);
    }
  });
}

export function publishEditorExtensionsSnapshot(
  projectId: string | null | undefined,
  snapshot: EditorExtensionsSnapshot,
): void {
  const key = keyForProject(projectId);
  nextGeneration(key);
  inflight.delete(key);
  snapshots.set(key, snapshot);
  notifySubscribers(key, snapshot);
}

export function getCachedEditorExtensionsSnapshot(
  projectId?: string | null,
): EditorExtensionsSnapshot | undefined {
  return snapshots.get(keyForProject(projectId));
}

export function subscribeEditorExtensionsSnapshot(
  projectId: string | null | undefined,
  listener: SnapshotListener,
): () => void {
  ensureSseSubscription();
  const key = keyForProject(projectId);
  let set = subscribers.get(key);
  if (!set) {
    set = new Set();
    subscribers.set(key, set);
  }
  set.add(listener);

  const cached = snapshots.get(key);
  if (cached) {
    listener(cached);
  } else {
    void refreshEditorExtensionsSnapshot(projectId);
  }

  return () => {
    const current = subscribers.get(key);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      subscribers.delete(key);
    }
  };
}
