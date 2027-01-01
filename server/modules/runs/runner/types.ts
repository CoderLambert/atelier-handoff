/**
 * @file 定义智能体运行器契约与内部活跃运行句柄。
 * @implementation 定义运行调度、按需读取项目角色快照及适配器契约。
 * @updated 2027-01-02T14:30:00+08:00
 */
import type { TeamModelCatalog } from '../team/executor-model.js';
import type { EngineFactories } from '../engines/router/types.js';
import type { ExperienceService, MemoryLearning } from '#server/modules/memory/index.js';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { BashControl } from '#shared/run/bash-execution.js';
import type { ResolvedModelPricing, Run } from '#shared/types.js';
import type { PermissionService } from '#server/infra/agent/permissions.js';
import type { FileRecords } from '#server/infra/attachments/artifacts.js';
import type { DesktopBrowserAccess } from '#server/infra/desktop/browser-access.js';
import type { McpSessions } from '#server/infra/skills/extension-mcp.js';
import type { EnabledMcp } from '#server/infra/skills/extensions.js';
import type { RunSkill } from '#server/infra/skills/run-skills.js';
import type { Store } from '#server/store.js';
import type { RunMcpToolHost, RunnerMcpServices } from '../mcp-tools/index.js';
import type { RunCancelReason } from '../run-outcome.js';
import type { AgentRuntimeAdapter } from '../sdk/runtime-adapter.js';
import type { AttachmentImages, LiveInput } from '../sdk/turn-coordinator.js';
import type { ProjectWrites } from '../tools/invocation-gate.js';
import type { CompactForkTranscript } from './compact-resume.js';

export type { AttachmentImages, LiveInput };

export interface LiveRun {
  cancellation: AbortController;
  reason?: RunCancelReason;
  done: Promise<void>;
  insert?: (message: LiveInput) => void | Promise<void>;
  hasLiveInputSlot?: () => boolean;
  canInsertNext?: () => boolean;
  canInsertNow?: () => boolean;
  controlBash?: (toolId: string, action: BashControl['action']) => Promise<void>;
  stopSubagent?: (id: string) => Promise<void>;
}

export interface Runner extends RunnerMcpServices {
  teamModelCatalog?: TeamModelCatalog;
  experience?: Pick<ExperienceService, 'recall'>;
  learning?: Pick<MemoryLearning, 'observe'>;
  start(
    run: Run,
    input: string,
    mcp?: EnabledMcp[],
    skills?: RunSkill[],
    validateAgent?: () => void,
    images?: AttachmentImages,
    promptMessageId?: NonNullable<SDKUserMessage['uuid']>,
  ): void | Promise<void>;
  insert?(id: string, message: LiveInput): void | Promise<void>;
  hasLiveInputSlot?(id: string): boolean;
  canInsertNext?(id: string): boolean;
  canInsertNow?(id: string): boolean | undefined;
  controlBash?(runId: string, toolId: string, action: BashControl['action']): Promise<void>;
  stopSubagent?(runId: string, subagentId: string): Promise<void>;
  resolveModelPricing?: (
    modelId: string,
    config?: Run['config'],
  ) => ResolvedModelPricing | undefined;
  stop(id: string, reason?: RunCancelReason): void;
  shutdown(): Promise<void>;
}

export interface AgentRunContext extends RunnerMcpServices {
  teamModelCatalog?: TeamModelCatalog;
  engineFactories?: EngineFactories;
  experience?: Runner['experience'];
  learning?: Runner['learning'];
  listProfiles?: (projectId: string) => readonly import('#shared/agents.js').AgentCard[];
  store: Store;
  permissions: PermissionService;
  files: FileRecords;
  mcpSessions: McpSessions;
  writes: ProjectWrites;
  runtimeAdapter: AgentRuntimeAdapter;
  browserAccess?: DesktopBrowserAccess;
  verifyWorkspace?: (run: Run) => Promise<void>;
  onInputCheckpoint?: (sessionId: string) => void;
  schedules?: RunMcpToolHost['schedules'];
  forkTranscript?: CompactForkTranscript;
  resolveModelPricing?: (
    modelId: string,
    config?: Run['config'],
  ) => ResolvedModelPricing | undefined;
  cancel: (id: string, reason: RunCancelReason) => void;
  cleanError: (error: unknown, maxChars?: number) => string;
}
