/**
 * @file 声明可按需启停的工作台主视图及双表面插件清单（Tickets、Schedules）。
 * @implementation 支持单插件同时贡献一级主视图、会话右侧面板与关联领域 MCP 工具组。
 * @updated 2026-12-29T05:55:00-08:00
 */
import type { PluginManifest } from '../types.js';

export const viewPluginManifests = [
  {
    id: 'atelier.tickets',
    tier: 'builtin',
    version: '1.0.0',
    apiVersion: 1,
    titleKey: 'plugins:builtin.tickets.title',
    descriptionKey: 'plugins:builtin.tickets.description',
    icon: 'kanban-square',
    toggleable: true,
    defaultEnabled: true,
    executionHosts: ['ui', 'runtime'],
    contributes: {
      rail: {
        group: 'workspace',
        order: 20,
        icon: 'kanban-square',
        labelKey: 'navigation:links.tickets',
        badgeKind: 'tickets-attention',
        quickKey: '2',
      },
      views: [{ id: 'tickets', path: '/tickets', keepAlive: true }],
      mcpToolGroups: ['tickets'],
    },
  },
  {
    id: 'atelier.schedules',
    tier: 'builtin',
    version: '1.0.0',
    apiVersion: 1,
    titleKey: 'plugins:builtin.schedules.title',
    descriptionKey: 'plugins:builtin.schedules.description',
    icon: 'clock',
    toggleable: true,
    defaultEnabled: true,
    executionHosts: ['ui', 'runtime'],
    contributes: {
      rail: {
        group: 'manage',
        order: 30,
        icon: 'clock',
        labelKey: 'navigation:links.schedules',
        quickKey: 's',
      },
      views: [{ id: 'schedules', path: '/schedules' }],
      panels: [{ panelId: 'atelier.schedule', scope: 'workspace' }],
      mcpToolGroups: ['schedules', 'ui-actions'],
    },
  },
] as const satisfies readonly PluginManifest[];
