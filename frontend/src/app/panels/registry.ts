/**
 * @file 注册随应用编译的受信功能面板。
 * @implementation 静态定义分离面板元数据（含单源子视图清单）和组件加载，不执行注册副作用或加载外部代码。
 * @updated 2026-12-03T21:18:00+08:00
 */
import {
  ClipboardList,
  Clock,
  GitBranch,
  Globe,
  MessagesSquare,
  TerminalSquare,
} from 'lucide-react';
import type { WorkbenchPanelId } from '@shared/actions';
import type { BuiltinPluginId } from '@shared/plugins';
import type { PanelDefinition, PanelManifest } from '@/panel-sdk';
import type { TerminalPanelProps } from '@features/terminal';
import type { GitPanelProps } from './git-panel';
import type { BrowserPanelProps } from './browser-panel';
import type { SideChatPanelProps } from '@features/side-chat';
import type { SchedulePanelProps } from './schedule-panel';
import type { PlanPanelProps } from './plan-panel';

export const panels = {
  plan: {
    manifest: {
      apiVersion: 1,
      id: 'atelier.plan',
      titleKey: 'chat:commands.previewTitle',
      scope: 'session',
      slot: 'right',
    },
    icon: ClipboardList,
    load: () => import('./plan-panel'),
  } satisfies PanelDefinition<PlanPanelProps>,
  browser: {
    manifest: {
      apiVersion: 1,
      id: 'atelier.browser',
      titleKey: 'workbench:browser.title',
      scope: 'project',
      slot: 'right',
      quickActionGroup: 'tools',
      quickActionOrder: 20,
    },
    icon: Globe,
    load: () => import('./browser-panel'),
  } satisfies PanelDefinition<BrowserPanelProps>,
  git: {
    manifest: {
      apiVersion: 1,
      id: 'atelier.git',
      titleKey: 'git:title',
      scope: 'workspace',
      slot: 'right',
      requiresOpenedProject: true,
      quickActionGroup: 'git',
      views: [
        {
          id: 'files',
          titleKey: 'workbench:quickActions.gitChanges',
          icon: 'git-compare-arrows',
          order: 20,
        },
        {
          id: 'history',
          titleKey: 'workbench:quickActions.gitHistory',
          icon: 'history',
          order: 30,
        },
        {
          id: 'worktrees',
          titleKey: 'workbench:quickActions.gitWorktrees',
          icon: 'folder-git-2',
          order: 40,
        },
      ],
    },
    icon: GitBranch,
    load: () => import('./git-panel'),
  } satisfies PanelDefinition<GitPanelProps>,
  terminal: {
    manifest: {
      apiVersion: 1,
      id: 'atelier.terminal',
      titleKey: 'terminal:title',
      scope: 'session',
      slot: 'right',
      quickActionGroup: 'tools',
      quickActionOrder: 10,
    },
    icon: TerminalSquare,
    load: () => import('@features/terminal'),
  } satisfies PanelDefinition<TerminalPanelProps>,
  sideChat: {
    manifest: {
      apiVersion: 1,
      id: 'atelier.side-chat',
      titleKey: 'chat:sideChat.title',
      scope: 'session',
      slot: 'right',
    },
    icon: MessagesSquare,
    load: () => import('@features/side-chat'),
  } satisfies PanelDefinition<SideChatPanelProps>,
  schedule: {
    manifest: {
      apiVersion: 1,
      id: 'atelier.schedule',
      pluginId: 'atelier.schedules',
      titleKey: 'schedules:title',
      scope: 'project',
      slot: 'right',
      requiresOpenedProject: true,
    },
    icon: Clock,
    load: () => import('./schedule-panel'),
  } satisfies PanelDefinition<SchedulePanelProps>,
};

const panelManifestsById = new Map<string, PanelManifest>(
  Object.values(panels).map((entry) => [entry.manifest.id, entry.manifest]),
);

export function getPanelManifest(panelId: string): PanelManifest | undefined {
  return panelManifestsById.get(panelId);
}

export function getPanelPluginId(panelId: WorkbenchPanelId): BuiltinPluginId;
export function getPanelPluginId(panelId: string): string;
export function getPanelPluginId(panelId: string): string {
  return panelManifestsById.get(panelId)?.pluginId ?? panelId;
}

export function panelRequiresOpenedProject(panelId: string): boolean {
  return Boolean(panelManifestsById.get(panelId)?.requiresOpenedProject);
}
