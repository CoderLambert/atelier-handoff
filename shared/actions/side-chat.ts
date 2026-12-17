/**
 * @file 声明侧边对话领域的统一工作台动作。
 * @implementation 单源注册新建侧边对话动作，供侧聊面板工具栏与顶栏快捷入口共享执行器。
 * @updated 2026-12-13T23:31:00-08:00
 */
import { defineAction } from './types.js';

export const sideChatActions = [
  defineAction({
    id: 'sideChat.new',
    pluginId: 'atelier.side-chat',
    group: 'tools',
    titleKey: 'chat:sideChat.new',
    descriptionKey: 'chat:sideChat.newDesc',
    icon: 'messages-square',
    order: 30,
    when: ['hasSession', 'hasSnapshot', 'notGitBusy'],
    surfaces: ['toolbar', 'quick-actions'],
    exposure: ['ui'],
    riskLevel: 'ui',
    target: {
      kind: 'panel',
      panelId: 'atelier.side-chat',
      panelAction: 'new',
    },
  }),
] as const;
