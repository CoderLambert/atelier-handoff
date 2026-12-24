/**
 * @file 提供从任意工作台面板（Git 变更、文件阅读器等）一键在内置终端 nvim 打开目标文件的轻量桥接。
 * @implementation 复用现有 workbenchTerminalRunBus、builtinTerminalSlotContext 与 workbenchNavigationStore，使用 @shared/terminal-enhancements 的 POSIX 单引号安全转义；在工作台模式下自动切到底部终端槽位。
 * @updated 2026-12-24T15:46:00+08:00
 */
import { buildNvimOpenCommand, type NvimOpenCommandOptions } from '@shared/terminal-enhancements';
import { builtinTerminalSlotContext } from '../plugins/builtin-terminal-adapter';
import { workbenchTerminalRunBus } from '../plugins/host-sdk/terminal-run-bus';
import { workbenchNavigationStore } from '../plugins/workbench/workbench-navigation-store';

export interface OpenFileInTerminalNvimOptions extends NvimOpenCommandOptions {
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly title?: string;
  readonly reuseByTitle?: boolean;
  readonly focus?: boolean;
}

export async function openFileInTerminalNvim(
  options: OpenFileInTerminalNvimOptions,
): Promise<boolean> {
  const slotCtx = builtinTerminalSlotContext.getSnapshot();
  const sessionId = options.sessionId ?? slotCtx.sessionId;
  const projectId = options.projectId ?? slotCtx.projectId;
  if (!sessionId || !projectId) {
    return false;
  }

  let command: string;
  try {
    command = buildNvimOpenCommand({
      path: options.path,
      line: options.line,
      column: options.column,
      serverSocket: options.serverSocket,
    });
  } catch {
    return false;
  }

  if (workbenchNavigationStore.getSnapshot().mode === 'workbench') {
    workbenchNavigationStore.setActiveBottomPanelKey('atelier.terminal:terminal');
  }

  const requestId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const result = await workbenchTerminalRunBus.enqueue({
    requestId,
    pluginId: 'atelier.terminal',
    sessionId,
    projectId,
    request: {
      command,
      title: options.title ?? 'nvim',
      reuseByTitle: options.reuseByTitle ?? false,
      focus: options.focus ?? true,
    },
  });

  return result.ok;
}
