/**
 * @file 提供从任意工作台面板（Git 变更、文件阅读器等）一键在内置终端 nvim 打开目标文件的轻量桥接。
 * @implementation 优先通过 workbenchPluginBridge.runInTerminal 统一唤起当前模式的终端（对话模式打开会话终端面板、工作台模式展开底部终端槽位）；无活跃会话但存在项目回退会话时自动切入工作台底部终端并入队执行。
 * @updated 2026-12-29T00:58:00-08:00
 */
import { buildNvimOpenCommand, type NvimOpenCommandOptions } from '@shared/terminal/enhancements';
import {
  builtinTerminalSlotContext,
  TERMINAL_BOTTOM_SLOT_KEY,
} from '../plugins/builtin-terminal-adapter';
import { workbenchTerminalRunBus } from '../plugins/host-sdk/terminal-run-bus';
import { workbenchPluginBridge } from '../plugins/host-sdk/workbench-bridge';
import { workbenchNavigationStore } from '../plugins/workbench/workbench-navigation-store';

export interface OpenFileInTerminalNvimOptions extends NvimOpenCommandOptions {
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly title?: string;
  readonly reuseByTitle?: boolean;
  readonly focus?: boolean;
}

function buildRequestId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function openFileInTerminalNvim(
  options: OpenFileInTerminalNvimOptions,
): Promise<boolean> {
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

  const runRequest = {
    command,
    title: options.title ?? 'nvim',
    reuseByTitle: options.reuseByTitle ?? false,
    focus: options.focus ?? true,
  };

  // Prefer the host bridge when no explicit session override is provided:
  // it automatically opens the terminal panel in chat mode or focuses the bottom slot in workbench mode.
  if (!options.sessionId) {
    const bridged = await workbenchPluginBridge.runInTerminal('atelier.terminal', runRequest);
    if (bridged.ok) return true;
    // If the terminal module is explicitly disabled/unavailable or busy, stop immediately.
    if (
      bridged.reason === 'module-disabled' ||
      bridged.reason === 'busy' ||
      bridged.reason === 'invalid-target' ||
      bridged.reason === 'aborted'
    ) {
      return false;
    }
    // When chat mode has no active session (e.g. expanded Git workspace on a draft view),
    // fall back to workbench mode using the project's fallback session if available.
    const slotCtx = builtinTerminalSlotContext.getSnapshot();
    const fallbackSessionId = slotCtx.sessionId;
    const fallbackProjectId = options.projectId ?? slotCtx.projectId;
    if (bridged.reason === 'no-active-session' && fallbackSessionId && fallbackProjectId) {
      if (workbenchNavigationStore.getSnapshot().mode !== 'workbench') {
        const returnPath = typeof window !== 'undefined' ? window.location.pathname : '/';
        workbenchNavigationStore.enterWorkbench({
          sessionId: fallbackSessionId,
          projectId: fallbackProjectId,
          sessionTitle: '',
          returnPath,
        });
      }
      workbenchNavigationStore.setActiveBottomPanelKey(TERMINAL_BOTTOM_SLOT_KEY);
      const result = await workbenchTerminalRunBus.enqueue({
        requestId: buildRequestId(),
        pluginId: 'atelier.terminal',
        sessionId: fallbackSessionId,
        projectId: fallbackProjectId,
        request: runRequest,
      });
      return result.ok;
    }
    if (bridged.reason !== 'module-unavailable') {
      return false;
    }
  }

  const slotCtx = builtinTerminalSlotContext.getSnapshot();
  const sessionId = options.sessionId ?? slotCtx.sessionId;
  const projectId = options.projectId ?? slotCtx.projectId;
  if (!sessionId || !projectId) {
    return false;
  }

  if (workbenchNavigationStore.getSnapshot().mode === 'workbench') {
    workbenchNavigationStore.setActiveBottomPanelKey(TERMINAL_BOTTOM_SLOT_KEY);
  }

  const result = await workbenchTerminalRunBus.enqueue({
    requestId: buildRequestId(),
    pluginId: 'atelier.terminal',
    sessionId,
    projectId,
    request: runRequest,
  });

  return result.ok;
}
