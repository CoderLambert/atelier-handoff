/**
 * @file 声明定时任务面板领域的统一工作台动作。
 * @implementation 单源注册新建任务与刷新定时任务动作，供定时任务右侧面板工具栏与顶栏快捷入口共享执行器。
 * @updated 2026-12-13T23:31:00-08:00
 */
import { defineAction } from './types.js';

export const scheduleActions = [
  defineAction({
    id: 'schedule.new',
    pluginId: 'atelier.schedules',
    group: 'automation',
    titleKey: 'schedules:newTask',
    descriptionKey: 'schedules:action.newDesc',
    icon: 'plus',
    order: 30,
    when: ['projectAvailable', 'notGitBusy'],
    surfaces: ['toolbar', 'quick-actions'],
    exposure: ['ui'],
    riskLevel: 'ui',
    target: {
      kind: 'panel',
      panelId: 'atelier.schedule',
      panelAction: 'new',
    },
  }),
  defineAction({
    id: 'schedule.refresh',
    pluginId: 'atelier.schedules',
    group: 'automation',
    titleKey: 'schedules:actions.refresh',
    descriptionKey: 'schedules:action.refreshDesc',
    icon: 'refresh-cw',
    order: 40,
    when: ['projectAvailable', 'notGitBusy'],
    surfaces: ['toolbar', 'quick-actions'],
    exposure: ['ui'],
    riskLevel: 'read',
    target: {
      kind: 'panel',
      panelId: 'atelier.schedule',
      panelAction: 'refresh',
    },
  }),
] as const;
