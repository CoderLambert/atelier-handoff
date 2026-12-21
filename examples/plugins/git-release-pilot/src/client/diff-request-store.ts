/**
 * @file Git Release Pilot 跨插件 Diff 打开请求状态存储与参数解析。
 * @implementation 提供纯函数参数解析与按 projectId 分桶的轻量订阅通道，将 community.git-release-pilot:open-diff 命令及侧栏点击安全桥接到 release-pilot 主区视图，彻底避免跨项目串台，并在插件卸载时确定性清空。
 * @updated 2026-12-20T21:25:00-08:00
 */

export interface OpenDiffRequest {
  readonly path: string;
  readonly projectId: string | null;
  readonly seq: number;
}

export interface PendingDiffStore {
  publish(path: string, projectId?: string | null): OpenDiffRequest;
  getLatest(projectId: string | null): OpenDiffRequest | null;
  consume(projectId: string | null): OpenDiffRequest | null;
  subscribe(listener: (req: OpenDiffRequest) => void): () => void;
  clear(): void;
}

const GLOBAL_PROJECT_KEY = '__global__';

function toProjectKey(projectId: string | null | undefined): string {
  return typeof projectId === 'string' && projectId.trim().length > 0
    ? projectId.trim()
    : GLOBAL_PROJECT_KEY;
}

export function parseOpenDiffArgs(args: unknown): {
  readonly path: string;
  readonly projectId: string | null;
} {
  if (typeof args === 'string') {
    return { path: args.trim(), projectId: null };
  }
  if (args && typeof args === 'object') {
    const obj = args as { readonly path?: unknown; readonly projectId?: unknown };
    const path = typeof obj.path === 'string' ? obj.path.trim() : '';
    const projectId =
      typeof obj.projectId === 'string' && obj.projectId.trim().length > 0
        ? obj.projectId.trim()
        : null;
    return { path, projectId };
  }
  return { path: '', projectId: null };
}

export function createPendingDiffStore(): PendingDiffStore {
  let seq = 0;
  const latestByProject = new Map<string, OpenDiffRequest>();
  const listeners = new Set<(req: OpenDiffRequest) => void>();

  return {
    publish(path: string, projectId?: string | null): OpenDiffRequest {
      seq += 1;
      const normalizedProject =
        typeof projectId === 'string' && projectId.trim().length > 0 ? projectId.trim() : null;
      const req: OpenDiffRequest = { path: path.trim(), projectId: normalizedProject, seq };
      latestByProject.set(toProjectKey(normalizedProject), req);
      for (const listener of listeners) {
        listener(req);
      }
      return req;
    },
    getLatest(projectId: string | null): OpenDiffRequest | null {
      const scoped = latestByProject.get(toProjectKey(projectId));
      if (scoped) return scoped;
      if (projectId) {
        return latestByProject.get(GLOBAL_PROJECT_KEY) ?? null;
      }
      return null;
    },
    consume(projectId: string | null): OpenDiffRequest | null {
      const key = toProjectKey(projectId);
      const scoped = latestByProject.get(key);
      if (scoped) {
        latestByProject.delete(key);
        return scoped;
      }
      if (projectId) {
        const globalReq = latestByProject.get(GLOBAL_PROJECT_KEY);
        if (globalReq) {
          latestByProject.delete(GLOBAL_PROJECT_KEY);
          return globalReq;
        }
      }
      return null;
    },
    subscribe(listener: (req: OpenDiffRequest) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear(): void {
      latestByProject.clear();
      listeners.clear();
    },
  };
}
