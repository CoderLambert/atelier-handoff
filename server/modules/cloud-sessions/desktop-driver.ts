/**
 * @file 将云端会话启动器桥接到 Atelier 桌面内置浏览器 IPC 通道。
 * @implementation 复用 server/infra/desktop/browser.ts 的 callDesktopBrowser，传递 tabId 与 allowedOrigins。
 * @updated 2026-12-23T00:00:00+08:00
 */
import { callDesktopBrowser } from '#server/infra/desktop/browser.js';
import type { CloudSessionBrowserDriver, CloudSessionDriverCall } from './launcher.js';

export interface DesktopBrowserSessionDriverOptions {
  readonly projectId: string;
  readonly runId: string;
  readonly allowedOrigins?: string[];
}

export function createDesktopBrowserSessionDriver(
  options: DesktopBrowserSessionDriverOptions,
): CloudSessionBrowserDriver {
  const { projectId, runId, allowedOrigins } = options;
  return {
    async invoke(call: CloudSessionDriverCall, signal?: AbortSignal) {
      const activeSignal = signal ?? new AbortController().signal;
      const result = await callDesktopBrowser(
        projectId,
        runId,
        call.name,
        call.args,
        activeSignal,
        allowedOrigins,
        call.tabId,
      );
      return { text: result.text, png: result.png };
    },
  };
}
