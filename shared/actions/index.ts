/**
 * @file 聚合导出工作台静态声明动作与共享类型契约。
 * @implementation 静态汇总各领域动作数组供前端快捷入口与后端 MCP 工具层共享消费，由 check-architecture 门禁校验无遗漏与 ID 唯一性。
 * @updated 2026-12-26T04:16:00-08:00
 */
import { browserActions } from './browser.js';
import { gitActions } from './git.js';
import { panelActions } from './panels.js';
import { pluginsActions } from './plugins.js';
import { scheduleActions } from './schedules.js';
import { sideChatActions } from './side-chat.js';
import { terminalActions } from './terminal.js';
import type { WorkbenchActionDefinition } from './types.js';

export {
  actionIconNames,
  actionSurfaces,
  quickActionGroups,
  quickActionConditions,
  gitPanelTabs,
  workbenchPanelIds,
  gitPanelActions,
  terminalPanelActions,
  browserPanelActions,
  schedulePanelActions,
  sideChatPanelActions,
  panelActionsByPanelId,
  allPanelActions,
  isValidPanelAction,
  defineAction,
  uiActionTargetSchema,
  uiActionEventPayloadSchema,
} from './types.js';
export type {
  UiMessageKey,
  ActionIconName,
  ActionSurface,
  QuickActionGroup,
  QuickActionCondition,
  GitPanelTab,
  WorkbenchPanelId,
  GitPanelActionId,
  TerminalPanelActionId,
  BrowserPanelActionId,
  SchedulePanelActionId,
  SideChatPanelActionId,
  PanelActionMap,
  ActionablePanelId,
  PanelActionId,
  AnyPanelActionId,
  WorkbenchActionView,
  WorkbenchActionTarget,
  ActionExposure,
  ActionRiskLevel,
  ActionConfirmConfig,
  UiOnlyWorkbenchAction,
  LlmWorkbenchActionInput,
  LlmExposedWorkbenchAction,
  WorkbenchActionDefinition,
  UiActionEventPayload,
} from './types.js';

export { browserActions } from './browser.js';
export { gitActions } from './git.js';
export { panelActions } from './panels.js';
export { pluginsActions } from './plugins.js';
export { scheduleActions } from './schedules.js';
export { sideChatActions } from './side-chat.js';
export { terminalActions } from './terminal.js';
export {
  quickActionPreferencesSchema,
  defaultQuickActionPreferences,
  createDefaultQuickActionPreferences,
  isQuickActionPreferencesEmpty,
  reconcileQuickActionPreferences,
} from './quick-action-preferences.js';
export type { QuickActionPreferences } from './quick-action-preferences.js';

export const allWorkbenchActions: readonly WorkbenchActionDefinition[] = [
  ...gitActions,
  ...terminalActions,
  ...browserActions,
  ...scheduleActions,
  ...sideChatActions,
  ...pluginsActions,
  ...panelActions,
];
