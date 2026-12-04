/**
 * @file 定义运行 MCP 工具宿主与注册器共享契约。
 * @implementation 打破 mcp-tools 桶文件与各子注册模块间的仅类型循环依赖，包含在线工作台探测等窄宿主接口。
 * @updated 2026-12-03T21:27:00+08:00
 */
import type { AsyncLocalStorage } from 'node:async_hooks';
import type { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import type { z } from 'zod';
import type { RunScope } from '../../../../shared/run/scope.js';
import type {
  AgentCapability,
  Extension,
  Run,
  SkillToolBinding,
  Step,
  ToolCall,
} from '../../../../shared/types.js';
import type { FileRecords } from '../../../infra/attachments/artifacts.js';
import type { DesktopBrowserAccess } from '../../../infra/desktop/browser-access.js';
import type { EnabledMcp } from '../../../infra/skills/extensions.js';
import type { McpSessions } from '../../../infra/skills/extension-mcp.js';
import type { RequestedOperation } from '../../../infra/agent/permissions.js';
import type { RunSkill } from '../../../infra/skills/run-skills.js';
import type { executeSkillPackage } from '../../../infra/skills/package-runtime.js';
import type {
  ScheduleScheduler,
  TriggerScheduleOptions,
  TriggerScheduleResult,
} from '../../schedules/scheduler.js';
import type { ScheduleService } from '../../schedules/service.js';

export type McpTools = NonNullable<Parameters<typeof createSdkMcpServer>[0]['tools']>;
export type ParseMcpInput = (input: Record<string, unknown>) => Record<string, unknown>;

export type CustomToolExtras = Parameters<typeof tool>[4];

export type CustomToolRegistrar = <S extends z.ZodRawShape>(
  name: string,
  description: string,
  schema: S,
  handler: (args: z.infer<z.ZodObject<S>>, id: string, sdkPromptId?: string) => Promise<unknown>,
  extras?: CustomToolExtras,
) => McpTools[number];

export interface RunMcpToolHost {
  run: Run;
  projectId: string | null;
  runScope?: RunScope;
  listProjectNames?: () => Map<string, string>;
  workingDirectory: string;
  native: boolean;
  automaticApproval: boolean;
  allowed(capability: AgentCapability): boolean;
  verifyCurrent(): void;
  verifyDispatch(): Promise<void>;
  signal: AbortSignal;
  toolSignal(): AbortSignal;
  branchSignal(subagentId: string): AbortSignal | undefined;
  toolContext: Pick<AsyncLocalStorage<AbortSignal>, 'run'>;
  toolWork: Pick<Map<Promise<unknown>, string | undefined>, 'set' | 'delete'>;
  commands: Pick<Set<Promise<unknown>>, 'add' | 'delete'>;
  sendInsertion(): void;
  claimTool(
    ticket: unknown,
    name: string,
    args: Record<string, unknown>,
  ): { id: string; subagentId?: string; sdkPromptId?: string } | undefined;
  finishTool(id: string, ok: boolean, output: string): ToolCall | undefined;
  cleanError(error: unknown): string;
  pagedOutputIds: Set<string>;
  updatePlan(steps: Step[]): void;
  requestClarification(question: string, sdkPromptId?: string): string;
  getTool(id: string): ToolCall;
  getExtension(id: string): Extension;
  event(type: string, payload: Record<string, unknown>): void;
  hasActiveUiClient?: () => boolean;
  approve(operation: RequestedOperation, signal: AbortSignal): Promise<unknown>;
  writeProject<T>(effect: () => Promise<T>): Promise<T>;
  artifacts: Pick<FileRecords, 'publish' | 'publishScreenshot' | 'toolOutput'>;
  browserAccess?: Pick<DesktopBrowserAccess, 'signal' | 'verify'>;
  mcp: readonly EnabledMcp[];
  mcpSessions?: McpSessions;
  skillBindings: readonly {
    skill: Pick<NonNullable<Run['extensions']>[number], 'id' | 'name' | 'version'>;
    binding: SkillToolBinding;
  }[];
  readSkillBindings(skillId: string): SkillToolBinding[];
  weatherEnabled: boolean;
  packages: ReadonlyMap<string, RunSkill>;
  storage: string;
  executePackage(
    options: Omit<Parameters<typeof executeSkillPackage>[0], 'storage' | 'run' | 'files'>,
  ): Promise<unknown>;
  schedules?: Pick<
    ScheduleService,
    'list' | 'get' | 'resolve' | 'getRun' | 'create' | 'update' | 'remove'
  > & {
    trigger: (
      idOrSlug: string,
      options: TriggerScheduleOptions,
    ) => Promise<TriggerScheduleResult> | ReturnType<ScheduleScheduler['trigger']>;
  };
}

export interface ToolRegistration {
  custom: CustomToolRegistrar;
  path: z.ZodString;
  reason: z.ZodString;
  mcpTools: McpTools;
}
