/**
 * @file 以运行权限和逐次用户审批执行内置 Gemini 任务。
 * @implementation 将浏览器修订的撤销信号绑定轮次，并在每次桌面调用前重新核验权限。
 * @updated 2027-01-01T21:52:04+08:00
 */
import {
  createDesktopBrowserSessionDriver,
  createGeminiTurns,
  geminiWebProvider,
} from '#server/modules/cloud-sessions/index.js';
import { AppError } from '#shared/errors.js';
import type { RunMcpToolHost } from './types.js';

type CreateDriver = typeof createDesktopBrowserSessionDriver;
type BrowserHost = RunMcpToolHost & {
  readonly projectId: string;
  readonly browserAccess: NonNullable<RunMcpToolHost['browserAccess']>;
};

export function createBuiltinGeminiTasks(
  createDriver: CreateDriver = createDesktopBrowserSessionDriver,
) {
  return createGeminiTurns({
    createDriver(projectId, runId) {
      return createDriver({ projectId, runId, ...geminiWebProvider });
    },
  });
}

export function createGeminiBrowserGate(host: BrowserHost, revision: string) {
  const { projectId, browserAccess } = host;
  function check(signal: AbortSignal) {
    signal.throwIfAborted();
    host.verifyCurrent();
    if (
      !host.allowed('browser') ||
      host.isPluginEnabled?.('atelier.browser', projectId) === false ||
      (host.getCurrentRun?.() ?? host.run).mode !== 'edit'
    ) {
      throw new AppError('BROWSER_ACCESS_DENIED', '当前运行没有 Gemini 浏览器操作权限。', 403);
    }
    browserAccess.verify(projectId, revision);
  }

  function signal() {
    return AbortSignal.any([
      host.signal,
      host.toolSignal(),
      browserAccess.signal(projectId, revision),
    ]);
  }

  async function verifyDispatch(active: AbortSignal) {
    check(active);
    await host.verifyDispatch();
    check(active);
  }

  async function approve(promptText: string, toolCallId: string, active: AbortSignal) {
    await verifyDispatch(active);
    await host.approve(
      {
        toolCallId,
        kind: 'browser',
        command: `Gemini Web (Task)\n${promptText}`,
        reason: '将展示的提示词发送到 Gemini Web 的任务会话。',
      },
      active,
    );
    await verifyDispatch(active);
  }

  function execution(active: AbortSignal, createDriver: CreateDriver) {
    const driver = createDriver({ projectId, runId: host.run.id, ...geminiWebProvider });
    return {
      signal: active,
      driver: {
        async invoke(call: Parameters<typeof driver.invoke>[0], callSignal?: AbortSignal) {
          const dispatchSignal = callSignal ? AbortSignal.any([active, callSignal]) : active;
          await verifyDispatch(dispatchSignal);
          return driver.invoke(call, dispatchSignal);
        },
      },
    };
  }

  return { signal, check, approve, execution, verifyDispatch };
}
