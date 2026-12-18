/**
 * @file 提供插件工作台终端命令执行总线，解耦 sdk.workbench.terminal 与懒加载的 TerminalPanel。
 * @implementation 采用轻量级待消费队列（按 requestId 幂等），当插件调用 runInTab 时写入请求并等待由已挂载的 TerminalPanel 消费，内部 AbortController 在超时或取消时同步中止在途消费，避免静态引入 xterm 破坏首屏 chunk 预算。
 * @updated 2026-12-18T16:10:00+08:00
 */
import type {
  RunInWorkbenchTerminalRequest,
  RunInWorkbenchTerminalResult,
  WorkbenchActionResult,
} from '@shared/plugins';
import type { TerminalRecord } from '@shared/terminal';

export interface PendingTerminalRunRequest {
  readonly requestId: string;
  readonly pluginId: string;
  readonly sessionId: string;
  readonly projectId: string;
  readonly request: RunInWorkbenchTerminalRequest;
  readonly signal: AbortSignal;
  readonly resolve: (result: WorkbenchActionResult<RunInWorkbenchTerminalResult>) => void;
}

type TerminalRunListener = () => void;

const DEFAULT_DISPATCH_TIMEOUT_MS = 20_000;

export class WorkbenchTerminalRunBus {
  private readonly queue: PendingTerminalRunRequest[] = [];
  private readonly listeners = new Set<TerminalRunListener>();

  subscribe = (listener: TerminalRunListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  enqueue(input: {
    readonly requestId: string;
    readonly pluginId: string;
    readonly sessionId: string;
    readonly projectId: string;
    readonly request: RunInWorkbenchTerminalRequest;
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
  }): Promise<WorkbenchActionResult<RunInWorkbenchTerminalResult>> {
    if (input.signal?.aborted) {
      return Promise.resolve({ ok: false, reason: 'aborted' });
    }

    return new Promise((resolve) => {
      let settled = false;
      const controller = new AbortController();

      const finish = (result: WorkbenchActionResult<RunInWorkbenchTerminalResult>) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        input.signal?.removeEventListener('abort', onAbort);
        const index = this.queue.findIndex((item) => item.requestId === input.requestId);
        if (index >= 0) this.queue.splice(index, 1);
        if (!result.ok && !controller.signal.aborted) {
          controller.abort();
        }
        resolve(result);
      };

      const onAbort = () => {
        finish({ ok: false, reason: 'aborted' });
      };

      const timer = setTimeout(() => {
        finish({
          ok: false,
          reason: 'timeout',
          message: 'Timed out waiting for workbench terminal to become ready.',
        });
      }, input.timeoutMs ?? DEFAULT_DISPATCH_TIMEOUT_MS);

      input.signal?.addEventListener('abort', onAbort, { once: true });

      this.queue.push({
        requestId: input.requestId,
        pluginId: input.pluginId,
        sessionId: input.sessionId,
        projectId: input.projectId,
        request: input.request,
        signal: controller.signal,
        resolve: finish,
      });

      this.emit();
    });
  }

  takeNextForSession(sessionId: string, projectId: string): PendingTerminalRunRequest | null {
    const index = this.queue.findIndex(
      (item) => item.sessionId === sessionId && item.projectId === projectId,
    );
    if (index < 0) return null;
    const [entry] = this.queue.splice(index, 1);
    return entry ?? null;
  }

  hasPendingForSession(sessionId: string, projectId: string): boolean {
    return this.queue.some((item) => item.sessionId === sessionId && item.projectId === projectId);
  }

  clearAll(reason: 'aborted' = 'aborted'): void {
    const entries = this.queue.splice(0, this.queue.length);
    for (const entry of entries) {
      entry.resolve({ ok: false, reason });
    }
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const workbenchTerminalRunBus = new WorkbenchTerminalRunBus();

const MAX_TERMINAL_TITLE_LENGTH = 128;

export function findReusablePluginTerminal(
  records: readonly TerminalRecord[],
  pluginId: string,
  title: string | undefined,
  cwdRelative?: string,
): TerminalRecord | undefined {
  const normalizedTitle = title?.trim().slice(0, MAX_TERMINAL_TITLE_LENGTH);
  if (!normalizedTitle) return undefined;
  if (cwdRelative?.trim()) return undefined;
  return records.find(
    (item) =>
      item.ownerPluginId === pluginId &&
      item.title === normalizedTitle &&
      (item.state === 'awaiting-attach' || item.state === 'starting' || item.state === 'running'),
  );
}
