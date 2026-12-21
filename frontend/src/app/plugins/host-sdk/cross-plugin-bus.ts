/**
 * @file 提供宿主托管的跨插件只读命令调用与事件订阅总线，彻底隔离插件间直接依赖。
 * @implementation 通过 qualifiedId（<pluginId>:<localId>）路由命令执行与事件派发；目标插件未安装、停用或命令未注册时确定性降级返回 { ok: false, reason: 'unavailable' }，并对事件订阅异常进行单点隔离。
 * @updated 2026-12-20T19:22:00-08:00
 */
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
  readonly activateByEvent?: (event: string, pluginId: string) => Promise<boolean>;
  readonly isPluginDeferredCommand?: (pluginId: string, commandId: string) => boolean;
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

export class CrossPluginBus {
  private readonly eventListeners = new Map<string, Set<CrossPluginEventListener>>();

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

    if (!command && options?.activateByEvent) {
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

    if (!command) {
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
    options?: Pick<CrossPluginCommandExecutionOptions, 'registry' | 'isPluginDeferredCommand'>,
  ): boolean {
    const parsed = parseQualifiedPluginId(qualifiedId);
    if (!parsed) return false;
    const registry = options?.registry ?? trustedPluginRegistry;
    if (findRegisteredCommand(registry, parsed.pluginId, parsed.localId)) {
      return true;
    }
    if (options?.isPluginDeferredCommand) {
      return options.isPluginDeferredCommand(parsed.pluginId, parsed.localId);
    }
    return false;
  }

  listAvailableCommands(
    options?: Pick<CrossPluginCommandExecutionOptions, 'registry'>,
  ): readonly QualifiedPluginCommandSummary[] {
    const registry = options?.registry ?? trustedPluginRegistry;
    const items = registry.getCommands().map<QualifiedPluginCommandSummary>((cmd) =>
      Object.freeze({
        qualifiedId: `${cmd.pluginId}:${cmd.id}`,
        pluginId: cmd.pluginId,
        commandId: cmd.id,
        title: cmd.title,
        ...(cmd.shortcut ? { shortcut: cmd.shortcut } : {}),
        ...(cmd.when ? { when: cmd.when } : {}),
      }),
    );
    items.sort((a, b) => a.qualifiedId.localeCompare(b.qualifiedId));
    return Object.freeze(items);
  }

  emitEvent(sourcePluginId: string, eventName: string, payload?: unknown): void {
    const trimmedEvent = eventName.trim();
    if (!QUALIFIED_SEGMENT_RE.test(sourcePluginId) || !QUALIFIED_SEGMENT_RE.test(trimmedEvent)) {
      return;
    }
    const qualifiedEvent = `${sourcePluginId}:${trimmedEvent}`;
    const listeners = this.eventListeners.get(qualifiedEvent);
    if (!listeners || listeners.size === 0) return;
    const meta: PluginCrossEventMeta = Object.freeze({
      sourcePluginId,
      event: trimmedEvent,
      qualifiedEvent,
    });
    for (const listener of [...listeners]) {
      try {
        listener(payload, meta);
      } catch {
        /* Isolate subscriber errors from emitter and peer plugins. */
      }
    }
  }

  onEvent(qualifiedEvent: string, listener: CrossPluginEventListener): () => void {
    const parsed = parseQualifiedPluginId(qualifiedEvent);
    if (!parsed) return NOOP_DISPOSE;
    const normalized = `${parsed.pluginId}:${parsed.localId}`;
    let bucket = this.eventListeners.get(normalized);
    if (!bucket) {
      bucket = new Set();
      this.eventListeners.set(normalized, bucket);
    }
    bucket.add(listener);

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const current = this.eventListeners.get(normalized);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.eventListeners.delete(normalized);
      }
    };
  }

  clearAll(): void {
    this.eventListeners.clear();
  }
}

export const crossPluginBus = new CrossPluginBus();
