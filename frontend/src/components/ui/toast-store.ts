/**
 * @file 提供宿主与插件共享的纯状态 Toast 存储（零 React/UI 依赖），支持懒加载浮层订阅。
 * @implementation 维护引用稳定的通知快照与可选详情弹窗状态，限制最大并发条数并在驱逐旧通知时清理定时器，避免内存泄漏与详情弹窗被自动消失打断。
 * @updated 2026-12-17T23:02:00+08:00
 */

export type HostToastTone = 'info' | 'success' | 'warning' | 'error';

export interface HostToastInput {
  readonly message: string;
  readonly tone?: HostToastTone;
  readonly detail?: string;
  readonly durationMs?: number;
  readonly sourcePluginId?: string;
}

export interface HostToastItem {
  readonly id: string;
  readonly message: string;
  readonly tone: HostToastTone;
  readonly detail?: string;
  readonly sourcePluginId?: string;
}

export interface HostToastDetail {
  readonly message: string;
  readonly detail: string;
  readonly tone?: HostToastTone;
  readonly sourcePluginId?: string;
}

export const EMPTY_TOASTS: readonly HostToastItem[] = Object.freeze([]);
const DEFAULT_DURATION_MS = 4000;
const MAX_DURATION_MS = 300_000;
export const MAX_HOST_TOASTS = 8;

export class HostToastStore {
  private items: readonly HostToastItem[] = EMPTY_TOASTS;
  private activeDetail: HostToastDetail | null = null;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<() => void>();
  private seq = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): readonly HostToastItem[] => this.items;

  getActiveDetail = (): HostToastDetail | null => this.activeDetail;

  hasVisibleContent = (): boolean => this.items.length > 0 || this.activeDetail !== null;

  getActiveTimerCount(): number {
    return this.timers.size;
  }

  openDetail(detail: HostToastDetail): void {
    this.activeDetail = Object.freeze({ ...detail });
    this.notify();
  }

  closeDetail(): void {
    if (this.activeDetail === null) return;
    this.activeDetail = null;
    this.notify();
  }

  show(input: HostToastInput): () => void {
    const message = input.message.trim();
    if (!message) return () => {};
    const id = `toast-${++this.seq}`;
    const tone: HostToastTone = input.tone ?? 'info';
    const nextItem: HostToastItem = Object.freeze({
      id,
      message,
      tone,
      ...(input.detail ? { detail: input.detail } : {}),
      ...(input.sourcePluginId ? { sourcePluginId: input.sourcePluginId } : {}),
    });

    let trimmed = this.items;
    if (this.items.length >= MAX_HOST_TOASTS) {
      const evictCount = this.items.length - MAX_HOST_TOASTS + 1;
      const evicted = this.items.slice(0, evictCount);
      for (const old of evicted) {
        this.clearTimer(old.id);
      }
      trimmed = this.items.slice(evictCount);
    }
    this.items = Object.freeze([...trimmed, nextItem]);
    this.notify();

    const rawDuration =
      input.durationMs !== undefined
        ? input.durationMs
        : tone === 'error'
          ? 0
          : DEFAULT_DURATION_MS;
    const duration =
      Number.isFinite(rawDuration) && rawDuration > 0
        ? Math.min(Math.trunc(rawDuration), MAX_DURATION_MS)
        : 0;
    if (duration > 0) {
      const timer = setTimeout(() => {
        this.dismiss(id);
      }, duration);
      this.timers.set(id, timer);
    }

    return () => {
      this.dismiss(id);
    };
  }

  dismiss(id: string): void {
    this.clearTimer(id);
    const next = this.items.filter((item) => item.id !== id);
    if (next.length === this.items.length) return;
    this.items = next.length === 0 ? EMPTY_TOASTS : Object.freeze(next);
    this.notify();
  }

  dismissByPlugin(pluginId: string, options?: { readonly keepErrors?: boolean }): void {
    const shouldRemove = (item: HostToastItem) =>
      item.sourcePluginId === pluginId && !(options?.keepErrors && item.tone === 'error');
    let changed = false;
    const removedIds = this.items.filter(shouldRemove).map((item) => item.id);
    if (removedIds.length > 0) {
      for (const id of removedIds) {
        this.clearTimer(id);
      }
      const next = this.items.filter((item) => !shouldRemove(item));
      this.items = next.length === 0 ? EMPTY_TOASTS : Object.freeze(next);
      changed = true;
    }
    if (
      this.activeDetail?.sourcePluginId === pluginId &&
      !(options?.keepErrors && this.activeDetail.tone === 'error')
    ) {
      this.activeDetail = null;
      changed = true;
    }
    if (changed) {
      this.notify();
    }
  }

  clear(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    if (this.items.length === 0 && this.activeDetail === null) return;
    this.items = EMPTY_TOASTS;
    this.activeDetail = null;
    this.notify();
  }

  private clearTimer(id: string): void {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        /* Isolate subscriber errors. */
      }
    }
  }
}

export const hostToastStore = new HostToastStore();
