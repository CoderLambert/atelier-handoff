/**
 * @file 定义会话投影接受的持久化源记录。
 * @implementation 用来源表区分文档与子代理，供回填和实时提交共同使用。
 * @updated 2027-01-01T15:00:00+08:00
 */
import type { Subagent } from '#shared/run/subagents.js';
import type { TranscriptEntry } from '#shared/sessions/performance/projection.js';
import type { Tables } from '#shared/types.js';

type TranscriptDocumentTable =
  | 'sessions'
  | 'runs'
  | 'messages'
  | 'tools'
  | 'permissions'
  | 'artifacts'
  | 'attachments';

export type TranscriptSourceTable = TranscriptDocumentTable | 'subagents';

export type TranscriptSource =
  | {
      [K in TranscriptDocumentTable]: { table: K; id: string; sessionId: string; data: Tables[K] };
    }[TranscriptDocumentTable]
  | { table: 'subagents'; id: string; sessionId: string; data: Subagent };

export type TranscriptEntryDraft = {
  entry: TranscriptEntry;
  activeControl: boolean;
  fingerprint?: string;
};
