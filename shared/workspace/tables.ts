/**
 * @file 聚合定义工作台核心持久化记录表映射类型。
 * @implementation 将各领域实体映射到统一 Tables 字典类型及 Table 键联合类型。
 * @updated 2026-12-26T02:15:00-06:00
 */
import type { AgentProfile, AgentRevision } from '../agents.js';
import type { Extension } from '../extensions/extensions.js';
import type { Artifact, Permission, Run, ToolCall } from '../run/types.js';
import type { Attachment, Message, Session } from '../sessions/types.js';
import type { Project } from './projects.js';

export interface Tables {
  projects: Project;
  sessions: Session;
  runs: Run;
  messages: Message;
  tools: ToolCall;
  permissions: Permission;
  artifacts: Artifact;
  attachments: Attachment;
  extensions: Extension;
  agents: AgentProfile;
  agentRevisions: AgentRevision;
}

export type Table = keyof Tables;
