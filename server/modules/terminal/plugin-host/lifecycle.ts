/**
 * @file 封装插件编程式 PTY 条目的归属校验、幂等终结与 SIGTERM→SIGKILL 优雅关闭逻辑。
 * @implementation 从 plugin-terminal-manager.ts 拆分，独立管理单条目生命周期并释放 worktree 预留与进程监听。
 * @updated 2026-12-26T07:38:00-06:00
 */
import { AppError } from '#shared/errors.js';
import type { ActivePluginPtyEntry } from './types.js';

export function requireOwnedPluginPtyEntry(
  entries: Map<string, ActivePluginPtyEntry>,
  pluginId: string,
  projectId: string,
  terminalId: string,
): ActivePluginPtyEntry {
  const entry = entries.get(terminalId);
  if (!entry || entry.exited || entry.ownerPluginId !== pluginId || entry.projectId !== projectId) {
    throw new AppError('PLUGIN_TERMINAL_NOT_FOUND', `未找到插件终端会话「${terminalId}」。`, 404);
  }
  return entry;
}

export function finalizePluginPtyEntry(
  entries: Map<string, ActivePluginPtyEntry>,
  entry: ActivePluginPtyEntry,
): void {
  if (entry.exited) return;
  entry.exited = true;
  entries.delete(entry.terminalId);
  try {
    entry.proc.dispose();
  } catch {
    /* Ignore idempotent PTY listener disposal errors. */
  }
  try {
    entry.reservation?.release();
  } catch {
    /* Ignore idempotent worktree reservation release errors. */
  }
  entry.notifyExitLoop?.();
}

export function closePluginPtyEntry(
  entries: Map<string, ActivePluginPtyEntry>,
  entry: ActivePluginPtyEntry,
  gracefulKillTimeoutMs: number,
): Promise<void> {
  if (entry.exited) return Promise.resolve();
  if (entry.closePromise) return entry.closePromise;

  entry.closePromise = new Promise<void>((resolve) => {
    let forceTimer: ReturnType<typeof setTimeout> | undefined;
    const done = () => {
      if (forceTimer !== undefined) clearTimeout(forceTimer);
      finalizePluginPtyEntry(entries, entry);
      resolve();
    };
    entry.notifyExitLoop = done;

    try {
      entry.proc.kill('SIGTERM');
    } catch {
      done();
      return;
    }

    forceTimer = setTimeout(
      () => {
        try {
          entry.proc.kill('SIGKILL');
        } catch {
          /* Process already exited. */
        }
        done();
      },
      Math.max(10, gracefulKillTimeoutMs),
    );
    forceTimer.unref?.();
  });

  return entry.closePromise;
}
