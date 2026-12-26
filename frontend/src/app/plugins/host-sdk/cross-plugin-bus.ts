/**
 * @file 提供宿主托管的跨插件只读命令调用与事件订阅总线，彻底隔离插件间直接依赖。
 * @implementation 通过 qualifiedId（<pluginId>:<localId>）路由命令执行与事件派发，引入默认 internal 的 visibility（public | internal）与 callerPluginId/subscriberPluginId 权限校验；目标插件未安装、停用、未公开或命令未注册时确定性降级返回 { ok: false, reason: 'unavailable' }，并对事件订阅异常进行单点隔离。
 * @updated 2026-12-26T00:15:00-06:00
 */
import {
  matchesPluginActivationEvent,
  shouldActivatePluginEagerly,
  type InstalledExternalPlugin,
} from '@shared/plugins';
import type {
  PluginCommandExecuteResult,
  PluginCrossEventMeta,
  QualifiedPluginCommandSummary,
} from '@shared/plugins';
import {
  trustedPluginRegistry,
  type RegisteredPluginCommandItem,
  type TrustedPluginContributionRegistry,
} from './slot-registry';

const QUALIFIED_SEGMENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/u;

export type CrossPluginVisibility = 'public' | 'internal';

export interface ParsedQualifiedId {
  readonly pluginId: string;
  readonly localId: string;
}

export function parseQualifiedPluginId(qualifiedId: string): ParsedQualifiedId | null {
  const trimmed = qualifiedId.trim();
  const sep = trimmed.indexOf(':');
  if (sep <= 0 || sep === trimmed.length - 1) return null;
  if (trimmed.indexOf(':', sep + 1) !== -1) return null;
  const pluginId = trimmed.slice(0, sep);
  const localId = trimmed.slice(sep + 1);
  if (!QUALIFIED_SEGMENT_RE.test(pluginId) || !QUALIFIED_SEGMENT_RE.test(localId)) {
    return null;
  }
  return { pluginId, localId };
}

export type CrossPluginEventListener = (payload: unknown, meta: PluginCrossEventMeta) => void;

export interface CrossPluginCommandExecutionOptions {
  readonly registry?: TrustedPluginContributionRegistry;
  readonly callerPluginId?: string;
  readonly activateByEvent?: (event: string, pluginId: string) => Promise<boolean>;
  readonly isPluginDeferredCommand?: (pluginId: string, commandId: string) => boolean;
  readonly deferredCommands?: readonly QualifiedPluginCommandSummary[];
}

export interface CrossPluginEmitEventOptions {
  readonly visibility?: CrossPluginVisibility;
}

export interface CrossPluginOnEventOptions {
  readonly subscriberPluginId?: string;
}

interface EventSubscriberEntry {
  readonly listener: CrossPluginEventListener;
  readonly subscriberPluginId?: string;
}

const NOOP_DISPOSE = () => {};

export class PluginCommandUnavailableError extends Error {
  constructor(message = 'Plugin command is unavailable') {
    super(message);
    this.name = 'PluginCommandUnavailableError';
  }
}

function findRegisteredCommand(
  registry: TrustedPluginContributionRegistry,
  pluginId: string,
  commandId: string,
): RegisteredPluginCommandItem | undefined {
  return registry.getCommands().find((item) => item.pluginId === pluginId && item.id === commandId);
}

function readInlineVisibility(value: unknown): CrossPluginVisibility | undefined {
  if (typeof value !== 'object' || value === null || !('visibility' in value)) {
    return undefined;
  }
  const raw = (value as { visibility?: unknown }).visibility;
  return raw === 'public' || raw === 'internal' ? raw : undefined;
}

export class CrossPluginBus {
  private readonly eventListeners = new Map<string, Set<EventSubscriberEntry>>();
  private readonly commandVisibility = new Map<string, CrossPluginVisibility>();
  private readonly eventVisibility = new Map<string, CrossPluginVisibility>();

  setCommandVisibility(
    pluginId: string,
    commandId: string,
    visibility: CrossPluginVisibility,
  ): void {
    const normalized = `${pluginId}:${commandId}`;
    this.commandVisibility.set(normalized, visibility);
  }

  getCommandVisibility(pluginId: string, commandId: string): CrossPluginVisibility {
    return this.commandVisibility.get(`${pluginId}:${commandId}`) ?? 'internal';
  }

  setEventVisibility(pluginId: string, eventName: string, visibility: CrossPluginVisibility): void {
    const normalized = `${pluginId}:${eventName.trim()}`;
    this.eventVisibility.set(normalized, visibility);
  }

  getEventVisibility(pluginId: string, eventName: string): CrossPluginVisibility {
    return this.eventVisibility.get(`${pluginId}:${eventName.trim()}`) ?? 'internal';
  }

