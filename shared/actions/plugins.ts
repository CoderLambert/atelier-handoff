/**
 * @file 声明外部插件领域的统一工作台动作。
 * @implementation 单源注册一键更新全部本地外部插件动作，供顶栏统一快捷入口复用现有 update-all-local mutation。
 * @updated 2026-12-28T00:00:00+08:00
 */
import { defineAction } from './types.js';

export const pluginsActions = [
  defineAction({
    id: 'plugins.updateAllLocal',
    group: 'tools',
    titleKey: 'plugins:external.updateAllLocalButton',
    descriptionKey: 'plugins:external.updateAllLocalDesc',
    icon: 'refresh-cw',
    order: 40,
    when: [],
    surfaces: ['quick-actions'],
    exposure: ['ui'],
    riskLevel: 'mutate',
    target: {
      kind: 'plugins-update-local',
    },
  }),
] as const;
