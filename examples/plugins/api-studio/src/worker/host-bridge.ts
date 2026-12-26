/**
 * @file 封装 api-studio Worker 宿主 IPC 桥接与凭据键命名规范。
 * @implementation 复用 @atelier/plugin-sdk/worker 的 createWorkerHostBridge 提供超时与断连保护，并保留按 projectId/scopeId 隔离的加密凭据键构造函数。
 * @updated 2026-12-26T03:30:00-06:00
 */
import {
  createWorkerHostBridge,
  type CreateWorkerHostBridgeOptions,
  type WorkerHostBridge,
} from '@atelier/plugin-sdk/worker';

export type HostBridge = WorkerHostBridge;
export type CreateHostBridgeOptions = CreateWorkerHostBridgeOptions;

export function createHostBridge(options?: CreateHostBridgeOptions): HostBridge {
  return createWorkerHostBridge({
    idPrefix: 'api-studio-hc',
    ...options,
  });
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
