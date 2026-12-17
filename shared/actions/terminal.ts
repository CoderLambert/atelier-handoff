/**
 * @file 声明终端领域的统一工作台动作。
 * @implementation 单源注册新建终端与清空终端动作，供终端面板工具栏与顶栏快捷入口共享执行器。
 * @updated 2026-12-13T23:31:00-08:00
 */
import { defineAction } from './types.js';

export const terminalActions = [
  defineAction({
    id: 'terminal.new',
    pluginId: 'atelier.terminal',
    group: 'tools',
    titleKey: 'terminal:new',
    descriptionKey: 'terminal:action.newDesc',
    icon: 'plus',
    order: 11,
    when: ['hasSession', 'hasSnapshot', 'notGitBusy', 'terminalReady'],
    surfaces: ['toolbar', 'quick-actions'],
    exposure: ['ui'],
    riskLevel: 'ui',
    target: {
      kind: 'panel',
      panelId: 'atelier.terminal',
      panelAction: 'new',
    },
  }),
  defineAction({
    id: 'terminal.clear',
    pluginId: 'atelier.terminal',
    group: 'tools',
    titleKey: 'terminal:clear',
    descriptionKey: 'terminal:action.clearDesc',
    icon: 'eraser',
    order: 12,
    when: ['hasSession', 'hasSnapshot', 'notGitBusy', 'terminalReady'],
    surfaces: ['toolbar', 'quick-actions'],
    exposure: ['ui'],
    riskLevel: 'ui',
    target: {
      kind: 'panel',
      panelId: 'atelier.terminal',
      panelAction: 'clear',
    },
  }),
] as const;
