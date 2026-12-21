/**
 * @file Git Release Pilot 跨插件 Diff 打开请求状态存储与参数解析。
 * @implementation 提供纯函数参数解析与轻量订阅通道，将 community.git-release-pilot:open-diff 命令及侧栏点击安全桥接到 release-pilot 主区视图，支持按 projectId 隔离并在插件卸载时确定性清空。
 * @updated 2026-12-20T21:15:00-08:00
 */

export interface OpenDiffRequest {
  readonly path: string;
  readonly seq: number;
}

export interface PendingDiffStore {
  publish(path: string): OpenDiffRequest;
  getLatest(): OpenDiffRequest | null;
  subscribe(listener: (req: OpenDiffRequest) => void): () => void;
  clear(): void;
}

export function parseOpenDiffArgs(args: unknown): { readonly path: string } {
  if (typeof args === 'string') {
    return { path: args.trim() };
  }
  if (args && typeof args === 'object' && 'path' in args) {
    const raw = (args as { readonly path?: unknown }).path;
    if (typeof raw === 'string') {
      return { path: raw.trim() };
    }
  }
  return { path: '' };
}

export function createPendingDiffStore(): PendingDiffStore {
  let seq = 0;
  let latest: OpenDiffRequest | null = null;
  const listeners = new Set<(req: OpenDiffRequest) => void>();

  return {
    publish(path: string): OpenDiffRequest {
      seq += 1;
      const req: OpenDiffRequest = { path: path.trim(), seq };
      latest = req;
      for (const listener of listeners) {
        listener(req);
      }
      return req;
    },
    getLatest(): OpenDiffRequest | null {
      return latest;
    },
    subscribe(listener: (req: OpenDiffRequest) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear(): void {
      latest = null;
      listeners.clear();
    },
  };
}
