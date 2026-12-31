/**
 * @file 定义同项目协作的受控输入与可信宿主端口。
 * @implementation 复用调用连接身份和委派信封，外部仅指定目标与显式内容。
 * @updated 2027-01-01T02:57:00+08:00
 */
import { z } from 'zod';
import { delegationEnvelopeSchema } from '#shared/sessions/interop/index.js';
import type { Store } from '#server/store.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import type { Connection, Approve } from '#server/modules/runs/capabilities/dispatch/types.js';
import type { Runner } from '../runner/types.js';
import type { StartRun } from '../create-run.js';
import type { MessageQueue } from '../message-queue.js';
import type { createExecutionSlots } from '../execution-slots.js';

const envelope = delegationEnvelopeSchema.shape;
const payload = {
  messageId: envelope.messageId,
  summary: envelope.summary.max(4096),
  artifactIds: envelope.artifactIds.max(12).default([]),
  filePaths: envelope.filePaths,
};
const ref = z.strictObject({ taskId: z.uuid() });
export const collaborationInputs = {
  list: z.strictObject({}),
  delegate: z.strictObject({
    ...payload,
    targetSessionId: envelope.to.shape.sessionId,
    deadline: envelope.deadline,
  }),
  send: ref.extend({ ...payload, replyTo: envelope.replyTo }),
  status: ref,
  wait: ref.extend({ timeoutMs: z.int().min(1).max(30000).default(10000) }),
  result: ref.extend({ after: z.int().nonnegative().default(0) }),
  cancel: ref,
};
export type Action = keyof typeof collaborationInputs;
export type Owner = Parameters<Store['interop']['delegation']>[0];
export type Task = NonNullable<ReturnType<Store['interop']['delegation']>>;
export type Envelope = z.infer<typeof delegationEnvelopeSchema>;
export type Participant = z.infer<typeof envelope.to>;
export interface CollaborationCall {
  resolve(): unknown;
  toolCallId: string;
  signal: AbortSignal;
  approve: Approve;
}
export interface Options {
  store: Store;
  runner: Pick<Runner, 'stop'>;
  createRun: StartRun;
  messageQueue: Pick<MessageQueue, 'hasPending'>;
  execution: Pick<
    ReturnType<typeof createExecutionSlots>,
    'sameSessionRunning' | 'assertExecutionSlot'
  >;
  worktrees: Pick<DevelopmentWorktrees, 'directory' | 'assertUnlocked'>;
  /** Both endpoints, their engine and the disclosed references need current grants. */
  authorize(request: Grant): boolean;
}
export type Grant = { caller: Connection; peer: Participant; action: Action; content?: Envelope };
