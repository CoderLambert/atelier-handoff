/**
 * @file 定义工作台插件系统的跨端纯序列化清单契约、挂载点贡献结构与正交状态模型。
 * @implementation 零 UI/Node/Electron 导入，统一建模内置源码插件（core/builtin）与外部独立安装插件（external）的共享声明字段。
 * @updated 2026-12-17T23:59:00+08:00
 */
import type { UiMessageKey, WorkbenchPanelId } from '../actions/types.js';

export const pluginTiers = ['core', 'builtin', 'external'] as const;
export type PluginTier = (typeof pluginTiers)[number];

export const activityBarGroups = ['workspace', 'tools', 'manage'] as const;
export type ActivityBarGroup = (typeof activityBarGroups)[number];

export const executionHosts = ['ui', 'runtime', 'desktop'] as const;
export type ExecutionHost = (typeof executionHosts)[number];

export const pluginCapabilities = [
  'local-git',
  'desktop-host',
  'pty-terminal',
  'native-browser',
  'side-chat',
] as const;
export type PluginCapability = (typeof pluginCapabilities)[number];

export const pluginAvailabilities = ['available', 'degraded', 'unavailable'] as const;
export type PluginAvailability = (typeof pluginAvailabilities)[number];

export const pluginLifecycles = ['disabled', 'idle', 'active'] as const;
export type PluginLifecycle = (typeof pluginLifecycles)[number];

export const externalPluginPermissions = [
  'storage',
  'mcp-tools',
  'backend-worker',
  'network',
] as const;
export type ExternalPluginPermission = (typeof externalPluginPermissions)[number];

export const pluginIconNames = [
  'messages-square',
  'kanban-square',
  'folder-git-2',
  'terminal-square',
  'globe',
  'puzzle',
  'bot',
  'clock',
  'clipboard-list',
  'sparkles',
  'layers',
  'box',
  'check-square',
  'file-text',
  'wrench',
] as const;
export type PluginIconName = (typeof pluginIconNames)[number];

export const pluginMcpToolGroups = ['browser', 'tickets', 'schedules', 'ui-actions'] as const;
export type PluginMcpToolGroup = (typeof pluginMcpToolGroups)[number];

export const pluginStorageOperations = ['list', 'get', 'upsert', 'delete'] as const;
export type PluginStorageOperation = (typeof pluginStorageOperations)[number];

export const builtinPluginIds = [
  'atelier.chat',
  'atelier.tickets',
  'atelier.git',
  'atelier.terminal',
  'atelier.browser',
  'atelier.extensions',
  'atelier.agents',
  'atelier.schedules',
  'atelier.side-chat',
  'atelier.plan',
] as const;
export type BuiltinPluginId = (typeof builtinPluginIds)[number];

export interface PluginRailContribution {
  readonly group: ActivityBarGroup;
  readonly order: number;
  readonly icon: PluginIconName;
  readonly labelKey?: UiMessageKey;
  readonly label?: string;
  readonly badgeKind?: 'tickets-attention';
}

export interface PluginViewContribution {
  readonly id: string;
  readonly path: string;
  readonly keepAlive?: boolean;
}

export interface PluginPanelContribution {
  readonly panelId: WorkbenchPanelId | string;
  readonly scope: 'workspace' | 'session';
  readonly routeSection?: 'browser' | 'terminal' | 'side-chat';
}

export interface PluginStorageToolContribution {
  readonly name: string;
  readonly description: string;
  readonly collection: string;
  readonly operations: readonly PluginStorageOperation[];
  readonly itemSchema?: Readonly<Record<string, unknown>>;
}

export const pluginWorkerToolParamTypes = [
  'string',
  'number',
  'boolean',
  'object',
  'array',
] as const;
export type PluginWorkerToolParamType = (typeof pluginWorkerToolParamTypes)[number];

export interface PluginWorkerToolParamSpec {
  readonly type: PluginWorkerToolParamType;
  readonly description?: string;
  readonly required?: boolean;
  readonly enum?: readonly string[];
}

export interface PluginWorkerToolContribution {
  readonly name: string;
  readonly description: string;
  readonly method: string;
  readonly parameters?: Readonly<Record<string, PluginWorkerToolParamSpec>>;
}

export interface PluginContributes {
  readonly rail?: PluginRailContribution;
  readonly views?: readonly PluginViewContribution[];
  readonly panels?: readonly PluginPanelContribution[];
  readonly mcpToolGroups?: readonly PluginMcpToolGroup[];
  readonly storageTools?: readonly PluginStorageToolContribution[];
  readonly workerTools?: readonly PluginWorkerToolContribution[];
}

export interface PluginManifest {
  readonly id: string;
  readonly tier: PluginTier;
  readonly version: string;
  readonly apiVersion: 1;
  readonly titleKey?: UiMessageKey;
  readonly descriptionKey?: UiMessageKey;
  readonly title?: string;
  readonly description?: string;
  readonly icon: PluginIconName;
  readonly toggleable: boolean;
  readonly defaultEnabled: boolean;
  readonly executionHosts: readonly ExecutionHost[];
  readonly requires?: readonly PluginCapability[];
  readonly degradedWithout?: readonly PluginCapability[];
  readonly permissions?: readonly ExternalPluginPermission[];
  readonly contributes: PluginContributes;
}

export interface PluginEnvironmentSnapshot {
  readonly isDesktopHost: boolean;
  readonly supportsNativeBrowser: boolean;
  readonly supportsPtyTerminal: boolean;
  readonly supportsLocalGit: boolean;
  readonly supportsSideChat: boolean;
}

export interface PluginAvailabilityResult {
  readonly availability: PluginAvailability;
  readonly missingCapability?: PluginCapability;
}
