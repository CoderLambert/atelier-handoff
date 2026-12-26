/**
 * @file 封装 Tier 2 ExtensionHost Worker 双向 host-call IPC、凭据键命名规范与事件广播。
 * @implementation 按 projectId + envId 隔离加密凭据键，确保所有环境变量 Secret 与 Apifox Access Token 仅在 Worker 内经宿主 AES-256-GCM 凭据库存取，并为 pendingHostCalls 提供超时与 IPC 断开清理保护。
 * @updated 2026-12-26T00:35:00-06:00
 */

const DEFAULT_HOST_CALL_TIMEOUT_MS = 15_000;

export interface HostBridge {
  hostCall<T = unknown>(
    service: string,
    method: string,
    params?: Record<string, unknown>,
  ): Promise<T>;
  emitEvent(event: string, payload?: unknown): void;
  handleHostResult(msg: {
    id: string;
    ok: boolean;
    result?: unknown;
    error?: { code?: string; message?: string };
  }): void;
  dispose(reason?: string): void;
}

export interface CreateHostBridgeOptions {
  timeoutMs?: number;
  send?: (msg: unknown) => void;
}

interface PendingHostCall {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export function createHostBridge(options?: CreateHostBridgeOptions): HostBridge {
  const pending = new Map<string, PendingHostCall>();
  const timeoutMs = Math.max(10, Math.trunc(options?.timeoutMs ?? DEFAULT_HOST_CALL_TIMEOUT_MS));
  let seq = 0;
  let disposed = false;

  const sendMessage = (msg: unknown): boolean => {
    if (options?.send) {
      options.send(msg);
      return true;
    }
    if (typeof process.send === 'function') {
      process.send(msg);
      return true;
    }
    return false;
  };

  return {
    hostCall<T = unknown>(
      service: string,
      method: string,
      params: Record<string, unknown> = {},
    ): Promise<T> {
      if (disposed) {
        return Promise.reject(new Error('Host bridge is disposed.'));
      }
      const id = `api-studio-hc-${++seq}`;
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          const entry = pending.get(id);
          if (!entry) return;
          pending.delete(id);
          entry.reject(
            new Error(`Host call "${service}.${method}" timed out after ${timeoutMs}ms.`),
          );
        }, timeoutMs);
        timer.unref?.();

        pending.set(id, {
          resolve: (v) => resolve(v as T),
          reject,
          timer,
        });

        try {
          const sent = sendMessage({ kind: 'host-call', id, service, method, params });
          if (!sent) {
            clearTimeout(timer);
            pending.delete(id);
            reject(new Error(`Host IPC channel is unavailable for "${service}.${method}".`));
          }
        } catch (err) {
          clearTimeout(timer);
          pending.delete(id);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    },

    emitEvent(event: string, payload?: unknown): void {
      if (disposed) return;
      sendMessage({ kind: 'worker.event', event, payload });
    },

    handleHostResult(msg): void {
      const entry = pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(new Error(msg.error?.message || 'Host service error'));
      }
    },

    dispose(reason = 'Host bridge disconnected.'): void {
      disposed = true;
      const err = new Error(reason);
      for (const [id, entry] of Array.from(pending.entries())) {
        clearTimeout(entry.timer);
        pending.delete(id);
        entry.reject(err);
      }
    },
  };
}

function sanitizeSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/gu, '_').slice(0, 64) || 'default';
}

export function envSecretCredentialKey(projectId: string, envId: string, varKey: string): string {
  return `env:${sanitizeSegment(projectId)}:${sanitizeSegment(envId)}:${sanitizeSegment(varKey)}`;
}

export function apifoxTokenCredentialKey(projectId: string): string {
  return `apifox:${sanitizeSegment(projectId)}:token`;
}

export type AuthScopeKind = 'endpoint' | 'folder' | 'collection';

export function scopedAuthSecretCredentialKey(
  projectId: string,
  scopeKind: AuthScopeKind,
  scopeId: string,
): string {
  if (scopeKind === 'endpoint') {
    return `endpoint-auth:${sanitizeSegment(projectId)}:${sanitizeSegment(scopeId)}`;
  }
  return `${scopeKind}-auth:${sanitizeSegment(projectId)}:${sanitizeSegment(scopeId)}`;
}

export function oauth2TokenCredentialKey(
  projectId: string,
  scopeKind: AuthScopeKind,
  scopeId: string,
  tokenKind: 'access' | 'refresh',
): string {
  return `oauth2-${tokenKind}:${sanitizeSegment(projectId)}:${scopeKind}:${sanitizeSegment(scopeId)}`;
}
