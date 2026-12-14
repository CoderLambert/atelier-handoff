/**
 * @file 定义工作台智能体配置、版本快照与能力契约。
 * @implementation 描述运行模式、工具能力清单、智能体引用结构及结构化响应校验 Schema。
 * @updated 2026-12-14T06:00:00-08:00
 */
import { z } from 'zod';

export type Mode = 'readonly' | 'edit';
export const modeSchema: z.ZodType<Mode> = z.enum(['readonly', 'edit']);

export const agentCapabilities = [
  'read',
  'search',
  'context',
  'attachments',
  'plan',
  'artifact',
  'browser',
  'write',
  'command',
] as const;

export type AgentCapability = (typeof agentCapabilities)[number];
export const agentCapabilitySchema: z.ZodType<AgentCapability> = z.enum(agentCapabilities);

export interface AgentSkillRef {
  id: string;
  version: number;
  activation: 'auto' | 'manual';
}

export const agentSkillRefSchema: z.ZodType<AgentSkillRef> = z.object({
  id: z.string(),
  version: z.number(),
  activation: z.enum(['auto', 'manual']),
});

export interface AgentMcpRef {
  id: string;
  version: number;
  tools: string[];
}

export const agentMcpRefSchema: z.ZodType<AgentMcpRef> = z.object({
  id: z.string(),
  version: z.number(),
  tools: z.array(z.string()),
});

export interface AgentConfig {
  name: string;
  description: string;
  instructions: string;
  starters: string[];
  mode: Mode;
  capabilities: AgentCapability[];
  skills: AgentSkillRef[];
  mcp: AgentMcpRef[];
}

export const agentConfigSchema: z.ZodType<AgentConfig> = z.object({
  name: z.string(),
  description: z.string(),
  instructions: z.string(),
  starters: z.array(z.string()),
  mode: modeSchema,
  capabilities: z.array(agentCapabilitySchema),
  skills: z.array(agentSkillRefSchema),
  mcp: z.array(agentMcpRefSchema),
});

export interface AgentProfile {
  id: string;
  projectId: string;
  revisionId: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AgentRevision {
  id: string;
  agentId: string;
  projectId: string;
  version: number;
  config: AgentConfig;
  createdAt: string;
  dependencies: unknown;
}

export interface AgentCard {
  id: string;
  projectId: string;
  revisionId: string;
  archived: boolean;
  version: number;
  config: AgentConfig;
  issues: string[];
}

export const agentCardSchema: z.ZodType<AgentCard> = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  revisionId: z.string(),
  archived: z.boolean(),
  version: z.number(),
  config: agentConfigSchema,
  issues: z.array(z.string()),
});

export const agentsResponseSchema = z.object({
  items: z.array(agentCardSchema),
});

export const agentMutationResponseSchema = z.object({
  agent: agentCardSchema,
});

export interface AgentRunInfo {
  id: string;
  revisionId: string;
  name: string;
  version: number;
  capabilities: AgentCapability[];
}

export const agentRunInfoSchema: z.ZodType<AgentRunInfo> = z.object({
  id: z.string(),
  revisionId: z.string(),
  name: z.string(),
  version: z.number(),
  capabilities: z.array(agentCapabilitySchema),
});

export interface AgentSessionInfo extends AgentRunInfo {
  canUpgrade?: boolean;
  mode: Mode;
  starters: string[];
  skills: AgentSkillRef[];
  mcp: AgentMcpRef[];
  issues: string[];
}

export const agentSessionInfoSchema: z.ZodType<AgentSessionInfo> = z.looseObject({
  id: z.string(),
  revisionId: z.string(),
  name: z.string(),
  version: z.number(),
  capabilities: z.array(agentCapabilitySchema),
  canUpgrade: z.boolean().optional(),
  mode: modeSchema,
  starters: z.array(z.string()),
  skills: z.array(agentSkillRefSchema),
  mcp: z.array(agentMcpRefSchema),
  issues: z.array(z.string()),
});
