/**
 * @file 维护人工终端运行时 ID 与作用域销毁信号的轻量级生命周期通知总线。
 * @implementation 解耦工作区启动期能力查询、SSE 插件停用事件与重型 @features/terminal 代码分包，避免首屏无条件拉起 xterm。
 * @updated 2026-12-17T14:00:00+08:00
 */
export interface TerminalDisposeScope {
  projectId?: string;
  excludeProjectIds?: readonly string[];
}

let activeRuntimeId: string | undefined;
const listeners = new Set<(runtimeId: string) => void>();
const disposeListeners = new Set<(scope?: TerminalDisposeScope) => void>();

export function notifyTerminalRuntime(runtimeId: string): void {
  if (activeRuntimeId === runtimeId) return;
  activeRuntimeId = runtimeId;
  for (const listener of listeners) listener(runtimeId);
}

export function subscribeTerminalRuntime(listener: (runtimeId: string) => void): () => void {
  listeners.add(listener);
  if (activeRuntimeId) listener(activeRuntimeId);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyTerminalDispose(scope?: TerminalDisposeScope): void {
  for (const listener of disposeListeners) listener(scope);
}

export function subscribeTerminalDispose(
  listener: (scope?: TerminalDisposeScope) => void,
): () => void {
  disposeListeners.add(listener);
  return () => {
    disposeListeners.delete(listener);
  };
}
