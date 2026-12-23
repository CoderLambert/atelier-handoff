/**
 * @file 将云端会话启动器桥接到 Atelier 桌面内置浏览器 IPC 通道。
 * @implementation 复用 server/infra/desktop/browser.ts 的 callDesktopBrowser，按读写工具类型区分 writeOrigins 与 navigationOrigins 透传 allowedOrigins。
 * @updated 2026-12-23T05:25:00-08:00
 */
import type { DesktopBrowserToolName } from '#shared/desktop/browser.js';
import { callDesktopBrowser } from '#server/infra/desktop/browser.js';
import type { CloudSessionBrowserDriver, CloudSessionDriverCall } from './launcher.js';

const WRITE_BROWSER_TOOLS: ReadonlySet<DesktopBrowserToolName> = new Set([
  'browser_type',
  'browser_click',
  'browser_press_key',
]);

export interface DesktopBrowserSessionDriverOptions {
  readonly projectId: string;
  readonly runId: string;
  readonly allowedOrigins?: readonly string[];
  readonly writeOrigins?: readonly string[];
  readonly navigationOrigins?: readonly string[];
}

export function resolveCallAllowedOrigins(
  toolName: DesktopBrowserToolName,
  options: Pick<
    DesktopBrowserSessionDriverOptions,
    'allowedOrigins' | 'writeOrigins' | 'navigationOrigins'
  >,
): string[] | undefined {
  if (WRITE_BROWSER_TOOLS.has(toolName)) {
    const origins = options.writeOrigins ?? options.allowedOrigins;
    return origins ? [...origins] : undefined;
  }
  const origins = options.navigationOrigins ?? options.allowedOrigins;
  return origins ? [...origins] : undefined;
}

export function createDesktopBrowserSessionDriver(
  options: DesktopBrowserSessionDriverOptions,
): CloudSessionBrowserDriver {
  const { projectId, runId } = options;
  return {
    async invoke(call: CloudSessionDriverCall, signal?: AbortSignal) {
      const activeSignal = signal ?? new AbortController().signal;
      const effectiveOrigins = resolveCallAllowedOrigins(call.name, options);
      const result = await callDesktopBrowser(
        projectId,
        runId,
        call.name,
        call.args,
        activeSignal,
        effectiveOrigins,
        call.tabId,
      );
      return { text: result.text, png: result.png };
    },
  };
}
