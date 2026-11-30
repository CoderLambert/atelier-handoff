/** Close terminal processes before releasing the runtime's data lock. */
import { AppError } from '../../shared/errors.js';
import type { TerminalManager } from '../modules/terminal/manager.js';

export async function shutdownTerminal(terminal: Pick<TerminalManager, 'shutdown'>) {
  const { failed } = await terminal.shutdown();
  if (failed.length)
    throw new AppError('TERMINAL_CLEANUP_FAILED', `终端清理未完成：${failed.join(', ')}`, 500);
}
