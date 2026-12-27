/**
 * @file 声明受信功能面板的公共接入合同。
 * @implementation 分离可序列化描述（含可选子视图清单）、ID 化实例和静态组件加载；资源由 feature 自行持有，不提供动态代码执行能力。
 * @updated 2026-12-26T01:23:00-06:00
 */
import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { ActionIconName, QuickActionGroup, WorkbenchPanelId } from '@shared/actions';
import type { BuiltinPluginId } from '@shared/plugins';
import type { resources } from '@shared/i18n';

export const BUILTIN_PANEL_IDS = {
  plan: 'atelier.plan',
  browser: 'atelier.browser',
  git: 'atelier.git',
  terminal: 'atelier.terminal',
  sideChat: 'atelier.side-chat',
  schedule: 'atelier.schedule',
} as const satisfies Record<string, WorkbenchPanelId>;

export const HOST_PLUGIN_IDS = {
  plan: 'atelier.plan',
  browser: 'atelier.browser',
  git: 'atelier.git',
  terminal: 'atelier.terminal',
  sideChat: 'atelier.side-chat',
  schedules: 'atelier.schedules',
  tickets: 'atelier.tickets',
} as const satisfies Record<string, BuiltinPluginId>;

type UiResources = typeof resources.en;
export type PanelTitleKey = {
  [Ns in keyof UiResources]: `${Ns & string}:${keyof UiResources[Ns] & string}`;
}[keyof UiResources];
export type ProjectPanelTarget = { scope: 'project'; projectId: string };
export type SessionPanelTarget = { scope: 'session'; projectId: string; sessionId: string };
export type WorkspacePanelTarget = { scope: 'workspace' };
export type PanelTarget = ProjectPanelTarget | SessionPanelTarget | WorkspacePanelTarget;

export interface PanelSubViewManifest<Tab extends string = string> {
  id: Tab;
  titleKey: PanelTitleKey;
  icon: ActionIconName;
  order?: number;
}

export interface PanelManifest {
  apiVersion: 1;
  id: string;
  titleKey: PanelTitleKey;
  scope: PanelTarget['scope'];
  slot: 'right';
  pluginId?: string;
  /** Short built-in rail/view alias key (e.g. 'git', 'side-chat') for registry lookup. */
  railKey?: string;
  /** Optional bottom-panel key used by workbench navigation for this panel. */
  bottomPanelKey?: string;
  requiresOpenedProject?: boolean;
  quickActionGroup?: QuickActionGroup;
  quickActionOrder?: number;
  views?: readonly PanelSubViewManifest[];
}
export interface PanelInstance<
  Id extends string = string,
  Target extends PanelTarget = PanelTarget,
> {
  instanceId: string;
  panelId: Id;
  target: Target;
}
export interface PanelLayoutActions {
  expanded: boolean;
  expandable: boolean;
  onRequestHide(): void;
  onRequestExpand(): void;
}
export interface PanelViewProps<
  Instance extends PanelInstance = PanelInstance,
> extends PanelLayoutActions {
  instance: Instance;
  visible: boolean;
}
export interface PanelDefinition<Props extends PanelViewProps> {
  manifest: PanelManifest & {
    id: Props['instance']['panelId'];
    scope: Props['instance']['target']['scope'];
  };
  icon: LucideIcon;
  load(): Promise<{ default: ComponentType<Props> }>;
}
