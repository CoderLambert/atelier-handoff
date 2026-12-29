/**
 * @file 声明可按需启停的工作台右侧工具与上下文面板插件清单（Git、Terminal、Browser、SideChat）。
 * @implementation 标注每个工具的进程宿主拓扑、必需底层能力与降级条件，单源驱动 ActivityRail tools 组及面板门控。
 * @updated 2026-12-29T05:55:00-08:00
 */
import type { PluginManifest } from '../types.js';

export const toolPluginManifests = [
  {
    id: 'atelier.git',
    tier: 'builtin',
    version: '1.0.0',
    apiVersion: 1,
    titleKey: 'plugins:builtin.git.title',
    descriptionKey: 'plugins:builtin.git.description',
    icon: 'folder-git-2',
    toggleable: true,
    defaultEnabled: true,
    executionHosts: ['ui', 'runtime'],
    requires: ['local-git'],
    contributes: {
      rail: {
        group: 'tools',
        order: 10,
        icon: 'folder-git-2',
        labelKey: 'navigation:links.git',
        quickKey: 'g',
      },
      panels: [{ panelId: 'atelier.git', scope: 'workspace' }],
      mcpToolGroups: ['ui-actions'],
    },
  },
  {
    id: 'atelier.terminal',
    tier: 'builtin',
    version: '1.0.0',
    apiVersion: 1,
    titleKey: 'plugins:builtin.terminal.title',
    descriptionKey: 'plugins:builtin.terminal.description',
    icon: 'terminal-square',
    toggleable: true,
    defaultEnabled: true,
    executionHosts: ['ui', 'runtime', 'desktop'],
    requires: ['pty-terminal'],
    contributes: {
      rail: {
        group: 'tools',
        order: 20,
        icon: 'terminal-square',
        labelKey: 'navigation:links.terminal',
        quickKey: 't',
      },
      panels: [{ panelId: 'atelier.terminal', scope: 'session', routeSection: 'terminal' }],
      mcpToolGroups: ['terminal', 'ui-actions'],
    },
  },
  {
    id: 'atelier.browser',
    tier: 'builtin',
    version: '1.0.0',
    apiVersion: 1,
    titleKey: 'plugins:builtin.browser.title',
    descriptionKey: 'plugins:builtin.browser.description',
    icon: 'globe',
    toggleable: true,
    defaultEnabled: true,
    executionHosts: ['ui', 'desktop'],
    degradedWithout: ['native-browser'],
    contributes: {
      rail: {
        group: 'tools',
        order: 30,
        icon: 'globe',
        labelKey: 'navigation:links.browser',
        quickKey: 'b',
      },
      panels: [{ panelId: 'atelier.browser', scope: 'session', routeSection: 'browser' }],
      mcpToolGroups: ['browser', 'ui-actions'],
    },
  },
  {
    id: 'atelier.side-chat',
    tier: 'builtin',
    version: '1.0.0',
    apiVersion: 1,
    titleKey: 'plugins:builtin.sideChat.title',
    descriptionKey: 'plugins:builtin.sideChat.description',
    icon: 'sparkles',
    toggleable: true,
    defaultEnabled: true,
    executionHosts: ['ui', 'runtime'],
    requires: ['side-chat'],
    contributes: {
      panels: [{ panelId: 'atelier.side-chat', scope: 'session', routeSection: 'side-chat' }],
      mcpToolGroups: ['ui-actions'],
    },
  },
] as const satisfies readonly PluginManifest[];
