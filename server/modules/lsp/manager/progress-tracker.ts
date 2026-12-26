/**
 * @file LSP 管理器进程状态与索引/慢查询进度追踪器。
 * @implementation 维护按 (projectId, serverId, token) 键控的活跃进度快照、慢查询延迟进度包装器（withSlowQueryProgress）与启动态生命周期进度联动。
 * @updated 2026-12-26T02:35:00-06:00
 */
import type { LspProgressEvent, LspProgressItem, LspServerStatus } from '#shared/lsp/index.js';

const DEFAULT_SLOW_QUERY_PROGRESS_DELAY_MS = 300;
const LIFECYCLE_STARTING_TOKEN = '__lifecycle_starting__';

export interface LspProgressTracker {
  publishProgress(event: LspProgressEvent): void;
  clearServerProgress(projectId: string, serverId: string): void;
  clearProjectProgress(projectId: string): void;
  withSlowQueryProgress<T>(
    projectId: string,
    serverId: string,
    title: string,
    run: () => Promise<T>,
  ): Promise<T>;
  notifyServerStateChange(
    projectId: string,
    serverId: string,
    state: LspServerStatus['state'],
  ): void;
  getProjectProgress(projectId: string): LspProgressItem[];
  clearAll(): void;
}

export function createLspProgressTracker(options: {
  readonly emitProgress?: (event: LspProgressEvent) => void;
  readonly onServerStateChange?: (event: {
    projectId: string;
    serverId: string;
    state: LspServerStatus['state'];
  }) => void;
  readonly slowQueryProgressDelayMs?: number;
}): LspProgressTracker {
  const emitProgress = options.emitProgress ?? (() => undefined);
  const onServerStateChange = options.onServerStateChange ?? (() => undefined);
  const slowQueryProgressDelayMs =
    options.slowQueryProgressDelayMs ?? DEFAULT_SLOW_QUERY_PROGRESS_DELAY_MS;

  const activeProgress = new Map<string, { projectId: string; item: LspProgressItem }>();
  let slowQuerySeq = 0;

  const progressKey = (projectId: string, serverId: string, token: string): string =>
    `${projectId}\0${serverId}\0${token}`;

  const publishProgress = (event: LspProgressEvent): void => {
    const key = progressKey(event.projectId, event.serverId, event.token);
    if (event.phase === 'begin') {
      activeProgress.set(key, {
        projectId: event.projectId,
        item: {
          serverId: event.serverId,
          token: event.token,
          kind: event.kind,
          title: event.title,
          ...(event.message !== undefined ? { message: event.message } : {}),
          ...(event.percentage !== undefined ? { percentage: event.percentage } : {}),
          startedAt: Date.now(),
        },
      });
    } else if (event.phase === 'report') {
      const existing = activeProgress.get(key);
      const mergedItem: LspProgressItem = {
        serverId: event.serverId,
        token: event.token,
        kind: existing?.item.kind ?? event.kind,
        title: event.title || existing?.item.title || 'Indexing',
        ...(event.message !== undefined
          ? { message: event.message }
          : existing?.item.message !== undefined
            ? { message: existing.item.message }
            : {}),
        ...(event.percentage !== undefined
          ? { percentage: event.percentage }
          : existing?.item.percentage !== undefined
            ? { percentage: existing.item.percentage }
            : {}),
        startedAt: existing?.item.startedAt ?? Date.now(),
      };
      activeProgress.set(key, { projectId: event.projectId, item: mergedItem });
    } else {
      activeProgress.delete(key);
    }
    try {
      emitProgress(event);
    } catch {
      // Ignore progress listener errors.
    }
  };

  const clearServerProgress = (projectId: string, serverId: string): void => {
    for (const [key, entry] of [...activeProgress.entries()]) {
      if (entry.projectId !== projectId || entry.item.serverId !== serverId) continue;
      activeProgress.delete(key);
      try {
        emitProgress({
          projectId,
          serverId,
          token: entry.item.token,
          phase: 'end',
          kind: entry.item.kind,
          title: entry.item.title,
        });
      } catch {
        // Ignore progress listener errors.
      }
    }
  };

  const clearProjectProgress = (projectId: string): void => {
    for (const [key, entry] of [...activeProgress.entries()]) {
      if (entry.projectId !== projectId) continue;
      activeProgress.delete(key);
      try {
        emitProgress({
          projectId,
          serverId: entry.item.serverId,
          token: entry.item.token,
          phase: 'end',
          kind: entry.item.kind,
          title: entry.item.title,
        });
      } catch {
        // Ignore progress listener errors.
      }
    }
  };

  const withSlowQueryProgress = async <T>(
    projectId: string,
    serverId: string,
    title: string,
    run: () => Promise<T>,
  ): Promise<T> => {
    const token = `__slow_query_${++slowQuerySeq}__`;
    let emitted = false;
    const timer = setTimeout(() => {
      emitted = true;
      publishProgress({
        projectId,
        serverId,
        token,
        phase: 'begin',
        kind: 'querying',
        title,
      });
    }, slowQueryProgressDelayMs);
    timer.unref?.();
    try {
      return await run();
    } finally {
      clearTimeout(timer);
      if (emitted) {
        publishProgress({
          projectId,
          serverId,
          token,
          phase: 'end',
          kind: 'querying',
          title,
        });
      }
    }
  };

  const notifyServerStateChange = (
    projectId: string,
    serverId: string,
    state: LspServerStatus['state'],
  ): void => {
    if (state === 'starting') {
      publishProgress({
        projectId,
        serverId,
        token: LIFECYCLE_STARTING_TOKEN,
        phase: 'begin',
        kind: 'starting',
        title: 'Starting language server',
      });
    } else if (activeProgress.has(progressKey(projectId, serverId, LIFECYCLE_STARTING_TOKEN))) {
      publishProgress({
        projectId,
        serverId,
        token: LIFECYCLE_STARTING_TOKEN,
        phase: 'end',
        kind: 'starting',
        title: 'Starting language server',
      });
    }
    try {
      onServerStateChange({ projectId, serverId, state });
    } catch {
      // Ignore state listener errors.
    }
  };

  return {
    publishProgress,
    clearServerProgress,
    clearProjectProgress,
    withSlowQueryProgress,
    notifyServerStateChange,
    getProjectProgress(projectId) {
      const list: LspProgressItem[] = [];
      for (const entry of activeProgress.values()) {
        if (entry.projectId === projectId) {
          list.push(entry.item);
        }
      }
      return list;
    },
    clearAll() {
      activeProgress.clear();
    },
  };
}
