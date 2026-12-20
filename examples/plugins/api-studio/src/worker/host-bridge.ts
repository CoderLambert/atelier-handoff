/**
 * @file 封装 Tier 2 ExtensionHost Worker 双向 host-call IPC、凭据键命名规范与事件广播。
 * @implementation 按 projectId + envId 隔离加密凭据键，确保所有环境变量 Secret 与 Apifox Access Token 仅在 Worker 内经宿主 AES-256-GCM 凭据库存取。
 * @updated 2026-12-18T12:26:00-08:00
 */

export interface HostBridge {
  hostCall<T = unknown>(service: string, method: string, params?: Record<string, unknown>): Promise<T>;
  emitEvent(event: string, payload?: unknown): void;
  handleHostResult(msg: {
    id: string;
    ok: boolean;
    result?: unknown;
    error?: { code?: string; message?: string };
  }): void;
}

export function createHostBridge(): HostBridge {
  const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  let seq = 0;

  return {
    hostCall<T = unknown>(service: string, method: string, params: Record<string, unknown> = {}): Promise<T> {
      const id = `api-studio-hc-${++seq}`;
      return new Promise<T>((resolve, reject) => {
        pending.set(id, {
          resolve: (v) => resolve(v as T),
          reject,
        });
        process.send?.({ kind: 'host-call', id, service, method, params });
      });
    },

    emitEvent(event: string, payload?: unknown): void {
      process.send?.({ kind: 'worker.event', event, payload });
    },

    handleHostResult(msg): void {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(new Error(msg.error?.message || 'Host service error'));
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
