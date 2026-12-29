/**
 * @file 声明不可停用的工作台核心常驻插件清单（对话、技能/MCP 扩展、智能体、方案审阅）。
 * @implementation 使用纯序列化元数据对齐 ActivityRail 与上下文面板，toggleable 固定为 false。
 * @updated 2026-12-29T05:55:00-08:00
 */
import type { PluginManifest } from '../types.js';

export const corePluginManifests = [
  {
    id: 'atelier.chat',
    tier: 'core',
    version: '1.0.0',
    apiVersion: 1,
    titleKey: 'plugins:builtin.chat.title',
    descriptionKey: 'plugins:builtin.chat.description',
    icon: 'messages-square',
    toggleable: false,
    defaultEnabled: true,
    executionHosts: ['ui', 'runtime'],
    contributes: {
      rail: {
        group: 'workspace',
        order: 10,
        icon: 'messages-square',
        labelKey: 'navigation:links.chat',
        quickKey: '1',
      },
      views: [{ id: 'chat', path: '/sessions', keepAlive: true }],
    },
  },
  {
    id: 'atelier.extensions',
    tier: 'core',
    version: '1.0.0',
    apiVersion: 1,
    titleKey: 'plugins:builtin.extensions.title',
    descriptionKey: 'plugins:builtin.extensions.description',
    icon: 'puzzle',
    toggleable: false,
    defaultEnabled: true,
    executionHosts: ['ui', 'runtime'],
    contributes: {
      rail: {
        group: 'manage',
        order: 10,
        icon: 'puzzle',
        labelKey: 'navigation:links.extensions',
        quickKey: 'e',
      },
      views: [{ id: 'extensions', path: '/extensions' }],
    },
  },
  {
    id: 'atelier.agents',
    tier: 'core',
    version: '1.0.0',
    apiVersion: 1,
    titleKey: 'plugins:builtin.agents.title',
    descriptionKey: 'plugins:builtin.agents.description',
    icon: 'bot',
    toggleable: false,
    defaultEnabled: true,
    executionHosts: ['ui', 'runtime'],
    contributes: {
      rail: {
        group: 'manage',
        order: 20,
        icon: 'bot',
        labelKey: 'navigation:links.agents',
        quickKey: 'a',
      },
      views: [{ id: 'agents', path: '/agents' }],
    },
  },
  {
    id: 'atelier.plan',
    tier: 'core',
    version: '1.0.0',
    apiVersion: 1,
    titleKey: 'plugins:builtin.plan.title',
    descriptionKey: 'plugins:builtin.plan.description',
    icon: 'clipboard-list',
    toggleable: false,
    defaultEnabled: true,
    executionHosts: ['ui', 'runtime'],
    contributes: {
      panels: [{ panelId: 'atelier.plan', scope: 'session' }],
    },
  },
] as const satisfies readonly PluginManifest[];
