/**
 * @file 定义工作台插件系统的跨端纯序列化清单契约、挂载点贡献结构与正交状态模型。
 * @implementation 零 UI/Node/Electron 导入，统一建模内置源码插件（core/builtin）与外部独立安装插件（Tier 1 沙箱与 Tier 2 受信宿主）的共享声明字段。
 * @updated 2027-01-01T03:05:03+08:00
 */
import type { PluginEditorExtensionContribution } from '../editor-extensions/contributions.js';
import type { UiMessageKey, WorkbenchPanelId } from '../actions/types.js';

export const pluginTiers = ['core', 'builtin', 'external'] as const;
export type PluginTier = (typeof pluginTiers)[number];

export const pluginTrustLevels = ['sandboxed', 'trusted-host'] as const;
export type PluginTrustLevel = (typeof pluginTrustLevels)[number];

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

export const sandboxedPluginPermissions = [
  'storage',
  'mcp-tools',
  'backend-worker',
  'network',
] as const;
export type SandboxedPluginPermission = (typeof sandboxedPluginPermissions)[number];

export const trustedHostOnlyPermissions = [
  'workspace-fs:read',
  'workspace-fs:write',
  'git:read',
  'git:write',
  'credentials',
  'workspace-events',
  'terminal',
] as const;
export type TrustedHostOnlyPermission = (typeof trustedHostOnlyPermissions)[number];

export const externalPluginPermissions = [
  ...sandboxedPluginPermissions,
  ...trustedHostOnlyPermissions,
] as const;
export type ExternalPluginPermission = (typeof externalPluginPermissions)[number];

export const TRUSTED_HOST_ONLY_PERMISSION_SET: ReadonlySet<ExternalPluginPermission> = new Set(
  trustedHostOnlyPermissions,
);

export const pluginSlotIds = [
  'composer-toolbar',
  'status-bar',
  'sidebar-section',
  'bottom-drawer',
  'terminal-toolbar',
  'terminal-sidebar',
  'session-topbar',
  'ide-sidebar',
  'ide-main',
  'ide-bottom-panel',
  'ide-header-actions',
] as const;
export type PluginSlotId = (typeof pluginSlotIds)[number];

export const pluginAgentHookNames = [
  'beforePromptAssemble',
  'beforeToolCall',
  'afterToolCall',
  'onRunCompleted',
] as const;
export type PluginAgentHookName = (typeof pluginAgentHookNames)[number];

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
  'webhook',
  'code-2',
  'search',
  'git-branch',
  'panel-bottom',
  'blocks',
] as const;
export type PluginIconName = (typeof pluginIconNames)[number];

export const pluginMcpToolGroups = [
  'browser',
  'tickets',
  'schedules',
  'terminal',
  'ui-actions',
] as const;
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
  /** 可选：导航栏 KeyTips 偏好单键（单字符 a-z / 0-9），冲突时自动回退分配 */
  readonly quickKey?: string;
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

export const pluginToolAccessLevels = ['read', 'approval'] as const;
export type PluginToolAccess = (typeof pluginToolAccessLevels)[number];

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
  readonly mcpOnly?: true;
  readonly name: string;
  readonly description: string;
  readonly method: string;
  readonly access?: PluginToolAccess;
  readonly parameters?: Readonly<Record<string, PluginWorkerToolParamSpec>>;
}

export const pluginSurfaceHostGroups = ['ide-main'] as const;
export type PluginSurfaceHostGroup = (typeof pluginSurfaceHostGroups)[number];

export interface PluginSurfaceContribution {
  readonly id: string;
  readonly title: string;
  readonly icon?: PluginIconName;
  readonly singleton?: boolean;
  readonly supportsSplit?: boolean;
  readonly placement?: 'dock' | 'route';
  readonly hostGroup?: PluginSurfaceHostGroup;
}

export interface PluginSlotContribution {
  readonly slot: PluginSlotId;
  readonly id: string;
  readonly title?: string;
  readonly label?: string;
  readonly icon?: PluginIconName;
  readonly order?: number;
  readonly keepAlive?: boolean;
  readonly projectScoped?: boolean;
}

export interface PluginCommandContribution {
  readonly id: string;
  readonly title: string;
  readonly shortcut?: string;
  readonly when?: string;
}

export interface PluginSlashCommandContribution {
  readonly name: string;
  readonly description: string;
  readonly mode: 'prompt' | 'worker';
  readonly method?: string;
  readonly promptTemplate?: string;
}

export interface PluginAgentHookContribution {
  readonly hook: PluginAgentHookName;
  readonly method: string;
  readonly policy?: 'fail-open' | 'fail-closed';
}

export interface PluginContributes {
  readonly rail?: PluginRailContribution;
  readonly views?: readonly PluginViewContribution[];
  readonly panels?: readonly PluginPanelContribution[];
  readonly mcpToolGroups?: readonly PluginMcpToolGroup[];
  readonly storageTools?: readonly PluginStorageToolContribution[];
  readonly workerTools?: readonly PluginWorkerToolContribution[];
  readonly surfaces?: readonly PluginSurfaceContribution[];
  readonly slots?: readonly PluginSlotContribution[];
  readonly commands?: readonly PluginCommandContribution[];
  readonly slashCommands?: readonly PluginSlashCommandContribution[];
  readonly agentHooks?: readonly PluginAgentHookContribution[];
  readonly editorExtensions?: readonly PluginEditorExtensionContribution[];
}

export interface PluginManifest {
  readonly id: string;
  readonly tier: PluginTier;
  readonly trustLevel?: PluginTrustLevel;
  readonly version: string;
  readonly apiVersion: 1;
  readonly engines?: { readonly atelier: string };
  readonly activationEvents?: readonly string[];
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
