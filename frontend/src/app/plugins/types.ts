/**
 * @file 定义前端工作台插件宿主类型、内置懒加载适配器与左侧插件栏分组视图模型。
 * @implementation 将纯序列化 PluginManifest 与前端按需组件加载器解耦，暴露 availability × lifecycle 正交派生状态。
 * @updated 2026-12-20T19:24:00-08:00
 */
import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';
import type {
  ActivityBarGroup,
  BuiltinPluginId,
  InstalledExternalPlugin,
  PluginAvailability,
  PluginCapability,
  PluginEnvironmentSnapshot,
  PluginLifecycle,
  PluginManifest,
} from '@shared/plugins';
import type { TrustedPluginContributionRegistry } from './host-sdk/slot-registry';

export interface PluginCustomViewProps {
  readonly pluginId: string;
  readonly activeProjectId?: string;
  readonly activeSessionId?: string;
}

export interface BuiltinPluginSlotBridgeContext {
  readonly environment: PluginEnvironmentSnapshot;
  readonly registry: TrustedPluginContributionRegistry;
  readonly terminalTabLabel: string;
}

export interface BuiltinPluginAdapter {
  readonly id: BuiltinPluginId;
  readonly loadView?: () => Promise<{ default: ComponentType<PluginCustomViewProps> }>;
  readonly registerSlots?: (ctx: BuiltinPluginSlotBridgeContext) => () => void;
  readonly onClientDisabled?: (scope: { projectId?: string }) => void;
}

export interface ResolvedWorkbenchPlugin {
  readonly manifest: PluginManifest;
  readonly installed?: InstalledExternalPlugin;
  readonly enabled: boolean;
  readonly globalEnabled: boolean;
  readonly projectOverride?: boolean;
  readonly availability: PluginAvailability;
  readonly missingCapability?: PluginCapability;
  readonly lifecycle: PluginLifecycle;
}

export interface ActivityRailPluginEntry {
  readonly pluginId: string;
  readonly group: ActivityBarGroup;
  readonly order: number;
  readonly kind: 'main-view' | 'right-panel' | 'plugin-surface';
  readonly Icon: LucideIcon;
  readonly labelKey?: string;
  readonly label?: string;
  readonly viewId?: string;
  readonly viewPath?: string;
  readonly panelId?: string;
  readonly panelScope?: 'workspace' | 'session';
  readonly surfaceId?: string;
  readonly surfaceTitle?: string;
  readonly badgeKind?: 'tickets-attention';
  readonly quickKey?: string;
  readonly availability: PluginAvailability;
  readonly missingCapability?: PluginCapability;
}

export interface ActivityRailPluginGroups {
  readonly workspace: readonly ActivityRailPluginEntry[];
  readonly tools: readonly ActivityRailPluginEntry[];
  readonly manage: readonly ActivityRailPluginEntry[];
}
