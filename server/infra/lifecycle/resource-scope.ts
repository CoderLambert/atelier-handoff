/**
 * @file 提供服务端统一的轻量资源生命周期作用域（ResourceScope），集中管理可自动 unref 的定时器与幂等释放钩子。
 * @implementation 支持注册默认 unref() 的 setInterval/setTimeout、通用清理回调及异常隔离的幂等 dispose()，避免孤立句柄阻塞进程退出或清理中途泄漏。
 * @updated 2026-12-26T01:24:00-06:00
 */

export type ResourceDisposer = () => void;

export interface ResourceTimerOptions {
  /** Defaults to true so background timers do not keep the Node event loop alive on shutdown. */
  readonly unref?: boolean;
}

export class ResourceScope {
  private readonly disposers = new Set<ResourceDisposer>();
  private disposed = false;

  get isDisposed(): boolean {
    return this.disposed;
  }

  add(disposer: ResourceDisposer): ResourceDisposer {
    if (this.disposed) {
      try {
        disposer();
      } catch (error) {
        console.warn('[resource-scope] disposer failed on already-disposed scope:', error);
      }
      return () => undefined;
    }
    this.disposers.add(disposer);
    return () => {
      if (this.disposers.delete(disposer)) {
        disposer();
      }
    };
  }

  setInterval(
    callback: () => void,
    intervalMs: number,
    options: ResourceTimerOptions = {},
  ): ReturnType<typeof setInterval> | undefined {
    if (this.disposed) return undefined;
    const handle = setInterval(callback, intervalMs);
    if (options.unref !== false && typeof handle.unref === 'function') {
      handle.unref();
    }
    this.disposers.add(() => clearInterval(handle));
    return handle;
  }

  setTimeout(
    callback: () => void,
    delayMs: number,
    options: ResourceTimerOptions = {},
  ): ReturnType<typeof setTimeout> | undefined {
    if (this.disposed) return undefined;
    const handle = setTimeout(() => {
      this.disposers.delete(cleanup);
      if (!this.disposed) callback();
    }, delayMs);
    if (options.unref !== false && typeof handle.unref === 'function') {
      handle.unref();
    }
    const cleanup: ResourceDisposer = () => clearTimeout(handle);
    this.disposers.add(cleanup);
    return handle;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const snapshot = [...this.disposers];
    this.disposers.clear();
    for (let i = snapshot.length - 1; i >= 0; i -= 1) {
      try {
        snapshot[i]?.();
      } catch (error) {
        console.warn('[resource-scope] disposer failed during dispose:', error);
      }
    }
  }
}
