/**
 * @file 定义工作台统一动作契约、面板意图类型与 SSE 界面动作载荷校验。
 * @implementation 提供零 UI/Node 依赖的纯元数据定义与 defineAction 条件类型工厂，支持 surfaces 展示面声明与动作描述词条，对暴露给 LLM 的动作编译期强制要求工具描述、工具名与风险等级。
 * @updated 2026-12-11T06:38:00-08:00
 */
import { z } from 'zod';
import type { resources } from '../i18n/index.js';

type UiResources = typeof resources.en;

export type UiMessageKey = {
  [Ns in keyof UiResources]: `${Ns & string}:${keyof UiResources[Ns] & string}`;
}[keyof UiResources];

export const actionIconNames = [
  'sparkles',
  'arrow-down',
  'arrow-up',
  'refresh-cw',
  'git-branch',
  'git-compare-arrows',
  'history',
  'folder-git-2',
  'terminal-square',
  'globe',
  'clock',
  'clipboard-list',
  'messages-square',
  'play',
  'bot',
  'zap',
] as const;
export type ActionIconName = (typeof actionIconNames)[number];

export const actionSurfaces = ['toolbar', 'quick-actions'] as const;
export type ActionSurface = (typeof actionSurfaces)[number];

export const quickActionGroups = ['automation', 'git', 'tools'] as const;
export type QuickActionGroup = (typeof quickActionGroups)[number];

export const quickActionConditions = [
  'hasSession',
  'hasSnapshot',
  'projectAvailable',
  'notGitBusy',
  'terminalReady',
] as const;
export type QuickActionCondition = (typeof quickActionConditions)[number];

export const gitPanelTabs = ['files', 'history', 'worktrees'] as const;
export type GitPanelTab = (typeof gitPanelTabs)[number];

export const workbenchPanelIds = [
  'atelier.plan',
  'atelier.browser',
  'atelier.git',
  'atelier.terminal',
  'atelier.side-chat',
  'atelier.schedule',
] as const;
export type WorkbenchPanelId = (typeof workbenchPanelIds)[number];

export const gitPanelActions = ['ai-commit', 'pull', 'push', 'refresh'] as const;
export type GitPanelActionId = (typeof gitPanelActions)[number];

export interface PanelActionMap {
  'atelier.git': GitPanelActionId;
}
export type ActionablePanelId = keyof PanelActionMap;
export type PanelActionId<P extends WorkbenchPanelId = ActionablePanelId> =
  P extends keyof PanelActionMap ? PanelActionMap[P] : never;

export type WorkbenchActionView = 'chat' | 'schedules' | 'extensions' | 'agents' | 'settings';

export type WorkbenchActionTarget =
  | {
      kind: 'panel';
      panelId: WorkbenchPanelId;
      tab?: GitPanelTab;
      panelAction?: undefined;
    }
  | {
      [P in ActionablePanelId]: {
        kind: 'panel';
        panelId: P;
        tab?: GitPanelTab;
        panelAction: PanelActionMap[P];
      };
    }[ActionablePanelId]
  | { kind: 'schedule-run'; taskId: string }
  | { kind: 'view'; view: WorkbenchActionView };

export type ActionExposure = 'ui' | 'llm';
export type ActionRiskLevel = 'ui' | 'read' | 'mutate' | 'destructive';

export interface ActionConfirmConfig {
  titleKey: UiMessageKey;
  descriptionKey: UiMessageKey;
  confirmLabelKey?: UiMessageKey;
  destructive?: boolean;
}

interface BaseActionFields<E extends readonly ActionExposure[]> {
  id: string;
  group: QuickActionGroup;
  titleKey: UiMessageKey;
  descriptionKey?: UiMessageKey;
  icon: ActionIconName;
  order?: number;
  when?: readonly QuickActionCondition[];
  surfaces?: readonly ActionSurface[];
  confirm?: ActionConfirmConfig;
  target: WorkbenchActionTarget;
  exposure: E;
}

export type UiOnlyWorkbenchAction<E extends readonly ActionExposure[] = readonly ['ui']> =
  BaseActionFields<E> & {
    llmToolName?: undefined;
    llmDescription?: undefined;
    riskLevel?: ActionRiskLevel;
    inputShape?: undefined;
  };

export type LlmWorkbenchActionInput<
  E extends readonly ActionExposure[] = readonly ActionExposure[],
  S extends z.ZodRawShape = z.ZodRawShape,
> = BaseActionFields<E> & {
  llmToolName: string;
  llmDescription: string;
  riskLevel: ActionRiskLevel;
  inputShape?: S;
  resolveTarget?: (args: z.infer<z.ZodObject<S>>) => WorkbenchActionTarget;
};

export type LlmExposedWorkbenchAction<
  E extends readonly ActionExposure[] = readonly ActionExposure[],
> = BaseActionFields<E> & {
  llmToolName: string;
  llmDescription: string;
  riskLevel: ActionRiskLevel;
  inputShape?: z.ZodRawShape;
  resolveTarget?: (args: Record<string, unknown>) => WorkbenchActionTarget;
};

export type WorkbenchActionDefinition =
  UiOnlyWorkbenchAction<readonly ['ui']> | LlmExposedWorkbenchAction<readonly ActionExposure[]>;

export function defineAction<const E extends readonly ['ui']>(
  definition: UiOnlyWorkbenchAction<E>,
): UiOnlyWorkbenchAction<E>;
export function defineAction<
  const E extends readonly ActionExposure[],
  S extends z.ZodRawShape = z.ZodRawShape,
>(
  definition: 'llm' extends E[number] ? LlmWorkbenchActionInput<E, S> : never,
): LlmExposedWorkbenchAction<E>;
export function defineAction(
  definition: UiOnlyWorkbenchAction<readonly ['ui']> | LlmWorkbenchActionInput,
): WorkbenchActionDefinition {
  if (definition.llmToolName === undefined) {
    return definition;
  }
  const parser = definition.inputShape ? z.strictObject(definition.inputShape) : z.strictObject({});
  const resolveTarget = definition.resolveTarget;
  return {
    ...definition,
    resolveTarget: resolveTarget
      ? (rawArgs: Record<string, unknown>) => resolveTarget(parser.parse(rawArgs))
      : undefined,
  };
}

export const uiActionTargetSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('panel'),
      panelId: z.enum(workbenchPanelIds),
      tab: z.enum(gitPanelTabs).optional(),
      panelAction: z.enum(gitPanelActions).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('view'),
      view: z.enum(['chat', 'schedules', 'extensions', 'agents', 'settings']),
    })
    .strict(),
]);

export const uiActionEventPayloadSchema = z
  .object({
    actionId: z.string().min(1).max(120),
    projectId: z.string().min(1).nullable().optional(),
    target: uiActionTargetSchema,
  })
  .strict();

export type UiActionEventPayload = z.infer<typeof uiActionEventPayloadSchema>;
