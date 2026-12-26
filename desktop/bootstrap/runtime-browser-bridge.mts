/**
 * @file 处理后端运行时子进程发往桌面浏览器的工具调用与策略同步。
 * @implementation 解析取消、插件策略、作用域释放与浏览器工具调用协议并将结果安全回写到受管子进程。
 * @updated 2026-12-26T10:10:00-06:00
 */
import type { ChildProcess } from 'node:child_process';
import {
  desktopBrowserCallSchema,
  desktopBrowserCancelSchema,
  desktopBrowserDisposeSchema,
  desktopBrowserErrorCodeSchema,
  desktopBrowserPluginPolicySchema,
  desktopBrowserProtocolVersion,
  desktopBrowserResultSchema,
  type DesktopBrowserResult,
} from '#shared/desktop/browser.js';
import { AppError } from '#shared/errors.js';
import type { createBrowserController } from '../browser/controller.mjs';
import type { RuntimeSupervisor } from '../host/lifecycle/runtime.mjs';

export async function handleRuntimeBrowserCall(params: {
  child: ChildProcess;
  value: unknown;
  supervisor: RuntimeSupervisor;
  browser: ReturnType<typeof createBrowserController>;
  isStopping: () => boolean;
}): Promise<void> {
  const { child, value, supervisor, browser, isStopping } = params;
  if (!supervisor.owns(child) || isStopping()) return;
  const cancel = desktopBrowserCancelSchema.safeParse(value);
  if (cancel.success) {
    browser.cancel(cancel.data.id);
    return;
  }
  const policy = desktopBrowserPluginPolicySchema.safeParse(value);
  if (policy.success) {
    browser.setPluginPolicy({
      globalEnabled: policy.data.globalEnabled,
      byProject: policy.data.byProject,
    });
    return;
  }
  const dispose = desktopBrowserDisposeSchema.safeParse(value);
  if (dispose.success) {
    browser.disposeByScope({
      projectId: dispose.data.projectId,
      excludeProjectIds: dispose.data.excludeProjectIds,
    });
    return;
  }
  const request = desktopBrowserCallSchema.safeParse(value);
  if (!request.success) return;
  let result: DesktopBrowserResult;
  const header = {
    type: 'desktop-browser-result',
    protocolVersion: desktopBrowserProtocolVersion,
    id: request.data.id,
  } as const;
  try {
    result = desktopBrowserResultSchema.parse({
      ...header,
      ...(await browser.runTool(request.data)),
    });
  } catch (error) {
    result = desktopBrowserResultSchema.parse({
      ...header,
      error: error instanceof Error ? error.message : '浏览器操作失败。',
      errorCode: desktopBrowserErrorCodeSchema.safeParse(error instanceof AppError && error.code)
        .data,
    });
  }
  if (supervisor.owns(child) && child.connected && !isStopping()) {
    child.send(result, (error) => {
      if (error && !isStopping()) console.error('浏览器响应发送失败。');
    });
  }
}
