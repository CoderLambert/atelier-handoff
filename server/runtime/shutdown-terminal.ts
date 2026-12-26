/**
 * @file 在运行时关闭阶段统一释放活跃终端进程与租约。
 * @implementation 协调 TerminalManager 在服务停机时优雅退出并清理子进程。
 * @updated 2026-12-26T01:26:00-06:00
 */
/** Close terminal processes before releasing the runtime's data lock. */
import { AppError } from '#shared/errors.js';
import type { TerminalManager } from '#server/modules/terminal/index.js';

export async function shutdownTerminal(terminal: Pick<TerminalManager, 'shutdown'>) {
  const { failed } = await terminal.shutdown();
  if (failed.length)
    throw new AppError('TERMINAL_CLEANUP_FAILED', `终端清理未完成：${failed.join(', ')}`, 500);
}
