/**
 * @file 提供基于活动信号的空闲超时与硬兜底组合 AbortSignal。
 * @implementation 每次 noteActivity 重置空闲计时器，另设一次性总时长兜底，父信号中止立即传播并清理全部定时器。
 * @updated 2026-12-03T23:10:00+08:00
 */

export type IdleAbortReason = 'idle' | 'total';

export interface IdleAbortOptions {
  readonly idleTimeoutMs: number;
  readonly totalTimeoutMs: number;
  readonly parentSignal: AbortSignal;
}

export interface IdleAbort {
  readonly signal: AbortSignal;
  readonly firedReason: IdleAbortReason | null;
  noteActivity(): void;
  close(): void;
}

/**
 * 区分「连接静默」与「整体失控」的取消信号：
 * - 空闲计时器在每次活动后重新计时，只在上游持续无任何数据时触发；
 * - 总时长计时器一次性兜底，防止保活事件让请求无限占用连接；
 * - 父信号（客户端断开、路由取消）立即传播，且不覆盖业务侧的 firedReason。
 */
export function createIdleAbort({
  idleTimeoutMs,
  totalTimeoutMs,
  parentSignal,
}: IdleAbortOptions): IdleAbort {
  const controller = new AbortController();
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let totalTimer: ReturnType<typeof setTimeout> | undefined;
  let firedReason: IdleAbortReason | null = null;
  let closed = false;

  const clearTimers = () => {
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    if (totalTimer !== undefined) clearTimeout(totalTimer);
    idleTimer = undefined;
    totalTimer = undefined;
  };

  const fire = (reason: IdleAbortReason) => {
    if (closed || firedReason !== null || controller.signal.aborted) return;
    firedReason = reason;
    clearTimers();
    controller.abort(reason);
  };

  const armIdle = () => {
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => fire('idle'), idleTimeoutMs);
  };

  if (parentSignal.aborted) {
    controller.abort(parentSignal.reason);
  } else {
    parentSignal.addEventListener(
      'abort',
      () => {
        clearTimers();
        if (!controller.signal.aborted) controller.abort(parentSignal.reason);
      },
      { once: true },
    );
    totalTimer = setTimeout(() => fire('total'), totalTimeoutMs);
    armIdle();
  }

  return {
    signal: controller.signal,
    get firedReason() {
      return firedReason;
    },
    noteActivity() {
      if (closed || firedReason !== null || controller.signal.aborted) return;
      armIdle();
    },
    close() {
      closed = true;
      clearTimers();
    },
  };
}
