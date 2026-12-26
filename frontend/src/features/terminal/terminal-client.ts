/**
 * @file 人工终端客户端注册表门面（按 runtime/terminal 唯一管理会话实例与生命周期）。
 * @implementation 保留对外导出与全局注册表，具体 xterm 挂载、剪贴板与协议传输已拆入 client/ 子目录。
 * @updated 2026-12-26T06:35:00-08:00
 */
import { terminalLimits, type TerminalRecord } from '@shared/terminal';
import {
  subscribeTerminalDispose,
  subscribeTerminalRuntime,
  type TerminalDisposeScope,
} from '@/use-query/terminal/runtime-lifecycle';
import { TerminalClientSession } from './client/session';
import type {
  TerminalClientCallbacks,
  TerminalClientSnapshot,
  TerminalConnectionPhase,
} from './client/session-types';

export { TerminalClientSession };
export type { TerminalClientCallbacks, TerminalClientSnapshot, TerminalConnectionPhase };

const clients = new Map<string, TerminalClientSession>();
let currentRuntime: string | undefined;

const clientKey = (record: Pick<TerminalRecord, 'runtimeId' | 'terminalId'>) =>
  `${record.runtimeId}:${record.terminalId}`;

export function activateTerminalRuntime(runtimeId: string): void {
  if (currentRuntime && currentRuntime !== runtimeId) disposeTerminalClients();
  currentRuntime = runtimeId;
}
subscribeTerminalRuntime(activateTerminalRuntime);

export function disposeTerminalClients(scope?: TerminalDisposeScope): void {
  if (!scope || (!scope.projectId && !scope.excludeProjectIds?.length)) {
    for (const client of clients.values()) client.dispose();
    clients.clear();
    return;
  }
  const excluded = scope.excludeProjectIds ? new Set(scope.excludeProjectIds) : undefined;
  for (const [key, client] of [...clients.entries()]) {
    const projectId = client.getSnapshot().record.projectId;
    const matches = scope.projectId
      ? projectId === scope.projectId
      : excluded
        ? !excluded.has(projectId)
        : true;
    if (!matches) continue;
    client.dispose();
    clients.delete(key);
  }
}
subscribeTerminalDispose(disposeTerminalClients);

export function forgetTerminalClient(
  record: Pick<TerminalRecord, 'runtimeId' | 'terminalId'>,
): void {
  const key = clientKey(record);
  clients.get(key)?.dispose();
  clients.delete(key);
}

export function reconcileTerminalClients(
  runtimeId: string,
  sessionId: string,
  terminals: readonly TerminalRecord[],
): void {
  for (const client of clients.values()) {
    const record = client.getSnapshot().record;
    if (record.runtimeId !== runtimeId || record.sessionId !== sessionId) continue;
    const next = terminals.find((item) => item.terminalId === record.terminalId);
    if (!next || next.state === 'closed') forgetTerminalClient(record);
  }
}

export function getTerminalClient(
  record: TerminalRecord,
  callbacks: TerminalClientCallbacks,
): TerminalClientSession {
  if (currentRuntime && currentRuntime !== record.runtimeId) {
    throw new Error('TERMINAL_RUNTIME_CHANGED');
  }
  const key = clientKey(record);
  const existing = clients.get(key);
  if (existing) return existing;
  if (clients.size >= terminalLimits.perRuntime) {
    for (const client of clients.values()) {
      if (!client.canRetireDisconnected()) continue;
      forgetTerminalClient(client.getSnapshot().record);
      break;
    }
  }
  if (clients.size >= terminalLimits.perRuntime) throw new Error('TERMINAL_LIMIT');
  const client = new TerminalClientSession(record, callbacks, forgetTerminalClient);
  clients.set(key, client);
  return client;
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => disposeTerminalClients());
}
