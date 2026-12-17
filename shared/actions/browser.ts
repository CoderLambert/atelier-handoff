/**
 * @file 声明内置浏览器领域的统一工作台动作。
 * @implementation 单源注册新建标签页与刷新网页动作，供浏览器工具栏与顶栏快捷入口共享执行器。
 * @updated 2026-12-13T23:31:00-08:00
 */
import { defineAction } from './types.js';

export const browserActions = [
  defineAction({
    id: 'browser.newTab',
    pluginId: 'atelier.browser',
    group: 'tools',
    titleKey: 'browser:tabs.new',
    descriptionKey: 'browser:action.newTabDesc',
    icon: 'plus',
    order: 21,
    when: ['hasSession', 'projectAvailable', 'notGitBusy'],
    surfaces: ['toolbar', 'quick-actions'],
    exposure: ['ui'],
    riskLevel: 'ui',
    target: {
      kind: 'panel',
      panelId: 'atelier.browser',
      panelAction: 'new-tab',
    },
  }),
  defineAction({
    id: 'browser.reload',
    pluginId: 'atelier.browser',
    group: 'tools',
    titleKey: 'browser:navigation.reload',
    descriptionKey: 'browser:action.reloadDesc',
    icon: 'refresh-cw',
    order: 22,
    when: ['hasSession', 'projectAvailable', 'notGitBusy'],
    surfaces: ['toolbar', 'quick-actions'],
    exposure: ['ui'],
    riskLevel: 'read',
    target: {
      kind: 'panel',
      panelId: 'atelier.browser',
      panelAction: 'reload',
    },
  }),
] as const;
