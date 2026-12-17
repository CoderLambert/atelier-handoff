/**
 * @file 维护 Tier 2 受信宿主插件注册的 UI Slot、Command 与活跃项目上下文注册表。
 * @implementation 提供基于版本号缓存的只读快照供 useSyncExternalStore 零抖动订阅，并支持按 pluginId 确定性卸载全部贡献点。
 * @updated 2026-12-17T13:10:00+08:00
 */
import type {
  PluginCommandRegistration,
  PluginSlotId,
  PluginSlotRegistration,
} from '@shared/plugins';

export interface RegisteredPluginSlotItem extends PluginSlotRegistration {
  readonly pluginId: string;
}

export interface RegisteredPluginCommandItem extends PluginCommandRegistration {
  readonly pluginId: string;
}

const EMPTY_SLOTS: readonly RegisteredPluginSlotItem[] = Object.freeze([]);

export class TrustedPluginContributionRegistry {
  private readonly slotsByPlugin = new Map<string, RegisteredPluginSlotItem[]>();
  private readonly commandsByPlugin = new Map<string, RegisteredPluginCommandItem[]>();
  private readonly listeners = new Set<() => void>();
  private readonly projectListeners = new Set<(projectId: string | null) => void>();
  private readonly slotCache = new Map<PluginSlotId, readonly RegisteredPluginSlotItem[]>();
  private activeProjectId: string | null = null;
  private version = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  getActiveProjectId = (): string | null => this.activeProjectId;

  setActiveProjectId(projectId: string | null): void {
    const normalized = projectId ?? null;
    if (this.activeProjectId === normalized) return;
    this.activeProjectId = normalized;
    for (const listener of [...this.projectListeners]) {
      try {
        listener(normalized);
      } catch {
        /* Isolate subscriber errors from host state updates. */
      }
    }
    this.bump();
  }

  onActiveProjectChange(listener: (projectId: string | null) => void): () => void {
    this.projectListeners.add(listener);
    return () => {
      this.projectListeners.delete(listener);
    };
  }

  registerSlot(pluginId: string, registration: PluginSlotRegistration): () => void {
    const bucket = this.slotsByPlugin.get(pluginId) ?? [];
    const entry: RegisteredPluginSlotItem = { ...registration, pluginId };
    const filtered = bucket.filter((item) => !(item.slot === entry.slot && item.id === entry.id));
    filtered.push(entry);
    this.slotsByPlugin.set(pluginId, filtered);
    this.bump();

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const current = this.slotsByPlugin.get(pluginId);
      if (!current) return;
      const next = current.filter((item) => item !== entry);
      if (next.length === 0) this.slotsByPlugin.delete(pluginId);
      else this.slotsByPlugin.set(pluginId, next);
      this.bump();
    };
  }

  registerCommand(pluginId: string, registration: PluginCommandRegistration): () => void {
    const bucket = this.commandsByPlugin.get(pluginId) ?? [];
    const entry: RegisteredPluginCommandItem = { ...registration, pluginId };
    const filtered = bucket.filter((item) => item.id !== entry.id);
    filtered.push(entry);
    this.commandsByPlugin.set(pluginId, filtered);
    this.bump();

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const current = this.commandsByPlugin.get(pluginId);
      if (!current) return;
      const next = current.filter((item) => item !== entry);
      if (next.length === 0) this.commandsByPlugin.delete(pluginId);
      else this.commandsByPlugin.set(pluginId, next);
      this.bump();
    };
  }

  unregisterPlugin(pluginId: string): void {
    const hadSlots = this.slotsByPlugin.delete(pluginId);
    const hadCommands = this.commandsByPlugin.delete(pluginId);
    if (hadSlots || hadCommands) {
      this.bump();
    }
  }

  getSlotItems(slotId: PluginSlotId): readonly RegisteredPluginSlotItem[] {
    const cached = this.slotCache.get(slotId);
    if (cached) return cached;

    const collected: RegisteredPluginSlotItem[] = [];
    for (const items of this.slotsByPlugin.values()) {
      for (const item of items) {
        if (item.slot === slotId) collected.push(item);
      }
    }
    if (collected.length === 0) {
      this.slotCache.set(slotId, EMPTY_SLOTS);
      return EMPTY_SLOTS;
    }
    collected.sort((a, b) => {
      const orderDiff = (a.order ?? 100) - (b.order ?? 100);
      if (orderDiff !== 0) return orderDiff;
      const pluginDiff = a.pluginId.localeCompare(b.pluginId);
      if (pluginDiff !== 0) return pluginDiff;
      return a.id.localeCompare(b.id);
    });
    const frozen = Object.freeze(collected);
    this.slotCache.set(slotId, frozen);
    return frozen;
  }

  getCommands(): readonly RegisteredPluginCommandItem[] {
    const collected: RegisteredPluginCommandItem[] = [];
    for (const items of this.commandsByPlugin.values()) {
      collected.push(...items);
    }
    return collected;
  }

  clearAll(): void {
    if (this.slotsByPlugin.size === 0 && this.commandsByPlugin.size === 0) return;
    this.slotsByPlugin.clear();
    this.commandsByPlugin.clear();
    this.bump();
  }

  private bump(): void {
    this.version += 1;
    this.slotCache.clear();
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        /* Isolate subscriber errors. */
      }
    }
  }
}

export const trustedPluginRegistry = new TrustedPluginContributionRegistry();
