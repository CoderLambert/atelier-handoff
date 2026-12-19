/**
 * @file 维护 Tier 2 受信宿主插件注册的 UI Slot、Command 与活跃项目上下文注册表。
 * @implementation 提供按职责分离（Slot / Command / 活跃项目）的版本缓存快照供 useSyncExternalStore 零抖动订阅，避免项目切换或命令注册误清空 Slot 缓存，并支持按 pluginId 确定性卸载全部贡献点。
 * @updated 2026-12-19T20:58:00+08:00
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
const EMPTY_COMMANDS: readonly RegisteredPluginCommandItem[] = Object.freeze([]);

export class TrustedPluginContributionRegistry {
  private readonly slotsByPlugin = new Map<string, RegisteredPluginSlotItem[]>();
  private readonly commandsByPlugin = new Map<string, RegisteredPluginCommandItem[]>();
  private readonly listeners = new Set<() => void>();
  private readonly slotListeners = new Set<() => void>();
  private readonly commandListeners = new Set<() => void>();
  private readonly projectStoreListeners = new Set<() => void>();
  private readonly projectListeners = new Set<(projectId: string | null) => void>();
  private readonly slotCache = new Map<PluginSlotId, readonly RegisteredPluginSlotItem[]>();
  private commandsCache: readonly RegisteredPluginCommandItem[] | null = null;
  private activeProjectId: string | null = null;
  private version = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  subscribeSlots = (listener: () => void): (() => void) => {
    this.slotListeners.add(listener);
    return () => {
      this.slotListeners.delete(listener);
    };
  };

  subscribeCommands = (listener: () => void): (() => void) => {
    this.commandListeners.add(listener);
    return () => {
      this.commandListeners.delete(listener);
    };
  };

  subscribeActiveProject = (listener: () => void): (() => void) => {
    this.projectStoreListeners.add(listener);
    return () => {
      this.projectStoreListeners.delete(listener);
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
    this.notifyProjectChange();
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
    this.bumpSlots();

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const current = this.slotsByPlugin.get(pluginId);
      if (!current) return;
      const next = current.filter((item) => item !== entry);
      if (next.length === 0) this.slotsByPlugin.delete(pluginId);
      else this.slotsByPlugin.set(pluginId, next);
      this.bumpSlots();
    };
  }

  registerCommand(pluginId: string, registration: PluginCommandRegistration): () => void {
    const bucket = this.commandsByPlugin.get(pluginId) ?? [];
    const entry: RegisteredPluginCommandItem = { ...registration, pluginId };
    const filtered = bucket.filter((item) => item.id !== entry.id);
    filtered.push(entry);
    this.commandsByPlugin.set(pluginId, filtered);
    this.bumpCommands();

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const current = this.commandsByPlugin.get(pluginId);
      if (!current) return;
      const next = current.filter((item) => item !== entry);
      if (next.length === 0) this.commandsByPlugin.delete(pluginId);
      else this.commandsByPlugin.set(pluginId, next);
      this.bumpCommands();
    };
  }

  unregisterPlugin(pluginId: string): void {
    const hadSlots = this.slotsByPlugin.delete(pluginId);
    const hadCommands = this.commandsByPlugin.delete(pluginId);
    if (hadSlots) this.slotCache.clear();
    if (hadCommands) this.commandsCache = null;
    if (hadSlots || hadCommands) {
      this.version += 1;
      if (hadSlots) this.notifySet(this.slotListeners);
      if (hadCommands) this.notifySet(this.commandListeners);
      this.notifySet(this.listeners);
    }
  }

  getSlotItems = (slotId: PluginSlotId): readonly RegisteredPluginSlotItem[] => {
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
  };

  getCommands = (): readonly RegisteredPluginCommandItem[] => {
    if (this.commandsCache) return this.commandsCache;
    const collected: RegisteredPluginCommandItem[] = [];
    for (const items of this.commandsByPlugin.values()) {
      collected.push(...items);
    }
    if (collected.length === 0) {
      this.commandsCache = EMPTY_COMMANDS;
      return EMPTY_COMMANDS;
    }
    const frozen = Object.freeze(collected);
    this.commandsCache = frozen;
    return frozen;
  };

  clearAll(): void {
    const hadSlots = this.slotsByPlugin.size > 0;
    const hadCommands = this.commandsByPlugin.size > 0;
    if (!hadSlots && !hadCommands) return;
    this.slotsByPlugin.clear();
    this.commandsByPlugin.clear();
    if (hadSlots) this.slotCache.clear();
    if (hadCommands) this.commandsCache = null;
    this.version += 1;
    if (hadSlots) this.notifySet(this.slotListeners);
    if (hadCommands) this.notifySet(this.commandListeners);
    this.notifySet(this.listeners);
  }

  private bumpSlots(): void {
    this.version += 1;
    this.slotCache.clear();
    this.notifySet(this.slotListeners);
    this.notifySet(this.listeners);
  }

  private bumpCommands(): void {
    this.version += 1;
    this.commandsCache = null;
    this.notifySet(this.commandListeners);
    this.notifySet(this.listeners);
  }

  private notifyProjectChange(): void {
    this.version += 1;
    this.notifySet(this.projectStoreListeners);
    this.notifySet(this.listeners);
  }

  private notifySet(target: ReadonlySet<() => void>): void {
    for (const listener of [...target]) {
      try {
        listener();
      } catch {
        /* Isolate subscriber errors. */
      }
    }
  }
}

export const trustedPluginRegistry = new TrustedPluginContributionRegistry();
