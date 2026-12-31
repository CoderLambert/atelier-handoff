/**
 * @file 定义会话、草稿、消息队列与附件的领域类型。
 * @implementation 描述会话与草稿的记忆停用选择、分叉来源、消息与队列项以及图片附件大小/MIME 校验辅助函数。
 * @updated 2027-01-01T01:03:00+08:00
 */
import type { Mode } from '../agents.js';
import type { ExtensionSelection, UsedExtension } from '../extensions/extensions.js';
import type { ReasoningEffort } from '../providers/models.js';
import type { ApprovalMode } from '../run/permission-tier.js';
import type { ComposerReference } from './composer-references.js';
import type { MessageQuote } from './message-quotes.js';
import type { TranscriptPart } from './ordered-transcript.js';
import type { SessionPlanMode } from './session-commands.js';

export interface Draft {
  memoryPause?: 'turn' | 'session';
  text: string;
  composerReferences?: ComposerReference[];
  messageQuotes?: MessageQuote[];
  contextPaths: string[];
  attachmentIds: string[];
  mode: Mode;
  approvalMode?: ApprovalMode;
  executionPreference?: 'native-v1' | 'project-v1';
  model?: string;
  effort?: ReasoningEffort;
  extensionSelections?: ExtensionSelection[];
  advisorId?: string;
}

export interface SessionForkOrigin {
  sourceSessionId: string;
  sourceMessageId: string;
  sourceTitle: string;
  kind?: 'rewind';
}

export interface Session {
  memoryDisabled?: true;
  id: string;
  projectId: string | null;
  agentRevisionId?: string;
  fork?: SessionForkOrigin;
  inheritedMessages?: InheritedMessage[];
  creatingFork?: true;
  createdFromDraft?: true;
  origin?: 'schedule';
  planMode?: SessionPlanMode;
  title: string;
  status: 'active' | 'archived';
  sdkSessionId: string | null;
  sdkCostTotal?: number;
  sdkMode?: Mode;
  sdkConfigKey?: string;
  createdAt: string;
  updatedAt: string;
  draft: Draft;
}

export interface QueuedSessionMessage {
  id: string;
  text: string;
  createdAt: string;
  error: string | null;
  scopeChanged?: true;
  extensionStale?: true;
  extensions?: UsedExtension[];
  insertion?: 'live' | 'priority';
  delivery?: 'waiting' | 'sending' | 'unknown';
}

export interface SessionMessageQueue {
  items: QueuedSessionMessage[];
  paused: boolean;
}

export interface Message {
  transcriptOrder?: number;
  transcriptParts?: TranscriptPart[];
  id: string;
  sessionId: string;
  runId: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  forkAnchor?: { sdkSessionId: string; messageId: string; configKey?: string };
}

export type InheritedMessage = Pick<Message, 'id' | 'role' | 'text' | 'createdAt'>;

export const maxImageAttachmentBytes = 5 * 1024 * 1024;
export type AttachmentImageMime = 'image/png' | 'image/jpeg';

export function attachmentImageMime(name: string): AttachmentImageMime | undefined {
  return /\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : undefined;
}

export interface Attachment {
  id: string;
  sessionId: string;
  name: string;
  mime: string;
  size: number;
  status: 'ready' | 'used';
  createdAt: string;
  removed?: boolean;
}

export const emptyDraft = (): Draft => ({
  text: '',
  contextPaths: [],
  attachmentIds: [],
  mode: 'readonly',
});
