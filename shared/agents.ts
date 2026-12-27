/**
 * @file 定义工作台智能体配置、版本快照与能力契约。
 * @implementation 描述运行模式、工具能力清单、智能体引用结构及结构化响应校验 Schema。
 * @updated 2026-12-27T00:30:00-06:00
 */
import { z } from 'zod';

export const modeSchema = z.enum(['readonly', 'edit']);
export type Mode = z.infer<typeof modeSchema>;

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

export const agentCapabilitySchema = z.enum(agentCapabilities);
export type AgentCapability = z.infer<typeof agentCapabilitySchema>;

export const agentSkillRefSchema = z.object({
  id: z.string(),
  version: z.number(),
  activation: z.enum(['auto', 'manual']),
});
export type AgentSkillRef = z.infer<typeof agentSkillRefSchema>;

export const agentMcpRefSchema = z.object({
  id: z.string(),
  version: z.number(),
  tools: z.array(z.string()),
});
export type AgentMcpRef = z.infer<typeof agentMcpRefSchema>;

export const agentConfigSchema = z.object({
  name: z.string(),
  description: z.string(),
  instructions: z.string(),
  starters: z.array(z.string()),
  mode: modeSchema,
  capabilities: z.array(agentCapabilitySchema),
  skills: z.array(agentSkillRefSchema),
  mcp: z.array(agentMcpRefSchema),
});
export type AgentConfig = z.infer<typeof agentConfigSchema>;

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

export const agentCardSchema = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  revisionId: z.string(),
  archived: z.boolean(),
  version: z.number(),
  config: agentConfigSchema,
  issues: z.array(z.string()),
});
export type AgentCard = z.infer<typeof agentCardSchema>;

export const agentsResponseSchema = z.object({
  items: z.array(agentCardSchema),
});

export const agentMutationResponseSchema = z.object({
  agent: agentCardSchema,
});

export const agentRunInfoSchema = z.object({
  id: z.string(),
  revisionId: z.string(),
  name: z.string(),
  version: z.number(),
  capabilities: z.array(agentCapabilitySchema),
});
export type AgentRunInfo = z.infer<typeof agentRunInfoSchema>;

export const agentSessionInfoSchema = z.looseObject({
  ...agentRunInfoSchema.shape,
  canUpgrade: z.boolean().optional(),
  mode: modeSchema,
  starters: z.array(z.string()),
  skills: z.array(agentSkillRefSchema),
  mcp: z.array(agentMcpRefSchema),
  issues: z.array(z.string()),
});
export type AgentSessionInfo = z.infer<typeof agentSessionInfoSchema>;
