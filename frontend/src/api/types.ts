/**
 * @file 定义前端工作台 API 的响应类型与核心配置响应校验 Schema。
 * @implementation 组合共享领域记录，描述启动信息、含兼容性可选消息队列及子任务的会话快照和内置网关状态。
 * @updated 2026-12-15T12:25:00+08:00
 */
import { z } from 'zod';
import type { GitSessionWorkspace } from '@shared/git/git-workbench';
import type { Subagent } from '@shared/run/subagents';
import {
  appConfigSchema,
  type AppConfig,
  type AgentSessionInfo,
  type Artifact,
  type Attachment,
  type Message,
  type Permission,
  type Project,
  type Run,
  type RunEvent,
  type Session,
  type SessionMessageQueue,
  type ToolCall,
  type WebSearchSecretProvider,
} from '@shared/types';

export interface Page<T> {
  items: T[];
  total: number;
  nextOffset: number | null;
}

export interface HostedSearchProviderEntry {
  id: string;
  name: string;
  protocol: string;
}

export interface ConfigInfo {
  config: AppConfig;
  ticketsNeedsAttentionCount?: number;
  capabilities: { commands: boolean; nativeExecution?: boolean };
  connection: { available: boolean; message: string };
  providerSecrets?: Record<string, boolean>;
  webSearchSecrets?: Partial<Record<WebSearchSecretProvider, boolean>>;
  voiceSttSecret?: boolean;
  voiceSttProviders?: VoiceSttProviderEntry[];
  voiceTtsSecret?: boolean;
  voiceTtsProviders?: VoiceTtsProviderEntry[];
  hostedSearchProviders?: HostedSearchProviderEntry[];
  managedGateway?: { configPath: string; accountPresent: boolean; externalGateway: string };
}

export interface VoiceSttProviderEntry {
  id: string;
  name: string;
  protocol: string;
}

export interface VoiceTtsProviderEntry {
  id: string;
  name: string;
  protocol: string;
  engine: 'google-gemini' | 'volcengine-agent-plan';
}

const providerEntrySchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  protocol: z.string(),
});

const voiceTtsProviderEntrySchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  protocol: z.string(),
  engine: z.enum(['google-gemini', 'volcengine-agent-plan']),
});

export const configInfoFields = {
  config: appConfigSchema,
  ticketsNeedsAttentionCount: z.number().optional(),
  capabilities: z.looseObject({
    commands: z.boolean(),
    nativeExecution: z.boolean().optional(),
  }),
  connection: z.looseObject({
    available: z.boolean(),
    message: z.string(),
  }),
  providerSecrets: z.record(z.string(), z.boolean()).optional(),
  webSearchSecrets: z
    .looseObject({
      tavily: z.boolean().optional(),
      brave: z.boolean().optional(),
    })
    .optional(),
  voiceSttSecret: z.boolean().optional(),
  voiceSttProviders: z.array(providerEntrySchema).optional(),
  voiceTtsSecret: z.boolean().optional(),
  voiceTtsProviders: z.array(voiceTtsProviderEntrySchema).optional(),
  hostedSearchProviders: z.array(providerEntrySchema).optional(),
  managedGateway: z
    .looseObject({
      configPath: z.string(),
      accountPresent: z.boolean(),
      externalGateway: z.string(),
    })
    .optional(),
};

export const configInfoSchema: z.ZodType<ConfigInfo> = z.looseObject(configInfoFields);

export interface Bootstrap extends ConfigInfo {
  csrfToken: string;
  workspaceLocation?: string;
  workspaceLastSession?: string;
  cursor: number;
  projects: Project[];
  sessions: Session[];
  runs: Run[];
  artifacts: Artifact[];
}

export interface Snapshot {
  canFork?: false;
  workspace?: GitSessionWorkspace;
  agent?: AgentSessionInfo;
  session: Session;
  messageQueue?: SessionMessageQueue;
  project: Project | null;
  messages: Message[];
  inheritedMessages?: Session['inheritedMessages'];
  runs: Run[];
  tools: ToolCall[];
  subagents?: Subagent[];
  permissions: Permission[];
  artifacts: Artifact[];
  attachments: Attachment[];
  events: RunEvent[];
  cursor: number;
}
