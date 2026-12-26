/**
 * @file 跨插件总线的限定符解析、延迟激活命令收集与错误类型辅助模块。
 * @implementation 提供 qualifiedId 解析、错误类及未激活插件命令摘要采集纯函数。
 * @updated 2026-12-26T06:53:00-08:00
 */
import {
  matchesPluginActivationEvent,
  shouldActivatePluginEagerly,
  type InstalledExternalPlugin,
  type PluginCrossEventMeta,
  type QualifiedPluginCommandSummary,
} from '@shared/plugins';
import type {
  RegisteredPluginCommandItem,
  TrustedPluginContributionRegistry,
} from './slot-registry';

export const QUALIFIED_SEGMENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/u;

export type CrossPluginVisibility = 'public' | 'internal';

export interface ParsedQualifiedId {
  readonly pluginId: string;
  readonly localId: string;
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

export class PluginCommandUnavailableError extends Error {
  constructor(message = 'Plugin command is unavailable') {
    super(message);
    this.name = 'PluginCommandUnavailableError';
  }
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

export function findRegisteredCommand(
  registry: TrustedPluginContributionRegistry,
  pluginId: string,
  commandId: string,
): RegisteredPluginCommandItem | undefined {
  return registry.getCommands().find((item) => item.pluginId === pluginId && item.id === commandId);
}

export function readInlineVisibility(value: unknown): CrossPluginVisibility | undefined {
  if (typeof value !== 'object' || value === null || !('visibility' in value)) {
    return undefined;
  }
  const raw = (value as { visibility?: unknown }).visibility;
  return raw === 'public' || raw === 'internal' ? raw : undefined;
}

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
