/**
 * @file 在项目记忆工具栏、侧栏和工作台之间共享项目快照。
 * @implementation 每个项目独立订阅 Worker；写入使旧读取失效，期间收到的刷新信号在写完后合并重读。
 * @updated 2026-12-31T22:20:00+08:00
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  suggestionSchema,
  type MemoryListResponse,
  type MemoryState,
  type SuggestionAction,
} from './types';

const initial: MemoryState = {
  autoInject: true,
  items: [],
  pinnedCount: 0,
  storageMode: 'fs',
  loading: true,
  error: '',
};

function snapshot(projectId: string | null, res: MemoryListResponse): MemoryState {
  if (!Array.isArray(res?.items)) throw new Error('Invalid project memory list');
  const suggestion =
    projectId?.trim() && res.suggestion !== undefined
      ? suggestionSchema.safeParse(res.suggestion).data
      : undefined;
  return {
    ...initial,
    autoInject: res.autoInject ?? true,
    items: res.items,
    pinnedCount: res.pinnedCount ?? res.items.filter((item) => item.pinned).length,
    storageMode: res.storageMode === 'memory' ? 'memory' : 'fs',
    loading: false,
    suggestion,
  };
}

type WriteMethod = 'memory.upsert' | 'memory.delete' | 'memory.setAutoInject' | SuggestionAction;

function projectStore(worker: AtelierHostSDK['worker'], projectId: string | null) {
  const listeners = new Set<() => void>();
  let state = initial;
  let revision = 0;
  let writing = 0;
  let refreshQueued = false;
  let disconnect: (() => void) | undefined;

  function publish(next: MemoryState) {
    state = next;
    for (const notify of listeners) notify();
  }

  async function refresh() {
    if (writing) {
      refreshQueued = true;
      return;
    }
    const request = ++revision;
    try {
      const res = await worker.call<MemoryListResponse>('memory.list', {}, { projectId });
      if (request === revision) publish(snapshot(projectId, res));
    } catch (err) {
      if (request === revision)
        publish({
          ...state,
          loading: false,
          error: err instanceof Error ? err.message : String(err),
        });
    }
  }

  async function write(method: WriteMethod, payload: unknown) {
    const request = ++revision;
    if (writing) refreshQueued = true;
    writing++;
    try {
      const res = await worker.call<MemoryListResponse>(method, payload, { projectId });
      if (request === revision) publish(snapshot(projectId, res));
      return res;
    } finally {
      writing--;
      if (!writing && refreshQueued) {
        refreshQueued = false;
        void refresh();
      }
    }
  }

  function subscribe(notify: () => void) {
    listeners.add(notify);
    if (listeners.size === 1) {
      let active = true;
      let unsubscribe: (() => void) | undefined;
      disconnect = () => {
        active = false;
        unsubscribe?.();
      };
      void worker
        .onEvent(
          (evt) => {
            if (active && evt.event === 'memory.updated') void refresh();
          },
          { projectId },
        )
        .then((stop) => {
          if (active) unsubscribe = stop;
          else stop();
        })
        .catch(() => undefined);
      void refresh();
    }
    return () => {
      listeners.delete(notify);
      if (!listeners.size) disconnect?.();
    };
  }

  return { subscribe, getSnapshot: () => state, refresh, write, dispose: () => disconnect?.() };
}

export function createMemoryStore(worker: AtelierHostSDK['worker']) {
  const stores = new Map<string | null, ReturnType<typeof projectStore>>();
  function project(id: string | null) {
    let store = stores.get(id);
    if (!store) {
      store = projectStore(worker, id);
      stores.set(id, store);
    }
    return store;
  }

  function useProjectMemory(id: string | null) {
    const subscribe = useCallback(
      (notify: () => void) => (id?.trim() ? project(id).subscribe(notify) : () => {}),
      [id],
    );
    const getSnapshot = () => stores.get(id)?.getSnapshot() ?? initial;
    return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  }

  return {
    project,
    useProjectMemory,
    dispose() {
      for (const store of stores.values()) store.dispose();
      stores.clear();
    },
  };
}