  clearPlugin(pluginId: string): void {
    const prefix = `${pluginId}:`;
    for (const key of [...this.commandVisibility.keys()]) {
      if (key.startsWith(prefix)) this.commandVisibility.delete(key);
    }
    for (const key of [...this.eventVisibility.keys()]) {
      if (key.startsWith(prefix)) this.eventVisibility.delete(key);
    }
    for (const [eventKey, bucket] of [...this.eventListeners.entries()]) {
      for (const entry of [...bucket]) {
        if (entry.subscriberPluginId === pluginId) {
          bucket.delete(entry);
        }
      }
      if (bucket.size === 0) {
        this.eventListeners.delete(eventKey);
      }
    }
  }

  private canCallerAccessCommand(
    targetPluginId: string,
    commandId: string,
    callerPluginId: string | undefined,
    command?: RegisteredPluginCommandItem,
  ): boolean {
    if (!callerPluginId || callerPluginId === targetPluginId) {
      return true;
    }
    const visibility =
      readInlineVisibility(command) ?? this.getCommandVisibility(targetPluginId, commandId);
    return visibility === 'public';
  }

  async executeCommand<TResult = unknown>(
    qualifiedId: string,
    args?: unknown,
    options?: CrossPluginCommandExecutionOptions,
  ): Promise<PluginCommandExecuteResult<TResult>> {
    const parsed = parseQualifiedPluginId(qualifiedId);
    if (!parsed) {
      return {
        ok: false,
        reason: 'invalid-id',
        message: `Invalid qualified command id "${qualifiedId}". Expected "<pluginId>:<commandId>".`,
      };
    }

    const registry = options?.registry ?? trustedPluginRegistry;
    let command = findRegisteredCommand(registry, parsed.pluginId, parsed.localId);

    if (
      command &&
      !this.canCallerAccessCommand(
        parsed.pluginId,
        parsed.localId,
        options?.callerPluginId,
        command,
      )
    ) {
      return { ok: false, reason: 'unavailable' };
    }

    if (!command && options?.activateByEvent) {
      if (
        options.callerPluginId &&
        options.callerPluginId !== parsed.pluginId &&
        this.getCommandVisibility(parsed.pluginId, parsed.localId) !== 'public'
      ) {
        return { ok: false, reason: 'unavailable' };
      }
      try {
        const activated = await options.activateByEvent(
          `onCommand:${parsed.localId}`,
          parsed.pluginId,
        );
        if (activated) {
          command = findRegisteredCommand(registry, parsed.pluginId, parsed.localId);
        }
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
    }

    if (
      !command ||
      !this.canCallerAccessCommand(
        parsed.pluginId,
        parsed.localId,
        options?.callerPluginId,
        command,
      )
    ) {
      return { ok: false, reason: 'unavailable' };
    }

    try {
      const data = (await command.run(args)) as TResult;
      return { ok: true, data };
    } catch (error) {
      if (error instanceof PluginCommandUnavailableError) {
        return { ok: false, reason: 'unavailable' };
      }
      const message = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        reason: 'execution-error',
        message,
      };
    }
  }

  isCommandAvailable(
    qualifiedId: string,
    options?: Pick<
      CrossPluginCommandExecutionOptions,
      'registry' | 'callerPluginId' | 'isPluginDeferredCommand'
    >,
  ): boolean {
    const parsed = parseQualifiedPluginId(qualifiedId);
    if (!parsed) return false;
    const registry = options?.registry ?? trustedPluginRegistry;
    const registered = findRegisteredCommand(registry, parsed.pluginId, parsed.localId);
    if (registered) {
      return this.canCallerAccessCommand(
        parsed.pluginId,
        parsed.localId,
        options?.callerPluginId,
        registered,
      );
    }
    if (options?.isPluginDeferredCommand?.(parsed.pluginId, parsed.localId)) {
      return this.canCallerAccessCommand(parsed.pluginId, parsed.localId, options.callerPluginId);
    }
    return false;
  }

  listAvailableCommands(
    options?: Pick<
      CrossPluginCommandExecutionOptions,
      'registry' | 'callerPluginId' | 'deferredCommands'
    >,
  ): readonly QualifiedPluginCommandSummary[] {
    const registry = options?.registry ?? trustedPluginRegistry;
    const byId = new Map<string, QualifiedPluginCommandSummary>();

    for (const cmd of registry.getCommands()) {
      if (!this.canCallerAccessCommand(cmd.pluginId, cmd.id, options?.callerPluginId, cmd)) {
        continue;
      }
      const qualifiedId = `${cmd.pluginId}:${cmd.id}`;
      byId.set(
        qualifiedId,
        Object.freeze({
          qualifiedId,
          pluginId: cmd.pluginId,
          commandId: cmd.id,
          title: cmd.title,
          ...(cmd.shortcut ? { shortcut: cmd.shortcut } : {}),
          ...(cmd.when ? { when: cmd.when } : {}),
        }),
      );
    }

    if (options?.deferredCommands) {
      for (const deferred of options.deferredCommands) {
        if (byId.has(deferred.qualifiedId)) continue;
        if (
          !this.canCallerAccessCommand(
            deferred.pluginId,
            deferred.commandId,
            options.callerPluginId,
          )
        ) {
          continue;
        }
        byId.set(deferred.qualifiedId, Object.freeze({ ...deferred }));
      }
    }

    const items = [...byId.values()];
    items.sort((a, b) => a.qualifiedId.localeCompare(b.qualifiedId));
    return Object.freeze(items);
  }

