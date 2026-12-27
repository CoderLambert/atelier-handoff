/**
 * @file 管理 AI 最近修改文件列表（AI Touched Files）的项目级实时通道与同步触发。
 * @implementation 订阅 worker 的 file.changed / activity.aiTouched 事件并按 revision 防乱序更新，同时触发已打开标签页磁盘同步。
 * @updated 2026-12-26T19:15:00-08:00
 */
import { useEffect, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { ProjectScopedStore } from '../project-scoped-store';
import { scopeKey, type AiTouchedFileEntry, type AiTouchedFilesResponse } from '../types';

export interface AiTouchedRuntime {
  readonly ensureAiTouchedChannel: (projectId: string | null) => void;
  readonly useAiTouchedFiles: (projectId: string | null) => readonly AiTouchedFileEntry[];
  readonly clearAiTouchedFiles: (projectId: string | null) => Promise<void>;
  readonly dispose: () => void;
}

export function createAiTouchedRuntime(
  sdk: AtelierHostSDK,
  syncOpenTabsFromDisk: (projectId: string | null, rawPaths: readonly string[]) => void,
): AiTouchedRuntime {
  const aiTouchedStore = new ProjectScopedStore<readonly AiTouchedFileEntry[]>([]);
  const aiTouchedFetchedScopes = new Set<string>();
  const aiTouchedSubscribedScopes = new Set<string>();
  const aiTouchedRevisions = new Map<string, number>();
  const aiTouchedUnsubscribers = new Map<string, () => void>();
  const cleanupDisposables: Array<() => void> = [];

  const bumpAiTouchedRev = (key: string): number => {
    const next = (aiTouchedRevisions.get(key) ?? 0) + 1;
    aiTouchedRevisions.set(key, next);
    return next;
  };

  const ensureAiTouchedChannel = (projectId: string | null): void => {
    const key = scopeKey(projectId);

    if (!aiTouchedFetchedScopes.has(key)) {
      aiTouchedFetchedScopes.add(key);
      const fetchRev = aiTouchedRevisions.get(key) ?? 0;

      void sdk.worker
        .call<AiTouchedFilesResponse>('activity.getAiTouchedFiles', {}, { projectId })
        .then((res) => {
          if (!aiTouchedFetchedScopes.has(key)) return;
          if ((aiTouchedRevisions.get(key) ?? 0) !== fetchRev) return;
          const files = res?.files;
          if (Array.isArray(files)) {
            aiTouchedStore.update(projectId, () => files);
          }
        })
        .catch(() => {
          // Allow future mounts to retry after transient worker startup errors.
          aiTouchedFetchedScopes.delete(key);
        });
    }

    if (!aiTouchedSubscribedScopes.has(key)) {
      aiTouchedSubscribedScopes.add(key);
      void sdk.worker
        .onEvent(
          (evt) => {
            if (evt.event === 'workspace.aiTouched') {
              const payload = evt.payload as {
                readonly files?: readonly AiTouchedFileEntry[];
                readonly latestPaths?: readonly string[];
              } | null;
              const files = payload?.files;
              if (Array.isArray(files)) {
                bumpAiTouchedRev(key);
                aiTouchedStore.update(projectId, () => files);
              }
              const latestPaths = payload?.latestPaths;
              if (Array.isArray(latestPaths) && latestPaths.length > 0) {
                syncOpenTabsFromDisk(projectId, latestPaths);
              }
              return;
            }
            if (evt.event === 'workspace.filesChanged') {
              const payload = evt.payload as {
                readonly changes?: readonly { readonly path?: string }[];
              } | null;
              const changedPaths = (payload?.changes ?? [])
                .map((item) => item?.path)
                .filter((p): p is string => typeof p === 'string' && p.length > 0);
              if (changedPaths.length > 0) {
                syncOpenTabsFromDisk(projectId, changedPaths);
              }
            }
          },
          { projectId },
        )
        .then((unsub) => {
          if (!aiTouchedSubscribedScopes.has(key)) {
            unsub();
            return;
          }
          const prev = aiTouchedUnsubscribers.get(key);
          prev?.();
          aiTouchedUnsubscribers.set(key, unsub);
        })
        .catch(() => {
          aiTouchedSubscribedScopes.delete(key);
        });
    }
  };

  const useAiTouchedFiles = (projectId: string | null): readonly AiTouchedFileEntry[] => {
    const key = scopeKey(projectId);
    const [entry, setEntry] = useState(() => ({
      scope: key,
      value: aiTouchedStore.get(projectId),
    }));
    const files = entry.scope === key ? entry.value : aiTouchedStore.get(projectId);

    useEffect(() => {
      ensureAiTouchedChannel(projectId);
      setEntry({ scope: key, value: aiTouchedStore.get(projectId) });
      return aiTouchedStore.subscribe((changedScope, next) => {
        if (changedScope === key) setEntry({ scope: key, value: next });
      });
    }, [key, projectId]);

    return files;
  };

  const clearAiTouchedFiles = async (projectId: string | null): Promise<void> => {
    const key = scopeKey(projectId);
    bumpAiTouchedRev(key);
    aiTouchedStore.update(projectId, () => []);
    try {
      await sdk.worker.call('activity.clearAiTouchedFiles', {}, { projectId });
    } catch {
      // Force re-fetch on next mount/refresh so UI reconciles with worker state.
      aiTouchedFetchedScopes.delete(key);
    }
  };

  return {
    ensureAiTouchedChannel,
    useAiTouchedFiles,
    clearAiTouchedFiles,
    dispose() {
      for (const fn of cleanupDisposables) {
        try {
          fn();
        } catch {
          /* ignore */
        }
      }
      cleanupDisposables.length = 0;
      for (const unsub of aiTouchedUnsubscribers.values()) {
        try {
          unsub();
        } catch {
          /* ignore */
        }
      }
      aiTouchedUnsubscribers.clear();
      aiTouchedFetchedScopes.clear();
      aiTouchedSubscribedScopes.clear();
      aiTouchedRevisions.clear();
      aiTouchedStore.clear();
    },
  };
}
