/**
 * @file 维护人工终端运行时 ID 的轻量级生命周期通知总线。
 * @implementation 解耦工作区启动期能力查询与重型 @features/terminal 代码分包，避免首屏无条件拉起 xterm。
 * @updated 2026-12-04T06:00:00-06:00
 */
let activeRuntimeId: string | undefined;
const listeners = new Set<(runtimeId: string) => void>();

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