  emitEvent(
    sourcePluginId: string,
    eventName: string,
    payload?: unknown,
    options?: CrossPluginEmitEventOptions,
  ): void {
    const trimmedEvent = eventName.trim();
    if (!QUALIFIED_SEGMENT_RE.test(sourcePluginId) || !QUALIFIED_SEGMENT_RE.test(trimmedEvent)) {
      return;
    }
    const qualifiedEvent = `${sourcePluginId}:${trimmedEvent}`;
    const listeners = this.eventListeners.get(qualifiedEvent);
    if (!listeners || listeners.size === 0) return;
    const visibility = options?.visibility ?? this.getEventVisibility(sourcePluginId, trimmedEvent);
    const meta: PluginCrossEventMeta = Object.freeze({
      sourcePluginId,
      event: trimmedEvent,
      qualifiedEvent,
    });
    for (const entry of [...listeners]) {
      if (
        entry.subscriberPluginId &&
        entry.subscriberPluginId !== sourcePluginId &&
        visibility !== 'public'
      ) {
        continue;
      }
      try {
        entry.listener(payload, meta);
      } catch {
        /* Isolate subscriber errors from emitter and peer plugins. */
      }
    }
  }

  onEvent(
    qualifiedEvent: string,
    listener: CrossPluginEventListener,
    options?: CrossPluginOnEventOptions,
  ): () => void {
    const parsed = parseQualifiedPluginId(qualifiedEvent);
    if (!parsed) return NOOP_DISPOSE;
    const normalized = `${parsed.pluginId}:${parsed.localId}`;
    let bucket = this.eventListeners.get(normalized);
    if (!bucket) {
      bucket = new Set();
      this.eventListeners.set(normalized, bucket);
    }
    const entry: EventSubscriberEntry = {
      listener,
      ...(options?.subscriberPluginId ? { subscriberPluginId: options.subscriberPluginId } : {}),
    };
    bucket.add(entry);

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const current = this.eventListeners.get(normalized);
      if (!current) return;
      current.delete(entry);
      if (current.size === 0) {
        this.eventListeners.delete(normalized);
      }
    };
  }

  clearAll(): void {
    this.eventListeners.clear();
    this.commandVisibility.clear();
    this.eventVisibility.clear();
  }
}

export const crossPluginBus = new CrossPluginBus();

export function resolveDeferredCommandActivationEvent(
  plugin: InstalledExternalPlugin,
  commandId: string,
): string | null {
  const events = plugin.manifest.activationEvents;
  if (shouldActivatePluginEagerly(events)) return null;
  const cmdEvent = `onCommand:${commandId}`;
  if (matchesPluginActivationEvent(events, cmdEvent)) return cmdEvent;
  return events?.find((ev) => ev === '*' || ev.startsWith('onSlot:')) ?? null;
}

export function getDeferredCommandsForPlugin(
  plugin: InstalledExternalPlugin,
  isActive: boolean,
): readonly NonNullable<InstalledExternalPlugin['manifest']['contributes']['commands']>[number][] {
  if (isActive || shouldActivatePluginEagerly(plugin.manifest.activationEvents)) return [];
  const contributed = plugin.manifest.contributes.commands;
  if (!contributed?.length) return [];
  return contributed.filter(
    (cmd) => resolveDeferredCommandActivationEvent(plugin, cmd.id) !== null,
  );
}

export function collectDeferredCommandSummaries(
  desiredPlugins: Iterable<InstalledExternalPlugin>,
  activePluginIds: ReadonlySet<string>,
): readonly QualifiedPluginCommandSummary[] {
  const summaries: QualifiedPluginCommandSummary[] = [];
  for (const plugin of desiredPlugins) {
    for (const cmd of getDeferredCommandsForPlugin(plugin, activePluginIds.has(plugin.id))) {
      summaries.push({
        qualifiedId: `${plugin.id}:${cmd.id}`,
        pluginId: plugin.id,
        commandId: cmd.id,
        title: cmd.title,
        ...(cmd.shortcut ? { shortcut: cmd.shortcut } : {}),
        ...(cmd.when ? { when: cmd.when } : {}),
      });
    }
  }
  return summaries;
}
