/**
 * @file 管理前端插件运行生命周期（disabled | idle | active）、单飞互斥锁与幂等资源回收（PluginDisposableStore）。
 * @implementation 保证快速连点插件开关时同一插件的转换严格串行，停用时幂等释放所有登记的订阅与句柄而不跨插件干扰。
 * @updated 2026-12-17T11:48:00+08:00
 */
import type { PluginLifecycle } from '@shared/plugins';
import type { PluginDisposeHandle } from '@shared/plugins/host-sdk/core';

export class PluginDisposableStore {
  private readonly items = new Set<() => void>();
  private disposed = false;

  get isDisposed(): boolean {
    return this.disposed;
  }

  add(disposable: PluginDisposeHandle): () => void {
    const fn = typeof disposable === 'function' ? disposable : () => disposable.dispose();
    if (this.disposed) {
      try {
        fn();
      } catch {
        // Ignore late disposal errors.
      }
      return () => {};
    }
    this.items.add(fn);
    return () => {
      this.items.delete(fn);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const fns = [...this.items];
    this.items.clear();
    for (const fn of fns) {
      try {
        fn();
      } catch {
        // Continue releasing remaining resources even if one disposable throws.
      }
    }
  }
}

export class PluginLifecycleController {
  private readonly activated = new Set<string>();
  private readonly stores = new Map<string, PluginDisposableStore>();
  private readonly pending = new Map<string, Promise<unknown>>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  private notify(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  getLifecycle(pluginId: string, enabled: boolean): PluginLifecycle {
    if (!enabled) return 'disabled';
    return this.activated.has(pluginId) ? 'active' : 'idle';
  }

  isPending(pluginId: string): boolean {
    return this.pending.has(pluginId);
  }

  activate(pluginId: string): PluginDisposableStore {
    let store = this.stores.get(pluginId);
    if (!store || store.isDisposed) {
      store = new PluginDisposableStore();
      this.stores.set(pluginId, store);
    }
    if (!this.activated.has(pluginId)) {
      this.activated.add(pluginId);
      this.notify();
    }
    return store;
  }

  deactivate(pluginId: string): void {
    const hadActive = this.activated.delete(pluginId);
    const store = this.stores.get(pluginId);
    this.stores.delete(pluginId);
    store?.dispose();
    if (hadActive || store) {
      this.notify();
    }
  }

  async runSingleFlight<T>(pluginId: string, transition: () => Promise<T>): Promise<T> {
    const prev = this.pending.get(pluginId) ?? Promise.resolve();
    const task = prev.catch(() => undefined).then(transition);
    this.pending.set(pluginId, task);
    this.notify();
    try {
      return await task;
    } finally {
      if (this.pending.get(pluginId) === task) {
        this.pending.delete(pluginId);
        this.notify();
      }
    }
  }
}

export const defaultPluginLifecycleController = new PluginLifecycleController();
